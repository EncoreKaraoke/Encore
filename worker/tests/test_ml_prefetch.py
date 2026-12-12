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


def test_a_failed_prefetch_whose_rerun_fails_too_raises_the_typed_fault(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    class _AlwaysFails(_LocalModel):
        def __call__(self, batch: Any) -> tuple[Any]:
            self.fed.append(-1)
            raise RuntimeError("out of memory")

    model = _AlwaysFails()
    aligner, path = _rigged(tmp_path, monkeypatch, model)
    aligner.prefetch(path, "en")
    with pytest.raises(InfraFault):
        aligner.emissions(path, "en")
    assert model.fed == [-1, -1], "the prefetch tried once and emissions once more"
    assert not ml._PREFETCH and not ml._EMISSIONS


def test_the_prefetch_runs_at_its_own_count_not_the_one_its_thread_starts_with(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """On OpenMP a new thread starts at the count the last `set_num_threads` stored, so a prefetch started
    while another job's VAD sits in `threads_for` would run at the VAD's. It sets the boot's pick instead."""
    from encore_worker.host.mlrt import threads_for

    process = torch.get_num_threads()
    if process <= 2:
        pytest.skip("needs more than 2 torch threads to tell the counts apart")

    class _Counts(_LocalModel):
        def __init__(self) -> None:
            super().__init__()
            self.counts: list[int] = []

        def __call__(self, batch: Any) -> tuple[Any]:
            self.counts.append(torch.get_num_threads())
            return super().__call__(batch)

    model = _Counts()
    aligner, path = _rigged(tmp_path, monkeypatch, model)
    aligner._threads = process  # the boot's pick; the process's own, so no other count outlives the test
    with threads_for(2):
        aligner.prefetch(path, "en")
        (pending,) = ml._PREFETCH.values()
    pending.result(timeout=30)
    assert model.counts and set(model.counts) == {process}, f"the pass ran at {model.counts}, not {process}"


def test_every_prefetched_pass_holds_the_torch_count_so_no_model_beside_it_can_change_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#5507: the BLAS kernels' count is process-wide, so passes run while whisper's VAD sat in `threads_for`
    computed at the VAD's count: the matrix, and every word score, followed the boot's VAD pick. Each pass
    now holds `TORCH_THREADS` at the aligner's count, which `threads_for` must take to set another."""
    from encore_worker.host import mlrt

    class _Holds(_LocalModel):
        def __init__(self) -> None:
            super().__init__()
            self.held: list[bool] = []

        def __call__(self, batch: Any) -> tuple[Any]:
            self.held.append(mlrt.TORCH_THREADS._is_owned())  # type: ignore[attr-defined]
            return super().__call__(batch)

    model = _Holds()
    aligner, path = _rigged(tmp_path, monkeypatch, model)
    aligner._threads = torch.get_num_threads()
    with mlrt.TORCH_THREADS:  # a VAD at its own count: no pass may compute until it is done
        aligner.prefetch(path, "en")
        (pending,) = ml._PREFETCH.values()
        assert not pending.done() and not model.held
    pending.result(timeout=30)
    assert model.held and all(model.held)


def test_a_pass_run_under_the_lock_computes_at_the_prefetch_count_whatever_count_is_in_force(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#5526: a song whose prefetch did not run made its matrix at whatever count the lock's last holder
    left, so its word scores differed from a prefetched song's. Both paths now run at the aligner's count."""
    from encore_worker.host import mlrt

    class _Counts(_LocalModel):
        def __init__(self) -> None:
            super().__init__()
            self.counts: list[int] = []

        def __call__(self, batch: Any) -> tuple[Any]:
            self.counts.append(torch.get_num_threads())
            return super().__call__(batch)

    model = _Counts()
    aligner, path = _rigged(tmp_path, monkeypatch, model)
    before = torch.get_num_threads()
    aligner._threads = 2 if before != 2 else 3
    with mlrt.at_threads(1):  # a count another model left in force
        assert aligner.emissions(path, "en").frames
        assert torch.get_num_threads() == 1, "the count in force is put back"
    assert model.counts and set(model.counts) == {aligner._threads}
    assert torch.get_num_threads() == before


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
