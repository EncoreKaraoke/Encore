"""The loaded-alignment-bundle cache keeps the most recently used few and frees the rest; nothing else in
`ml._MODELS` is evicted (#5643)."""

from __future__ import annotations

import sys
import threading
import time
from typing import Any

import pytest

from encore_worker.adapters import ml
from encore_worker.host import config, hardware, memory


@pytest.fixture
def models(monkeypatch: pytest.MonkeyPatch) -> tuple[dict[tuple[str, str], Any], list[int]]:
    cache: dict[tuple[str, str], Any] = {("cpu", "whisper:base"): "whisper"}
    released: list[int] = []
    monkeypatch.setattr(ml, "_MODELS", cache)
    monkeypatch.setattr(memory, "release_after_job", lambda: released.append(1))
    return cache, released


def _load(name: str, keep: int, built: list[str]) -> Any:
    def build() -> str:
        built.append(name)
        return name

    return ml._cached_align("cpu", f"align:{name}:default", build, keep)


def test_the_least_recently_used_bundle_is_freed(models: tuple[dict[Any, Any], list[int]]) -> None:
    cache, released = models
    built: list[str] = []
    _load("en", 2, built)
    _load("es", 2, built)
    assert released == []
    _load("en", 2, built)  # a hit: en is now the most recent, es the oldest
    _load("fr", 2, built)
    assert [key[1] for key in cache] == ["whisper:base", "align:en:default", "align:fr:default"]
    assert built == ["en", "es", "fr"]
    assert released == [1]
    _load("es", 2, built)  # evicted, so loaded again
    assert built == ["en", "es", "fr", "es"]
    assert ("cpu", "whisper:base") in cache


def test_keep_one_still_holds_the_bundle_in_use(models: tuple[dict[Any, Any], list[int]]) -> None:
    cache, _released = models
    built: list[str] = []
    assert _load("ja", 1, built) == "ja"
    assert _load("zh", 1, built) == "zh"
    assert [key[1] for key in cache] == ["whisper:base", "align:zh:default"]


def test_two_threads_share_the_cache_safely(models: tuple[dict[Any, Any], list[int]]) -> None:
    """The CPU emission prefetch thread loads bundles outside `ML_LOCK` while a job thread does too: every
    hit reorders the cache, so without `_MODELS_LOCK` one thread's scan meets the other's change."""
    cache, _released = models
    cache.update({("cpu", f"whisper:{n}"): n for n in range(300)})  # a long scan widens the race
    interval = sys.getswitchinterval()
    sys.setswitchinterval(1e-6)
    failures: list[BaseException] = []
    stop = time.monotonic() + 1.0

    def churn(languages: tuple[str, ...]) -> None:
        try:
            while time.monotonic() < stop:
                for language in languages:
                    ml._cached_align("cpu", f"align:{language}:default", lambda lang=language: lang, 2)
        except Exception as failed:  # noqa: BLE001 - collected for the assertion below
            failures.append(failed)

    threads = [threading.Thread(target=churn, args=(langs,)) for langs in (("en", "es"), ("fr", "ja"))]
    try:
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=10)
    finally:
        sys.setswitchinterval(interval)
    assert not any(thread.is_alive() for thread in threads), "a thread hung on the cache"
    assert not failures, f"{len(failures)} thread(s) failed, first: {failures[0]!r}"
    assert len([key for key in cache if key[1].startswith("align:")]) == 2


@pytest.mark.parametrize(
    ("ram_gb", "keep"), [(None, 2), (7.6, 1), (15.5, 2), (23.4, 3), (31.3, 4), (125.0, 4)]
)
def test_auto_keeps_one_bundle_per_8_gb(ram_gb: float | None, keep: int) -> None:
    assert hardware.resolve_align_models(None, ram_gb=ram_gb).count == keep


def test_the_env_var_wins() -> None:
    assert hardware.resolve_align_models(6, ram_gb=8.0).count == 6
    assert config.Config.from_env({"ENCORE_ALIGN_MODELS": "3"}).align_models == 3
    with pytest.raises(config.ConfigError, match="ENCORE_ALIGN_MODELS"):
        config.Config.from_env({"ENCORE_ALIGN_MODELS": "0"})
