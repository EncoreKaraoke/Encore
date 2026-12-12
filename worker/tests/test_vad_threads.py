"""#1416 (proposal 40, PR 1): the pyannote models get their own torch thread count, set inside `ML_LOCK` and
put back after; `ENCORE_VAD_THREADS` wins, then `ENCORE_THREADS`, then the fallback pick."""

from __future__ import annotations

import sys
from types import SimpleNamespace

import pytest

from encore_worker.host import hardware, mlrt
from encore_worker.host.config import Config, ConfigError
from encore_worker.protocol import frames as f


class FakeTorch:
    """torch's two thread calls, recording whether `ML_LOCK` was held at each set."""

    def __init__(self, threads: int) -> None:
        self.threads = threads
        self.sets: list[tuple[int, bool]] = []

    def get_num_threads(self) -> int:
        return self.threads

    def set_num_threads(self, n: int) -> None:
        self.sets.append((n, mlrt.ML_LOCK._is_owned()))  # type: ignore[attr-defined]
        self.threads = n


@pytest.fixture
def torch(monkeypatch: pytest.MonkeyPatch) -> FakeTorch:
    fake = FakeTorch(32)
    monkeypatch.setitem(sys.modules, "torch", fake)
    return fake


def test_threads_for_sets_the_count_inside_the_lock_and_puts_it_back(torch: FakeTorch) -> None:
    with mlrt.threads_for(16):
        assert torch.threads == 16
        assert mlrt.ML_LOCK._is_owned()  # type: ignore[attr-defined]
    assert torch.threads == 32
    assert torch.sets == [(16, True), (32, True)], "both sets happen while the lock is held"


def test_threads_for_puts_the_count_back_on_an_exception(torch: FakeTorch) -> None:
    with pytest.raises(RuntimeError, match="model broke"), mlrt.threads_for(8):
        raise RuntimeError("model broke")
    assert torch.threads == 32
    assert not mlrt.ML_LOCK._is_owned()  # type: ignore[attr-defined]


def test_threads_for_zero_changes_nothing_but_still_takes_the_lock(torch: FakeTorch) -> None:
    with mlrt.threads_for(0):
        assert mlrt.ML_LOCK._is_owned()  # type: ignore[attr-defined]
    assert torch.sets == []


@pytest.mark.parametrize(("cores", "picked"), [(32, 16), (8, 4), (64, 16), (1, 1), (3, 1)])
def test_the_fallback_is_half_the_cores_at_most_16(cores: int, picked: int) -> None:
    got = hardware.resolve_vad_threads(None, threads=None, device="cpu", cores=cores)
    assert got.count == picked and "auto" in got.why


def test_encore_vad_threads_wins_then_encore_threads_sets_every_model() -> None:
    assert hardware.resolve_vad_threads(4, threads=12, device="cpu", cores=32).count == 4
    by_all = hardware.resolve_vad_threads(None, threads=12, device="cpu", cores=32)
    assert by_all.count == 12 and "ENCORE_THREADS" in by_all.why
    assert hardware.resolve_vad_threads(None, threads=None, device="cuda", cores=32).count == 0
    # #4661: whisper's VAD runs on the CPU on a Mac or an Intel GPU, so it gets the CPU pick there.
    for device in ("mps", "xpu", "xpu:0"):
        assert hardware.resolve_vad_threads(None, threads=None, device=device, cores=32).count == 16
        assert hardware.resolve_vad_threads(4, threads=None, device=device, cores=32).count == 4


def test_the_profile_carries_the_pick_and_the_boot_line_names_it() -> None:
    profile = hardware.resolve_profile(
        concurrency=None,
        threads=None,
        demucs_jobs=None,
        asr_compute=None,
        warmup=None,
        device="cpu",
        cores=32,
    )
    assert (profile.threads.count, profile.vad_threads.count) == (32, 16)
    assert "voice detection 16" in profile.lines()[1]


def test_encore_vad_threads_is_parsed_refused_when_bad_and_named_as_set_by_hand() -> None:
    assert Config.from_env({"ENCORE_VAD_THREADS": "6"}).vad_threads == 6
    assert Config.from_env({}).vad_threads is None
    assert "vadThreads" in Config.from_env({"ENCORE_VAD_THREADS": "6"}).hand_set()
    assert "vadThreads" not in Config.from_env({}).hand_set()
    for bad in ("0", "-2", "many"):
        with pytest.raises(ConfigError, match="ENCORE_VAD_THREADS"):
            Config.from_env({"ENCORE_VAD_THREADS": bad})


def test_hello_says_the_voice_detection_threads() -> None:
    hello = f.Hello(
        worker_id="w1", capabilities=("align",), concurrency=1, version="9", threads=32, vad_threads=16
    )
    wire = hello.to_wire()
    assert (wire["threads"], wire["vadThreads"]) == (32, 16)
    assert "vadThreads" not in f.Hello(worker_id="w1", capabilities=(), concurrency=1, version="9").to_wire()


def test_the_vad_alone_runs_at_the_vad_threads_and_whisper_gets_explicit_ctranslate2_threads(
    monkeypatch: pytest.MonkeyPatch, torch: FakeTorch
) -> None:
    """#5507: only the VAD call runs at its count, so an emission pass beside whisper keeps its own."""
    from encore_worker.adapters import ml

    seen: dict[str, object] = {}

    class Vad:
        def __init__(self) -> None:
            self.calls = 0

        def __call__(self, inputs: object) -> list[object]:
            self.calls += 1
            seen["threads in the vad"] = (torch.threads, mlrt.TORCH_THREADS._is_owned())  # type: ignore[attr-defined]
            return []

    vad = Vad()

    class Pipeline:
        vad_model: object = vad

        def transcribe(
            self, audio: object, language: str | None = None, batch_size: int | None = None
        ) -> dict[str, object]:
            assert isinstance(self.vad_model, Vad), "whisperx's issubclass check still takes the model's own"
            self.vad_model({"waveform": audio})
            seen["threads while decoding"] = torch.threads
            seen["batch"] = batch_size
            return {"segments": [{"start": 0.0, "end": 1.0, "text": "hello"}], "language": "en"}

    def load_model(ckpt: str, dev: str, device_index: int, compute_type: str, threads: int) -> Pipeline:
        seen["ct2 threads"] = threads
        return Pipeline()

    fake = SimpleNamespace(load_model=load_model, load_audio=lambda path: b"pcm")
    monkeypatch.setitem(sys.modules, "whisperx", fake)
    monkeypatch.setattr(ml, "_allow_pyannote_checkpoints", lambda: None)
    monkeypatch.setattr(ml, "_MODELS", {})
    picked = ml.WhisperTranscriber(device="cpu", vad_threads=16, asr_threads=6, batch_size=3)
    heard = picked.transcribe("/v.wav")
    assert heard.segments and seen == {
        "ct2 threads": 6,
        "threads in the vad": (16, True),
        "threads while decoding": 32,
        "batch": 3,
    }
    assert torch.threads == 32, "the alignment model gets every core back"
    pipeline = ml._MODELS[("cpu", "whisper:base")]
    assert pipeline.vad_model is vad and vad.calls == 1, "the model's own VAD is back after the call"
