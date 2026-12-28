"""Cohere Transcribe as the ASR a box with the RAM for it runs (#5700): the setting, the boot pick, what a job
reports, and the hand-off to whisper for what Cohere cannot do."""

from __future__ import annotations

import os
import subprocess
import sys
import threading
import types
from pathlib import Path
from typing import Any

import pytest

import encore_worker
from encore_worker.adapters import ml
from encore_worker.adapters.ports import Transcribed
from encore_worker.host import hardware
from encore_worker.host.config import Config, ConfigError
from encore_worker.host.mlrt import TORCH_THREADS
from encore_worker.protocol import frames as f
from encore_worker.steps.completion import asr_reported, serves_cohere
from encore_worker.steps.records import JobRef


def _pick(ram_gb: float | None, **kw: Any) -> hardware.AsrEngine:
    configured = kw.pop("configured", None)
    args: dict[str, Any] = {"checkpoint": "base", "device": "cpu", "jobs": 1, "available": True} | kw
    return hardware.resolve_asr_engine(configured, ram_gb=ram_gb, **args)


def test_the_setting_is_read_checked_and_counted_as_set_by_hand() -> None:
    assert Config.from_env({}).asr_engine is None
    assert "asrEngine" not in Config.from_env({}).hand_set()
    told = Config.from_env({"ENCORE_ASR_ENGINE": "Cohere"})
    assert told.asr_engine == "cohere" and "asrEngine" in told.hand_set()
    with pytest.raises(ConfigError, match="ENCORE_ASR_ENGINE"):
        Config.from_env({"ENCORE_ASR_ENGINE": "parakeet"})


def test_auto_takes_cohere_only_where_the_ram_holds_the_jobs_and_the_model() -> None:
    one = hardware.ONE_JOB_RAM_GB + hardware.COHERE_RAM_GB
    assert _pick(one).name == "cohere"
    assert _pick(one - 0.5).name == "whisper"
    assert _pick(2 * hardware.ONE_JOB_RAM_GB + hardware.COHERE_RAM_GB, jobs=2).name == "cohere"
    assert _pick(one, jobs=2).name == "whisper", "two jobs at once need room for both and Cohere"
    assert _pick(None).name == "whisper", "unknown RAM keeps whisper"


def test_auto_keeps_whisper_where_cohere_is_unmeasured_missing_or_unreachable() -> None:
    roomy = 128.0
    assert _pick(roomy, checkpoint="small").name == "whisper", "a box that chose its whisper keeps it"
    assert _pick(roomy, device="cuda").name == "whisper"
    assert _pick(roomy, available=False).name == "whisper"
    assert _pick(roomy, offline=True, cached=False).name == "whisper"
    assert _pick(roomy, offline=True, cached=True).name == "cohere"


def test_a_hand_set_base_checkpoint_keeps_whisper_and_shows_as_set_by_hand() -> None:
    """`ENCORE_ASR_MODEL=base` read the same as unset, so auto still took Cohere and nobody saw it (#5999)."""
    assert "asrModel" not in Config.from_env({}).hand_set()
    told = Config.from_env({"ENCORE_ASR_MODEL": "base"})
    assert told.asr_model_by_hand and "asrModel" in told.hand_set()
    picked = _pick(128.0, checkpoint_by_hand=True)
    assert picked.name == "whisper" and "ENCORE_ASR_MODEL=base" in picked.why
    assert _pick(128.0, configured="cohere", checkpoint_by_hand=True).name == "cohere", "engine setting wins"


def test_auto_takes_cohere_on_cuda_only_once_the_card_bench_sets_a_gate_the_card_meets() -> None:
    assert hardware.COHERE_CUDA_VRAM_GB is None, "off until the RTX 3080 reading lands (#4679)"
    shipped = _pick(64.0, device="cuda", vram_gb=24.0)
    assert shipped.name == "whisper" and "card bench" in shipped.why
    assert _pick(64.0, device="cuda:1", vram_gb=10.0, cuda_gate_gb=9.5).name == "cohere"
    small = _pick(64.0, device="cuda", vram_gb=7.8, cuda_gate_gb=9.5)
    assert small.name == "whisper" and "needs 9.5" in small.why
    assert _pick(64.0, device="cuda", vram_gb=None, cuda_gate_gb=9.5).name == "whisper", "unknown VRAM"
    # The card holds it, so the host's RAM bar is not Cohere's there.
    assert _pick(8.0, device="cuda", vram_gb=10.0, cuda_gate_gb=9.5).name == "cohere"
    assert _pick(64.0, device="cuda", vram_gb=10.0, cuda_gate_gb=9.5, available=False).name == "whisper"
    mps = _pick(128.0, device="mps", vram_gb=64.0, cuda_gate_gb=1.0)
    assert mps.name == "whisper" and "measured on CPU only" in mps.why, "unmeasured"


