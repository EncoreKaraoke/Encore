"""#3830: a job that names an engine or model this box can't build fails, permanently, with that reason.

Three silent fallbacks published a separation nobody asked for: `stems_steps_for` took the startup
separator when the named engine could not be built; `build_separator` swapped an unknown roformer token for
the default; and `zoo.catalogue()` cached one failed listing's `()` for the life of the process, so a zoo
job naming no model fell back too. Fakes stand in for the binaries and `audio_separator`.
"""

from __future__ import annotations

import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

from encore_worker.adapters import separate as sep
from encore_worker.adapters import zoo
from encore_worker.host import hardware
from encore_worker.host.config import Config
from encore_worker.steps.records import JobRef
from tests.test_autoconfig import boot


def test_an_unknown_roformer_token_raises_instead_of_running_the_default(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(hardware, "binary_available", lambda _bin: True)
    with pytest.raises(sep.UnknownModel, match="unknown roformer model 'no-such-roformer'"):
        sep.build_separator(
            "torch", engine="roformer", model="no-such-roformer", mlx_bin="", ffmpeg_bin="ffmpeg"
        )


@pytest.mark.parametrize(
    ("box", "runs_on"), [("mps", "cpu"), ("mps:0", "cpu"), ("cuda", "cuda"), ("xpu", "xpu"), ("cpu", "cpu")]
)
def test_roformer_runs_on_cpu_on_a_mac_and_on_the_box_device_elsewhere(
    monkeypatch: pytest.MonkeyPatch, box: str, runs_on: str
) -> None:
    """#5660: bs-roformer-infer on MPS measured pathological, so a Mac's roformer job gets `--device cpu`."""
    monkeypatch.setattr(hardware, "binary_available", lambda _bin: True)
    built = sep.build_separator("torch", engine="roformer", device=box, mlx_bin="", ffmpeg_bin="ffmpeg")
    assert isinstance(built, sep.Roformer) and built.device == runs_on
    assert sep.roformer_argv("in", "out", "slug", device=built.device)[-2:] == ["--device", runs_on]


def test_a_job_naming_an_engine_this_box_cannot_build_fails_permanently(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    got = boot(monkeypatch, Config(media_dir=str(tmp_path)))
    monkeypatch.setattr(sep, "build_separator", lambda *_a, **_k: None)
    job = JobRef(job_id="j", media_id="m", media_dir=str(tmp_path), params={"engine": "roformer"})
    with pytest.raises(sep.EngineUnavailable, match="roformer") as refused:
        got["stems_steps_for"](job)
    assert refused.value.retryable is False


def test_a_job_naming_nothing_still_runs_the_startup_separator(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    got = boot(monkeypatch, Config(media_dir=str(tmp_path)))
    monkeypatch.setattr(sep, "build_separator", lambda *_a, **_k: None)
    got["stems_steps_for"](JobRef(job_id="j", media_id="m", media_dir=str(tmp_path)))


def _fake_audio_separator(monkeypatch: pytest.MonkeyPatch, listings: list[Any]) -> None:
    """`audio_separator.separator.Separator` whose listing raises or answers from `listings`, in order."""

    class Separator:
        def __init__(self, **_kw: Any) -> None:
            pass

        def list_supported_model_files(self) -> Any:
            got = listings.pop(0)
            if isinstance(got, Exception):
                raise got
            return got

    pkg = ModuleType("audio_separator")
    mod = ModuleType("audio_separator.separator")
    mod.Separator = Separator  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "audio_separator", pkg)
    monkeypatch.setitem(sys.modules, "audio_separator.separator", mod)


def test_a_failed_listing_is_not_cached_so_the_next_call_lists_again(monkeypatch: pytest.MonkeyPatch) -> None:
    listed = {"MDX": {"Kim Vocal 2": {"filename": "kim.onnx", "stems": ["vocals", "instrumental"]}}}
    _fake_audio_separator(monkeypatch, [OSError("no network on a cold box"), listed, OSError("not asked")])
    zoo.forget_catalogue()
    try:
        assert zoo.catalogue() == ()
        assert [m.name for m in zoo.catalogue()] == ["Kim Vocal 2"]
        # A listing that worked IS kept: the third answer is never asked for.
        assert [m.name for m in zoo.catalogue()] == ["Kim Vocal 2"]
    finally:
        zoo.forget_catalogue()


def test_a_zoo_job_naming_no_model_lists_the_zoo_once(monkeypatch: pytest.MonkeyPatch) -> None:
    """#3978 review: while the listing is empty it is not kept, so each call builds a `Separator`."""
    calls: list[int] = []

    def listing() -> tuple[zoo.ZooModel, ...]:
        calls.append(1)
        return ()

    monkeypatch.setattr(hardware, "module_available", lambda _name: True)
    monkeypatch.setattr(zoo, "catalogue", listing)
    built = sep.build_separator("torch", engine="audiosep", model=None, mlx_bin="", ffmpeg_bin="ffmpeg")
    assert built is None
    assert len(calls) == 1
