"""#1417 (proposal 40, PR 2): the warm-up times the VAD at a quarter, half and all of the cores and keeps the
fastest, a tie going to fewer threads. The warm-up off keeps PR 1's fallback rule, and either thread variable
set by hand skips the measurement."""

from __future__ import annotations

import sys
from types import SimpleNamespace
from typing import Any

import pytest

from encore_worker import __main__ as entry
from encore_worker.adapters import ml
from encore_worker.host import hardware, mlrt
from encore_worker.host.config import Config
from encore_worker.steps import completion
from tests.test_vad_threads import FakeTorch


@pytest.fixture
def torch(monkeypatch: pytest.MonkeyPatch) -> FakeTorch:
    fake = FakeTorch(32)
    monkeypatch.setitem(sys.modules, "torch", fake)
    return fake


def profile_for(**overrides: Any) -> hardware.Profile:
    settings: dict[str, Any] = {
        "concurrency": None,
        "threads": None,
        "demucs_jobs": None,
        "asr_compute": None,
        "warmup": None,
        "device": "cpu",
        "cores": 32,
    }
    return hardware.resolve_profile(**{**settings, **overrides})


# ── the pick ──────────────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(("cores", "counts"), [(16, (4, 8, 16)), (8, (2, 4, 8)), (2, (1, 2)), (1, (1,))])
def test_the_candidates_are_a_quarter_half_and_all_of_the_cores(cores: int, counts: tuple[int, ...]) -> None:
    assert hardware.vad_thread_candidates(cores) == counts


@pytest.mark.parametrize(("cores", "counts"), [(32, (8, 16)), (64, (16,)), (128, (16,))])
def test_no_candidate_is_above_the_cap(cores: int, counts: tuple[int, ...]) -> None:
    # 32 threads timed 3.0-11.9 s against 0.2 s at 8 and 16 on the 32-core box: never worth a boot pass.
    assert hardware.vad_thread_candidates(cores) == counts
    assert max(counts) <= hardware.VAD_THREADS_CAP


def test_the_fastest_count_is_picked_and_the_why_names_every_timing() -> None:
    picked = hardware.measured_vad_threads({8: 1.9, 16: 0.9, 32: 6.4})
    assert picked.count == 16
    assert picked.why == "measured at boot (8: 1.90 s, 16: 0.90 s, 32: 6.40 s)"
    assert hardware.measured_vad_threads({8: 3.0, 16: 2.0, 32: 1.0}).count == 32, "a quiet box keeps them all"


def test_a_tie_goes_to_fewer_threads() -> None:
    assert hardware.measured_vad_threads({8: 1.0, 16: 1.0, 32: 1.0}).count == 8
    # Within VAD_TIE of the fastest is a tie: 8 is 4% slower than 16 here, so 8 wins.
    assert hardware.measured_vad_threads({8: 1.04, 16: 1.0, 32: 2.0}).count == 8
    assert hardware.measured_vad_threads({8: 1.2, 16: 1.0, 32: 2.0}).count == 16, "20% slower is not a tie"


def test_on_a_fast_box_a_gap_under_the_seconds_floor_is_a_tie() -> None:
    """#5507: 8 and 16 both took ~0.2 s on the 32-core box, and a 5 % margin there is under the noise."""
    assert hardware.measured_vad_threads({8: 0.24, 16: 0.2}).count == 8
    assert hardware.measured_vad_threads({8: 0.2, 16: 0.24}).count == 8
    assert hardware.measured_vad_threads({8: 0.3, 16: 0.2}).count == 16, "100 ms is a real gap"
    assert not hardware.vad_timing_turned({8: 0.2, 16: 0.24})


# ── when the boot measures ────────────────────────────────────────────────────────────────────────────


def test_an_auto_cpu_box_with_the_warm_up_on_measures_and_keeps_the_fallback_until_then() -> None:
    profile = profile_for()
    assert profile.measure_vad and profile.vad_threads.count == 16


def test_the_warm_up_off_keeps_the_fallback_rule() -> None:
    profile = profile_for(warmup=False)
    assert not profile.measure_vad
    assert profile.vad_threads.count == 16 and "half the 32 cores" in profile.vad_threads.why