def test_cohere_batches_one_window_on_cuda_until_the_card_bench_measures_more() -> None:
    assert hardware.resolve_cohere_batch(None).count == hardware.COHERE_BATCH
    assert hardware.resolve_cohere_batch(None, device="cuda:0").count == hardware.COHERE_CUDA_BATCH == 1
    assert hardware.resolve_cohere_batch(4, device="cuda").count == 4


def test_cohere_decodes_on_a_cuda_card_in_float16_and_on_the_cpu_in_float32() -> None:
    whisper: Any = object()
    on = {d: ml.build_cohere_transcriber(whisper, device=d) for d in ("cpu", "cuda:1", "mps", "xpu")}
    assert {d: t._device for d, t in on.items() if t} == {"cpu": "cpu", "cuda:1": "cuda:1", "mps": "cpu",
                                                            "xpu": "cpu"}  # fmt: skip
    torch: Any = types.SimpleNamespace(float32="f32", float16="f16")
    assert on["cpu"]._dtype(torch) == "f32" and on["cuda:1"]._dtype(torch) == "f16"  # type: ignore[union-attr]


def test_the_setting_wins_both_ways() -> None:
    assert hardware.resolve_asr_engine("cohere", checkpoint="base", device="cuda", ram_gb=4.0, jobs=2,
                                       available=True).name == "cohere"  # fmt: skip
    assert _pick(128.0, configured="whisper").name == "whisper"


def test_cohere_set_by_hand_without_cohere_in_transformers_runs_whisper() -> None:
    picked = _pick(128.0, configured="cohere", available=False)
    assert picked.name == "whisper" and "has no Cohere" in picked.why


def test_a_later_slot_count_is_held_to_the_boot_ram_bar() -> None:
    one = hardware.cohere_ram_need(1)
    assert hardware.cohere_jobs_refusal(1, one) is None
    assert "needs" in (hardware.cohere_jobs_refusal(2, one) or "")
    assert hardware.cohere_jobs_refusal(4, None) is None, "unknown RAM refuses nothing"


def test_a_cached_folder_cohere_refuses_is_an_offline_gap(monkeypatch: pytest.MonkeyPatch) -> None:
    pytest.importorskip("huggingface_hub")

    def refused(*, local_only: bool = False) -> str:
        raise ml.ModelUnavailable("holds extra.bin, which Encore does not load")

    monkeypatch.setattr(ml, "_cohere_folder", refused)
    assert ml.cohere_offline_gap() == "holds extra.bin, which Encore does not load"


def test_the_boot_profile_reports_the_engine_and_why() -> None:
    profile = hardware.resolve_profile(
        concurrency=1, threads=None, demucs_jobs=None, asr_compute=None, warmup=False, device="cpu",
        cores=8, ram_gb=64.0, cohere_available=True,
    )  # fmt: skip
    assert profile.asr_engine.name == "cohere"
    assert profile.lines()[3].startswith("asr engine cohere (auto (64 GiB RAM")
    hello = f.Hello(worker_id="w", capabilities=(), concurrency=1, version="v", asr_engine="cohere")
    assert hello.to_wire()["asrEngine"] == "cohere"


def _boot(ram_gb: float, **kw: Any) -> hardware.Profile:
    args: dict[str, Any] = {"concurrency": None, "threads": None, "demucs_jobs": None, "asr_compute": None,
                            "warmup": False, "device": "cpu", "cores": 8, "physical": 8,
                            "cohere_available": True} | kw  # fmt: skip
    return hardware.resolve_profile(ram_gb=ram_gb, **args)


