"""#3962: the MLX Mel-Band separator is built for a job naming `melband`, keeps to the model's `chunk_size`,
and is advertised only where it can run.

`mlx` and `mlx_audio` are faked: a stand-in model returns half of whatever it is given, and records each
call's length. Whether real stems carry sound is the Mac run (#3955), not these tests.
"""

from __future__ import annotations

import sys
import threading
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any

import numpy as np
import pytest
import soundfile as sf

from encore_worker.adapters import melband, proc
from encore_worker.adapters import separate as sep
from encore_worker.host import hardware
from encore_worker.host.config import Config
from encore_worker.host.mlrt import ML_LOCK
from encore_worker.steps.records import JobRef
from tests.test_autoconfig import boot

CHUNK = 1000
#: `(repo, ML_LOCK was free)` per weights download.
DOWNLOADS: list[tuple[str, bool]] = []
#: What each `from_pretrained` call was given.
LOADED_FROM: list[str] = []


def _lock_is_free() -> bool:
    got = ML_LOCK.acquire(timeout=0.5)
    if got:
        ML_LOCK.release()
    return got


@pytest.fixture
def calls(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """Install the fake mlx stack; the list collects each model call's sample count."""
    seen: list[int] = []

    class Model:
        def __call__(self, x: np.ndarray) -> np.ndarray:
            assert x.shape[0] == 1 and x.shape[1] == 2, "batch of one, channels first"
            seen.append(x.shape[2])
            return 0.5 * x

        def eval(self) -> None:
            pass

    roformer = ModuleType("mlx_audio.sts.models.mel_roformer")
    roformer.MelRoFormerConfig = SimpleNamespace(kim_vocal_2=lambda: SimpleNamespace(chunk_size=CHUNK))  # type: ignore[attr-defined]

    def from_pretrained(model_path: str, config: object) -> Model:
        LOADED_FROM.append(model_path)
        return Model()

    roformer.MelRoFormer = SimpleNamespace(from_pretrained=from_pretrained)  # type: ignore[attr-defined]
    core = ModuleType("mlx.core")
    core.array = np.asarray  # type: ignore[attr-defined]
    mlx = ModuleType("mlx")
    mlx.core = core  # type: ignore[attr-defined]
    for name, module in {
        "mlx": mlx,
        "mlx.core": core,
        "mlx_audio": ModuleType("mlx_audio"),
        "mlx_audio.sts": ModuleType("mlx_audio.sts"),
        "mlx_audio.sts.models": ModuleType("mlx_audio.sts.models"),
        "mlx_audio.sts.models.mel_roformer": roformer,
    }.items():
        monkeypatch.setitem(sys.modules, name, module)
    monkeypatch.setattr(melband, "_models", {})
    DOWNLOADS.clear()
    LOADED_FROM.clear()

    def download(repo: str) -> str:
        # Another thread must be able to take the card's lock while the weights download (1667, #4042).
        free = threading.Thread(target=lambda: DOWNLOADS.append((repo, _lock_is_free())))
        free.start()
        free.join(5)
        return f"/cache/{repo}"

    monkeypatch.setattr(melband, "_download", download)
    return seen


def song(tmp_path: Path, samples: int) -> str:
    t = np.arange(samples) / 44100
    mix = np.stack([0.4 * np.sin(2 * np.pi * 220 * t), 0.4 * np.sin(2 * np.pi * 330 * t)], axis=1)
    path = str(tmp_path / "input.wav")
    sf.write(path, mix, 44100, subtype="PCM_16")
    return path


@pytest.mark.parametrize("samples", [CHUNK * 7 + 333, CHUNK // 3])
def test_every_model_call_is_one_chunk_and_the_stems_add_back_to_the_mix(
    calls: list[int], tmp_path: Path, samples: int
) -> None:
    """A whole song in one call comes back silent on the real model, so no call may be longer or shorter."""
    got = melband.MelBand().separate(song(tmp_path, samples), str(tmp_path))
    assert calls and set(calls) == {CHUNK}
    mix, _ = sf.read(str(tmp_path / "input.wav"), always_2d=True)
    vocals, _ = sf.read(str(got.vocals_path), always_2d=True)
    instrumental, _ = sf.read(got.instrumental_path, always_2d=True)
    assert len(vocals) == len(instrumental) == samples
    # The fake returns half the mix, so overlap-add at unity gain gives half back away from the first sample.
    assert np.allclose(vocals[1:], 0.5 * mix[1:], atol=2e-4)
    assert np.allclose(instrumental + vocals, mix, atol=2e-4)
    assert got.engine == "melband"


def test_the_weights_download_once_and_without_holding_the_card(calls: list[int], tmp_path: Path) -> None:
    sep_ = melband.MelBand()
    sep_.separate(song(tmp_path, CHUNK * 2), str(tmp_path))
    sep_.separate(song(tmp_path, CHUNK * 2), str(tmp_path))
    assert DOWNLOADS == [("mlx-community/mel-roformer-kim-vocal-2-mlx", True)]
    # The local copy, not the repo id, which would send `from_pretrained` to the Hub under ML_LOCK (#4064).
    assert LOADED_FROM == ["/cache/mlx-community/mel-roformer-kim-vocal-2-mlx"]


def test_progress_rises_to_100_one_chunk_at_a_time(calls: list[int], tmp_path: Path) -> None:
    seen: list[int] = []

    def sink(pct: int) -> None:
        seen.append(pct)

    melband.MelBand().separate(song(tmp_path, CHUNK * 3), str(tmp_path), on_progress=sink)
    assert seen[0] == 0 and seen[-1] == 100 and seen == sorted(seen)
    assert len(seen) == len(calls) + 1


def test_a_stopped_job_ends_between_chunks(calls: list[int], tmp_path: Path) -> None:
    token = proc.CancelToken()
    bound = proc.current_token.set(token)

    def cancel_after_two(pct: int) -> None:
        if len(calls) == 2:
            token.cancel()

    try:
        with pytest.raises(proc.ToolFailed, match="cancelled"):
            melband.MelBand().separate(song(tmp_path, CHUNK * 6), str(tmp_path), on_progress=cancel_after_two)
    finally:
        proc.current_token.reset(bound)
    assert len(calls) == 2


def test_an_unknown_melband_model_is_refused_not_swapped_for_the_default() -> None:
    with pytest.raises(sep.UnknownModel, match="unknown melband model 'no-such'"):
        melband.MelBand(model="no-such")
    assert melband.MelBand().model == "melband-kim-vocal-2"


def test_a_job_naming_melband_gets_the_melband_separator_where_mlx_audio_imports(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(hardware, "module_available", lambda name: name == "mlx_audio")
    built: Any = sep.build_separator("mlx", engine="melband", mlx_bin="", ffmpeg_bin="ffmpeg")
    assert isinstance(built, melband.MelBand)
    monkeypatch.setattr(hardware, "module_available", lambda name: False)
    assert sep.build_separator("mlx", engine="melband", mlx_bin="", ffmpeg_bin="ffmpeg") is None


def test_a_job_naming_melband_on_a_box_without_it_fails_permanently(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """No silent fallback to the startup separator (#3830): the job says why and is not retried."""
    got = boot(monkeypatch, Config(media_dir=str(tmp_path)))
    monkeypatch.setattr(hardware, "module_available", lambda name: False)
    job = JobRef(job_id="j", media_id="m", media_dir=str(tmp_path), params={"engine": "melband"})
    with pytest.raises(sep.EngineUnavailable, match="melband") as refused:
        got["stems_steps_for"](job)
    assert refused.value.retryable is False


def test_the_capability_is_advertised_with_the_runtime_and_dropped_when_it_will_not_load(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(hardware, "binary_available", lambda _bin: True)
    monkeypatch.setattr(hardware, "module_available", lambda name: name == "mlx_audio")
    caps = hardware.capabilities(backend="mlx")
    assert "stems:melband-mlx" in caps
    tried: list[tuple[str, ...]] = []

    def fails(*modules: str, then: str = "", timeout: float = 60.0) -> str | None:
        tried.append(modules)
        return "ImportError: built for another mlx"

    monkeypatch.setattr(hardware, "import_fails", fails)
    assert hardware.mlx_blocked(caps, backend="mlx") == {
        "stems:melband-mlx": "ImportError: built for another mlx"
    }
    assert ("mlx.core", "mlx_audio.sts.models.mel_roformer") in tried
    monkeypatch.setattr(hardware, "module_available", lambda name: False)
    assert "stems:melband-mlx" not in hardware.capabilities(backend="mlx")
