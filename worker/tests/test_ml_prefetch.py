"""`WhisperXAligner.prefetch`: the stem's full emission pass started beside whisper, outside `ML_LOCK`,
and claimed by the `emissions` call that wants it (#4433). The stand-in model and audio are
`test_ml_grid.py`'s."""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

import pytest

from encore_worker.adapters import ml
from encore_worker.adapters.ports import InfraFault
from encore_worker.host.mlrt import ML_LOCK
from tests.test_ml_grid import _audio, _LocalModel, _Rigged

torch: Any = pytest.importorskip("torch")

#: The `_MODELS` key a loaded English bundle sits under for `_Rigged` (no bundle named: whisperx's default).
LOADED = ("cpu", "align:en:default")


@pytest.fixture(autouse=True)
def _clean() -> Any:
    ml.clear_cache()
    yield
    # No pass may outlive its test: torch threads still running at interpreter exit abort the process.
    for thread in [t for t in threading.enumerate() if t.name == "emission-prefetch"]:
        thread.join(timeout=60)
        assert not thread.is_alive(), "a prefetch pass outlived its test"
    ml.clear_cache()


def _rigged(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, model: Any, *, loaded: bool = True
) -> tuple[Any, str]:
    path, mono = _audio(tmp_path, 40.0)
    monkeypatch.setattr(ml, "load_audio_mono_16k", lambda _p: mono.numpy())
    if loaded:
        ml._MODELS[LOADED] = object()  # only membership is read: `_Rigged._aligner` hands out the model
    return _Rigged(model), str(path)


def test_a_prefetched_pass_runs_outside_the_lock_and_is_the_matrix_emissions_returns(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    model = _LocalModel()
    aligner, path = _rigged(tmp_path, monkeypatch, model)
    with ML_LOCK:  # held the whole time, as another model would: the pass must still finish
        aligner.prefetch(path, "en")
        (pending,) = ml._PREFETCH.values()
        pending.result(timeout=30)
    ran = len(model.fed)
    got = aligner.emissions(path, "en")
    assert len(model.fed) == ran, "emissions took the prefetched matrix and ran no pass of its own"
    ml.clear_cache()
    plain = _LocalModel()
    assert torch.equal(got.log_probs, _Rigged(plain).emissions(path, "en").log_probs)
    assert plain.fed == model.fed, "the prefetch ran exactly the full pass's slices"
    assert not ml._PREFETCH


def test_one_prefetch_per_song_and_none_once_its_matrix_is_cached(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    aligner, path = _rigged(tmp_path, monkeypatch, _LocalModel())
    aligner.prefetch(path, "en")
    aligner.prefetch(path, "en")
    assert len(ml._PREFETCH) == 1
    aligner.emissions(path, "en")
    aligner.prefetch(path, "en")
    assert not ml._PREFETCH, "the matrix is cached: nothing to start"


def test_no_prefetch_off_cpu_or_before_the_bundle_is_loaded(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    aligner, path = _rigged(tmp_path, monkeypatch, _LocalModel(), loaded=False)
    aligner.prefetch(path, "en")
    assert not ml._PREFETCH, "no weights load outside the lock"
    ml._MODELS[("cuda", "align:en:default")] = object()
    gpu = _Rigged(_LocalModel())
    gpu._device = "cuda"
    gpu.prefetch(path, "en")
    assert not ml._PREFETCH


class _FailsOnce(_LocalModel):
    def __init__(self) -> None:
        super().__init__()
        self.failed = False

    def __call__(self, batch: Any) -> tuple[Any]:
        if not self.failed:
            self.failed = True
            raise RuntimeError("the prefetch's pass fell over")
        return super().__call__(batch)


def test_a_failed_prefetch_is_run_again_by_emissions(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    model = _FailsOnce()
    aligner, path = _rigged(tmp_path, monkeypatch, model)
    aligner.prefetch(path, "en")
    (pending,) = ml._PREFETCH.values()
    with pytest.raises(InfraFault):
        pending.result(timeout=30)
    assert aligner.emissions(path, "en").frames == -(-40 * ml._EMISSION_SAMPLE_RATE // ml._FRAME_HOP_SAMPLES)


def test_a_prefetch_thread_that_cannot_start_leaves_nothing_to_wait_on(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    model = _LocalModel()
    aligner, path = _rigged(tmp_path, monkeypatch, model)

    def refuse(_thread: Any) -> None:
        raise RuntimeError("can't start new thread")

    monkeypatch.setattr(threading.Thread, "start", refuse)
    aligner.prefetch(path, "en")
    assert not ml._PREFETCH, "no pending entry for emissions to wait on"
    assert aligner.emissions(path, "en").frames and model.fed, "emissions ran the pass itself"


def test_unclaimed_prefetches_are_bounded_like_the_matrices(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    aligner, _path = _rigged(tmp_path, monkeypatch, _LocalModel())
    for n in range(aligner._matrices + 3):
        other = tmp_path / f"song-{n}.wav"
        other.write_bytes(b"x" * (n + 1))  # its own content key; the stand-in audio is the same signal
        aligner.prefetch(str(other), "en")
    assert len(ml._PREFETCH) == aligner._matrices