def test_a_box_that_holds_cohere_beside_one_job_but_not_two_runs_it_at_one() -> None:
    """Accuracy first: Cohere at 1 job beats whisper at 2 on every fixed song (results-asr-pick.md)."""
    picked = _boot(32.0)
    assert (picked.concurrency.count, picked.asr_engine.name) == (1, "cohere")
    assert "holds Cohere beside 1 job, not 2" in picked.concurrency.why
    roomy = _boot(64.0)
    assert (roomy.concurrency.count, roomy.asr_engine.name) == (2, "cohere"), "room for both: 2 stay"
    small = _boot(16.0)
    assert (small.concurrency.count, small.asr_engine.name) == (2, "whisper"), "Cohere fits nowhere: 2 stay"


def test_a_hand_set_concurrency_or_engine_is_not_moved_for_cohere() -> None:
    assert (_boot(32.0, concurrency=2).concurrency.count, _boot(32.0, concurrency=2).asr_engine.name) == (
        2,
        "whisper",
    )
    told = _boot(32.0, asr_engine="whisper")
    assert (told.concurrency.count, told.asr_engine.name) == (2, "whisper")
    base = _boot(32.0, asr_model_by_hand=True)
    assert (base.concurrency.count, base.asr_engine.name) == (2, "whisper"), "a hand-set base keeps whisper"
    assert _boot(32.0, cohere_available=False).concurrency.count == 2


def _job(**params: object) -> JobRef:
    return JobRef(job_id="j", media_id="m", media_dir="/m", params=params)


def test_cohere_serves_what_nobody_chose_and_a_named_checkpoint_gets_whisper() -> None:
    box = Config(asr_model="base", asr_engine="cohere")
    assert serves_cohere(box, "base") and not serves_cohere(box, "small")
    # Core stamps its default `base` on every align job: that is the job Cohere takes.
    assert asr_reported(_job(asrModel="base"), box) == "cohere"
    assert asr_reported(_job(), box) == "cohere"
    assert asr_reported(_job(asrModel="small"), box) == "small"
    assert asr_reported(_job(asrModel="base"), Config(asr_model="base", asr_engine="whisper")) == "base"
    # #5742: what the ASR tier ran wins, so whisper's fallback for a language Cohere doesn't read is base.
    assert asr_reported(_job(asrModel="base"), box, "base") == "base"


def test_cohere_languages_are_its_fourteen_by_their_base_code() -> None:
    assert ml.cohere_language("en-US") == "en" and ml.cohere_language("pt_BR") == "pt"
    assert ml.cohere_language("ZH") == "zh"
    assert ml.cohere_language("sv") is None and ml.cohere_language(None) is None
    assert len(ml.COHERE_LANGUAGES) == 14


def test_importing_the_worker_turns_hub_kernels_off_even_when_asked_for(tmp_path: Path) -> None:
    root = str(Path(encore_worker.__file__).resolve().parents[1])
    env = os.environ | {"USE_HUB_KERNELS": "1", "PYTHONPATH": root}
    code = "import os, encore_worker; print(os.environ['USE_HUB_KERNELS'])"
    done = subprocess.run(
        [sys.executable, "-c", code], cwd=tmp_path, env=env, capture_output=True, text=True, timeout=120
    )
    assert done.returncode == 0, done.stderr
    assert done.stdout.strip() == "0"


def test_a_cached_snapshot_with_a_stray_file_is_refused_by_its_name(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name in (*ml.COHERE_FILES, "model.bin"):
        (tmp_path / name).write_text("")
    hub = types.ModuleType("huggingface_hub")
    hub.snapshot_download = lambda *_a, **_k: str(tmp_path)  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "huggingface_hub", hub)
    with pytest.raises(ml.ModelUnavailable, match=r"holds model\.bin, which"):
        ml._cohere_folder()


class _Whisper:
    """The whisper beside Cohere: hears `odds` (most likely first), and transcribes what is handed to it."""

    model = "base"

    def __init__(self, *odds: tuple[str, float]) -> None:
        self.odds = list(odds)
        self.heard = odds[0][0]
        self.transcribed: list[str | None] = []

    def language_odds(self, _audio: Any) -> list[tuple[str, float]]:
        return self.odds

    def transcribe(self, _path: str, *, language: str | None = None) -> Transcribed:
        self.transcribed.append(language)
        return Transcribed(segments=({"start": 0.0, "end": 1.0, "text": "hej"},), language=self.heard)