@pytest.mark.parametrize("overrides", [{"vad_threads": 6}, {"threads": 12}, {"device": "cuda"}])
def test_a_count_set_by_hand_or_an_accelerator_skips_the_measurement(overrides: dict[str, Any]) -> None:
    assert not profile_for(**overrides).measure_vad
    if "vad_threads" in overrides:
        assert profile_for(**overrides).vad_threads.count == 6


@pytest.mark.parametrize("device", ["mps", "xpu"])
def test_a_mac_or_intel_gpu_sizes_the_vad_as_a_cpu_box_does(device: str) -> None:
    """#4661: whisper and its VAD run on the CPU there (`ml.transcriber_device`), so the VAD gets the CPU
    fallback pick and the boot measurement, while torch's process threads stay the accelerator's."""
    profile = profile_for(device=device)
    assert ml.transcriber_device(device) == "cpu"
    assert profile.measure_vad and profile.vad_threads.count == 16
    assert profile.threads.count == 0
    assert not profile_for(device=device, warmup=False).measure_vad
    assert profile_for(device=device, vad_threads=6).vad_threads.count == 6


def test_on_an_accelerator_the_measurement_times_the_cores_not_torchs_zero(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Timed(ml.WhisperTranscriber):
        def time_vad(
            self, counts: Any, *, seconds: float = 10.0, stop: Any = None, repeats: int = 5
        ) -> dict[int, float]:
            assert tuple(counts) == (3, 6, 12)
            return {3: 2.0, 6: 1.0, 12: 1.5}

    # The profile's own count, read once at boot: the measurement does not ask the OS again.
    monkeypatch.setattr(hardware, "cpu_count", lambda **_: pytest.fail("cpu_count read twice"))
    transcriber = Timed(device="mps", vad_threads=6)
    adapters = SimpleNamespace(transcriber=transcriber, diarizer=None)
    entry._measure_vad(adapters, profile_for(device="mps", cores=12))  # type: ignore[arg-type]
    assert transcriber.vad_threads == 6


@pytest.mark.parametrize("cores", [64, 128, 1])
def test_a_single_candidate_skips_the_measurement_and_keeps_the_same_pick(cores: int) -> None:
    profile = profile_for(cores=cores)
    assert not profile.measure_vad
    assert hardware.vad_thread_candidates(cores) == (profile.vad_threads.count,)


# ── the measurement itself ────────────────────────────────────────────────────────────────────────────


def test_time_vad_runs_the_vad_alone_once_per_count_at_that_count_inside_the_lock(
    monkeypatch: pytest.MonkeyPatch, torch: FakeTorch
) -> None:
    ran: list[tuple[int, bool, int]] = []

    class Vad:
        def preprocess_audio(self, audio: Any) -> Any:
            return audio

        def __call__(self, inputs: dict[str, Any]) -> list[object]:
            ran.append((torch.threads, mlrt.ML_LOCK._is_owned(), len(inputs["waveform"])))  # type: ignore[attr-defined]
            return []

    pipeline = SimpleNamespace(vad_model=Vad())
    monkeypatch.setitem(sys.modules, "whisperx", SimpleNamespace(load_model=lambda *a, **k: pipeline))
    monkeypatch.setattr(ml, "_allow_pyannote_checkpoints", lambda: None)
    monkeypatch.setattr(ml, "_MODELS", {})
    timings = ml.WhisperTranscriber(device="cpu", vad_threads=16).time_vad((8, 16, 32))
    assert sorted(timings) == [8, 16, 32] and all(took >= 0 for took in timings.values())
    clip = int(ml.VAD_CLIP_SECONDS * 16_000)
    untimed_first = [(8, True, clip)] + [(n, True, clip) for n in (8, 16, 32) for _ in range(ml.VAD_REPEATS)]
    assert ran == untimed_first
    assert torch.threads == 32, "the process value is back after the measurement"
    ran.clear()
    stopped = ml.WhisperTranscriber(device="cpu").time_vad((8, 16, 32), stop=lambda t: len(t) == 2, repeats=1)
    assert sorted(stopped) == [8, 16] and [threads for threads, _, _ in ran] == [8, 8, 16]


def test_each_count_keeps_the_median_of_its_passes_so_one_slow_pass_cannot_pick(
    monkeypatch: pytest.MonkeyPatch, torch: FakeTorch
) -> None:
    """#5507: a boot timed 16 threads once at 2.5 s against 0.4 s at 8. One outlier pass no longer decides."""
    passes = iter([0.0, 0.2, 0.2, 2.5, 0.2, 0.2, 0.2, 0.2, 0.21, 0.2, 2.4])  # untimed, then 5 at 8, 5 at 16
    clock = [0.0]

    class Vad:
        def preprocess_audio(self, audio: Any) -> Any:
            return audio

        def __call__(self, inputs: dict[str, Any]) -> list[object]:
            clock[0] += next(passes)
            return []

    pipeline = SimpleNamespace(vad_model=Vad())
    monkeypatch.setitem(sys.modules, "whisperx", SimpleNamespace(load_model=lambda *a, **k: pipeline))
    monkeypatch.setattr(ml, "_allow_pyannote_checkpoints", lambda: None)
    monkeypatch.setattr(ml, "_MODELS", {})
    monkeypatch.setattr(ml, "time", SimpleNamespace(perf_counter=lambda: clock[0]))
    timings = ml.WhisperTranscriber(device="cpu").time_vad((8, 16))
    assert timings == pytest.approx({8: 0.2, 16: 0.2})
    assert hardware.measured_vad_threads(timings).count == 8


def test_the_measurement_stops_once_a_count_is_slower_than_the_best_so_far() -> None:
    assert not hardware.vad_timing_turned({8: 1.0})
    assert not hardware.vad_timing_turned({8: 1.0, 16: 0.5}), "still getting faster"
    assert not hardware.vad_timing_turned({8: 1.0, 16: 1.04}), "a tie: the next count may still win"
    assert hardware.vad_timing_turned({8: 1.0, 16: 1.5}), "past the knee: 32 is not timed"


def test_the_measured_pick_reaches_every_pyannote_model_and_the_boot_line(
    capsys: pytest.CaptureFixture[str],
) -> None:
    class Timed(ml.WhisperTranscriber):
        def time_vad(
            self, counts: Any, *, seconds: float = 10.0, stop: Any = None, repeats: int = 5
        ) -> dict[int, float]:
            assert tuple(counts) == (8, 16) and stop is hardware.vad_timing_turned
            return {8: 1.9, 16: 0.9}

    transcriber = Timed(device="cpu", vad_threads=16)
    diarizer = ml.PyannoteDiarizer(device="cpu", vad_threads=16)
    adapters = SimpleNamespace(transcriber=transcriber, diarizer=diarizer)
    assert entry._measure_vad(adapters, profile_for()) == 16  # type: ignore[arg-type]
    assert transcriber.vad_threads == 16 and diarizer._vad_threads == 16
    line = capsys.readouterr().out
    assert "threads 32 (alignment), 16 (voice detection): measured at boot (8: 1.90 s" in line


def test_a_jobs_own_asr_model_runs_at_the_measured_count(monkeypatch: pytest.MonkeyPatch) -> None:
    """#4617: `transcriber_for` builds after the measurement, so it takes the measured count."""
    monkeypatch.setattr(ml.WhisperTranscriber, "time_vad", lambda self, counts, **_k: {8: 1.9, 16: 0.9})
    found = hardware.module_available  # CI has no whisperx, and without it no transcriber is built
    monkeypatch.setattr(hardware, "module_available", lambda name: name == "whisperx" or found(name))
    adapters = entry.build_adapters(Config(), device="cpu")
    assert adapters.transcriber_for is not None
    entry._measure_vad(adapters, profile_for())
    own = adapters.transcriber_for("small")
    assert isinstance(own, ml.WhisperTranscriber) and own.vad_threads == 16


def test_an_align_job_reports_the_count_its_voice_detection_ran_at() -> None:
    outcome = SimpleNamespace(no_lyrics=False, sync_mode="words", published=None, asr_model=None)
    job = SimpleNamespace(param_str=lambda k: None, params={})
    config = Config.from_env({})
    facts = completion._align_facts(job, config, outcome, vad_threads=8)  # type: ignore[arg-type]
    assert facts["vadThreads"] == 8
    assert "vadThreads" not in completion._align_facts(job, config, outcome)  # type: ignore[arg-type]
