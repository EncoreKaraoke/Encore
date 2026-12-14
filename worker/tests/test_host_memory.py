"""`host.memory`: the arena cap yields to a hand-set `MALLOC_ARENA_MAX`, and the after-job release empties
only the device caches of runtimes already loaded (#5643)."""

from __future__ import annotations

import sys
import types
from typing import Any

import pytest

from encore_worker.host import memory


class _Libc:
    def __init__(self) -> None:
        self.calls: list[tuple[str, tuple[int, ...]]] = []

    def mallopt(self, *args: int) -> int:
        self.calls.append(("mallopt", args))
        return 1

    def malloc_trim(self, *args: int) -> int:
        self.calls.append(("malloc_trim", args))
        return 1


def test_the_cap_is_set_when_nobody_named_one(monkeypatch: pytest.MonkeyPatch) -> None:
    libc = _Libc()
    monkeypatch.setattr(memory, "_glibc", lambda: libc)
    assert memory.cap_arenas({}) == memory.DEFAULT_ARENAS
    assert libc.calls == [("mallopt", (-8, memory.DEFAULT_ARENAS))]


def test_a_hand_set_arena_max_wins_and_no_glibc_is_a_no_op(monkeypatch: pytest.MonkeyPatch) -> None:
    libc = _Libc()
    monkeypatch.setattr(memory, "_glibc", lambda: libc)
    assert memory.cap_arenas({"MALLOC_ARENA_MAX": "4"}) is None
    assert libc.calls == []
    monkeypatch.setattr(memory, "_glibc", lambda: None)
    assert memory.cap_arenas({}) is None


def test_release_trims_and_empties_only_loaded_runtimes(monkeypatch: pytest.MonkeyPatch) -> None:
    libc = _Libc()
    emptied: list[str] = []
    torch: Any = types.SimpleNamespace(
        backends=types.SimpleNamespace(mps=types.SimpleNamespace(is_available=lambda: True)),
        mps=types.SimpleNamespace(empty_cache=lambda: emptied.append("mps")),
        cuda=types.SimpleNamespace(is_initialized=lambda: False, empty_cache=lambda: emptied.append("cuda")),
    )
    mx: Any = types.SimpleNamespace(clear_cache=lambda: emptied.append("mlx"))
    monkeypatch.setattr(memory, "_glibc", lambda: libc)
    monkeypatch.setitem(sys.modules, "torch", torch)
    monkeypatch.setitem(sys.modules, "mlx.core", mx)
    memory.release_after_job()
    assert libc.calls == [("malloc_trim", (0,))]
    assert emptied == ["mps", "mlx"]
    monkeypatch.delitem(sys.modules, "torch")
    monkeypatch.delitem(sys.modules, "mlx.core")
    emptied.clear()
    memory.release_after_job()
    assert emptied == []


def test_the_usage_line_names_rss_and_each_loaded_runtime(monkeypatch: pytest.MonkeyPatch) -> None:
    torch: Any = types.SimpleNamespace(
        backends=types.SimpleNamespace(mps=types.SimpleNamespace(is_available=lambda: True)),
        mps=types.SimpleNamespace(
            current_allocated_memory=lambda: 3 << 20, driver_allocated_memory=lambda: 5 << 20
        ),
    )
    mx: Any = types.SimpleNamespace(get_active_memory=lambda: 7 << 20, get_cache_memory=lambda: 2 << 20)
    monkeypatch.setitem(sys.modules, "torch", torch)
    monkeypatch.setitem(sys.modules, "mlx.core", mx)
    line = memory.usage()
    assert "rss=" in line
    assert line.endswith("mps=3 MiB (driver 5 MiB) mlx=7 MiB (cache 2 MiB)")