@pytest.fixture
def cohere(monkeypatch: pytest.MonkeyPatch) -> list[tuple[int, str]]:
    """Cohere with no model: 70 s of audio, and each window's decode recorded as (samples, language)."""
    decoded: list[tuple[int, str]] = []
    monkeypatch.setattr(ml, "_cohere_folder", lambda **_: "/weights")
    monkeypatch.setattr(ml.CohereTranscriber, "_audio", staticmethod(lambda _p: [0.0] * (70 * 16000)))

    def decode(_self: Any, _folder: str, pieces: Any, language: str) -> list[str]:
        texts = []
        for audio in pieces:
            decoded.append((len(audio), language))
            texts.append("" if len(decoded) == 2 else f"window {len(decoded)}")
        return texts

    monkeypatch.setattr(ml.CohereTranscriber, "_decode", decode)
    return decoded


class _Inputs(dict[str, Any]):
    def to(self, *_args: Any, **_kwargs: Any) -> _Inputs:
        return self


class _CohereStub:
    """Cohere's processor and model in one: each window's "text" is its first sample and length, and every
    `generate` is counted, so the windows' texts can be compared across batch sizes."""

    def __init__(self) -> None:
        self.generates: list[int] = []
        #: Per `generate`, whether an emission pass on another thread could take `TORCH_THREADS` meanwhile.
        self.free: list[bool] = []

    def apply_transcription_request(self, pieces: list[Any], *, language: str) -> _Inputs:
        return _Inputs(pieces=pieces, language=language, audio_chunk_index=list(range(len(pieces))))

    def generate(self, **inputs: Any) -> list[str]:
        self.generates.append(len(inputs["pieces"]))
        took: list[bool] = []

        def try_lock() -> None:
            got = TORCH_THREADS.acquire(blocking=False)
            took.append(got)
            if got:
                TORCH_THREADS.release()

        other = threading.Thread(target=try_lock)
        other.start()
        other.join()
        self.free += took
        return [f"{inputs['language']} {piece[0]:g} {len(piece)}" for piece in inputs["pieces"]]

    def decode(self, out: list[str], *, skip_special_tokens: bool, audio_chunk_index: list[int]) -> list[str]:
        assert skip_special_tokens and len(audio_chunk_index) == len(out)
        return [f" {text} " for text in out]


@pytest.mark.parametrize("batch", [2, 3, 8])
def test_batched_windows_decode_the_same_segments_as_one_at_a_time(
    monkeypatch: pytest.MonkeyPatch, batch: int
) -> None:
    pytest.importorskip("torch")
    # 100 s: three whole windows and a 10 s tail, each window's first sample its own.
    audio = [float(i // (30 * 16000)) for i in range(100 * 16000)]
    monkeypatch.setattr(ml, "_cohere_folder", lambda **_: "/weights")
    monkeypatch.setattr(ml.CohereTranscriber, "_audio", staticmethod(lambda _p: audio))

    def heard(size: int) -> tuple[Transcribed, list[int]]:
        stub = _CohereStub()
        monkeypatch.setattr(ml.CohereTranscriber, "_model", lambda _self, _folder: (stub, stub))
        whisper = _Whisper(("en", 0.9))
        said = ml.CohereTranscriber(whisper=whisper, batch=size).transcribe("/song.wav")  # type: ignore[arg-type]
        return said, stub.generates

    alone, one_each = heard(1)
    batched, generates = heard(batch)
    assert one_each == [1, 1, 1, 1] and sum(generates) == 4 and max(generates) == min(batch, 4)
    assert batched == alone
    assert [s["text"] for s in alone.segments] == [
        "en 0 480000",
        "en 1 480000",
        "en 2 480000",
        "en 3 160000",
    ]


@pytest.mark.parametrize("beside", [False, True])
def test_cohere_lets_the_emission_pass_run_during_a_decode_only_beside_it(
    monkeypatch: pytest.MonkeyPatch, beside: bool
) -> None:
    """Beside (#4679), the emission pass runs during Cohere's decode; else it waits for each `generate`."""
    pytest.importorskip("torch")
    monkeypatch.setattr(ml, "_cohere_folder", lambda **_: "/weights")
    monkeypatch.setattr(ml.CohereTranscriber, "_audio", staticmethod(lambda _p: [0.5] * (40 * 16000)))
    stub = _CohereStub()
    monkeypatch.setattr(ml.CohereTranscriber, "_model", lambda _self, _folder: (stub, stub))
    cohere = ml.CohereTranscriber(whisper=_Whisper(("en", 0.9)), beside=beside)  # type: ignore[arg-type]
    cohere.transcribe("/song.wav")
    assert stub.free == [beside]


def test_cohere_decodes_beside_the_emission_pass_only_when_that_pass_keeps_the_process_count(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from encore_worker import __main__ as entry

    built: list[bool] = []
    monkeypatch.setattr(entry, "asr_off", lambda *_: False)
    monkeypatch.setattr(entry, "serves_cohere", lambda *_: True)
    monkeypatch.setattr(ml, "build_transcriber", lambda **_: object())

    def cohere(_whisper: object, *, batch: int, beside: bool, device: str) -> None:
        assert batch == hardware.COHERE_BATCH
        built.append(beside)
        devices.append(device)

    devices: list[str] = []
    monkeypatch.setattr(ml, "build_cohere_transcriber", cohere)
    for emission in (None, 32, 8):
        entry._transcriber(Config(threads=32, emission_threads=emission), "cpu", "base")
    entry._transcriber(Config(), "cuda:1", "base")  # neither set: the pass sets no count
    assert built == [True, True, False, True]
    assert devices == ["cpu", "cpu", "cpu", "cuda:1"], "Cohere is handed the box's device"


def test_cohere_decodes_thirty_second_windows_in_the_language_whisper_heard(cohere: list[Any]) -> None:
    whisper = _Whisper(("en", 0.7), ("la", 0.1))
    heard = ml.CohereTranscriber(whisper=whisper).transcribe("/song.wav")  # type: ignore[arg-type]
    assert [n for n, _ in cohere] == [30 * 16000, 30 * 16000, 10 * 16000]
    assert {lang for _, lang in cohere} == {"en"}
    assert [(s["start"], s["text"]) for s in heard.segments] == [(0.0, "window 1"), (60.0, "window 3")]
    assert (heard.language, heard.model, whisper.transcribed) == ("en", "cohere", [])


def test_a_language_cohere_does_not_read_is_whispers_to_transcribe(cohere: list[Any]) -> None:
    whisper = _Whisper(("sv", 0.9), ("en", 0.05))
    heard = ml.CohereTranscriber(whisper=whisper).transcribe("/song.wav")  # type: ignore[arg-type]
    assert cohere == [] and whisper.transcribed == [None]
    assert (heard.language, heard.model) == ("sv", "base")
    asked = ml.CohereTranscriber(whisper=whisper).transcribe("/song.wav", language="fr")  # type: ignore[arg-type]
    assert {lang for _, lang in cohere} == {"fr"} and asked.model == "cohere", (
        "a job's own language is not re-detected"
    )


def test_a_language_cohere_reads_at_fair_odds_beats_whispers_misheard_first_pick(cohere: list[Any]) -> None:
    """whisper base hears sung English as Nynorsk: `nn` 0.58, `en` 0.23 on a Jamendo stem (#5700)."""
    whisper = _Whisper(("nn", 0.58), ("en", 0.23), ("cy", 0.06))
    heard = ml.CohereTranscriber(whisper=whisper).transcribe("/song.wav")  # type: ignore[arg-type]
    assert (heard.language, heard.model, whisper.transcribed) == ("en", "cohere", [])
    assert {lang for _, lang in cohere} == {"en"}


def test_the_first_voice_is_where_a_stem_first_reaches_a_tenth_of_its_loudest() -> None:
    """The odds that pick the transcript's language read 30 s from here, not from a silent intro (#6288)."""
    import numpy as np  # noqa: PLC0415

    stem = np.zeros(16000 * 4, dtype=np.float32)
    stem[: 16000 * 2] = 0.001  # bleed in the intro, under a tenth of the voice
    stem[16000 * 2 + 800 :] = 0.5
    assert ml.first_voice(stem) == 16000 * 2
    assert ml.first_voice(np.zeros(16000, dtype=np.float32)) == 0
    assert ml.first_voice(np.zeros(100, dtype=np.float32)) == 0
