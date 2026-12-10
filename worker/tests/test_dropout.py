"""What the instrumental's peak cannot show: a NaN sample, a dropped span, silent vocals.

The pure check first, then the real `SeparateStepsImpl.probe_silence` over real WAVs in job scratch, run
through `run_stems`, so a refused separation is shown never to reach publish.
"""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np
import pytest

from encore_worker.adapters.separate import SeparationRefused, Stems
from encore_worker.artifacts.scratch import job_dir
from encore_worker.domain.audio import dropout
from encore_worker.host.config import Config
from encore_worker.steps.records import AudioRef, JobRef, PublishedStems
from encore_worker.steps.separate_steps import SeparateStepsImpl
from encore_worker.workflows.stems import run_stems
from tests.fakes import Reporter

RATE = 44_100


def tone(seconds: float, freq: float = 220.0, level: float = 0.3) -> np.ndarray:
    return level * np.sin(2 * np.pi * freq * np.arange(int(seconds * RATE)) / RATE)


def silenced(signal: np.ndarray, start: float, end: float) -> np.ndarray:
    out = signal.copy()
    out[int(start * RATE) : int(end * RATE)] = 0.0
    return out


# ── the pure check ───────────────────────────────────────────────────────────────────────────────


def test_a_clean_separation_has_no_fault() -> None:
    inst, voc = tone(5.0), tone(5.0, 440.0)
    assert dropout.fault(inst, voc, inst + voc, RATE) is None


def test_a_nan_anywhere_in_either_stem_is_a_fault() -> None:
    inst, voc = tone(5.0), tone(5.0, 440.0)
    voc[RATE] = np.nan
    assert dropout.fault(inst, voc, inst + voc, RATE) == "the vocals stem has 1 NaN or infinite samples"
    inst[0] = np.inf
    assert "the instrumental stem has 1 NaN" in (dropout.fault(inst, voc, None, RATE) or "")


def test_silent_vocals_are_a_fault() -> None:
    inst = tone(5.0)
    assert dropout.fault(inst, np.zeros_like(inst), inst, RATE) == "the vocals stem is silent"


def test_both_stems_silent_under_an_audible_mix_is_a_dropped_chunk() -> None:
    """The #1125 shape: one chunk of a 16-bit separation saved as zeros, the rest of the song loud."""
    inst, voc = tone(10.0), tone(10.0, 440.0)
    mix = inst + voc
    why = dropout.fault(silenced(inst, 4.0, 6.0), silenced(voc, 4.0, 6.0), mix, RATE)
    assert why == "both stems are silent for 2.0 s from 4.0 s, where the mix is not"


def test_a_span_shorter_than_the_limit_passes() -> None:
    inst, voc = tone(10.0), tone(10.0, 440.0)
    assert dropout.fault(silenced(inst, 4.0, 4.5), silenced(voc, 4.0, 4.5), inst + voc, RATE) is None


def test_a_real_silence_in_the_song_is_not_a_fault() -> None:
    """A gap the mix has too is the song's own: nothing was dropped."""
    inst, voc = silenced(tone(10.0), 3.0, 7.0), silenced(tone(10.0, 440.0), 3.0, 7.0)
    assert dropout.fault(inst, voc, inst + voc, RATE) is None


def test_an_a_cappella_passage_is_not_a_fault() -> None:
    """A silent instrumental under loud vocals is a song with no band there, not a dropped chunk."""
    inst, voc = silenced(tone(10.0), 2.0, 8.0), tone(10.0, 440.0)
    assert dropout.fault(inst, voc, inst + voc, RATE) is None


def test_with_no_vocals_stem_only_nan_is_checked() -> None:
    inst = silenced(tone(10.0), 2.0, 8.0)
    assert dropout.fault(inst, None, tone(10.0), RATE) is None


# ── through the real step and flow ───────────────────────────────────────────────────────────────


def write(path: Path, mono: np.ndarray) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(mono, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as out:
        out.setnchannels(2)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes(np.repeat(pcm, 2).tobytes())
    return str(path)


class Loud:
    def duration_sec(self, audio_path: str) -> float:
        return 10.0

    def peak_dbfs(self, audio_path: str) -> float | None:
        return -6.0


class Wrote:
    """A separator that "succeeds" with the given stems, at a chosen `-j`."""

    name, model, threads = "demucs", "htdemucs", 0

    def __init__(self, inst: np.ndarray, voc: np.ndarray, jobs: int = 1) -> None:
        self.inst, self.voc, self.jobs = inst, voc, jobs

    def separate(self, input_wav: str, out_dir: str, *, on_progress: object = None) -> Stems:
        base = Path(out_dir) / "htdemucs" / "input"
        return Stems(write(base / "no_vocals.wav", self.inst), write(base / "vocals.wav", self.voc))


class Flow:
    """The stems flow over the real separate and probe steps; the rest are not what this tests."""

    def __init__(self, impl: SeparateStepsImpl, input_wav: str) -> None:
        self.impl, self.input_wav, self.published = impl, input_wav, False

    async def acquire_audio(self, job: JobRef) -> AudioRef:
        return AudioRef(path="/media/m1/original.mp3", duration_sec=10.0)

    async def decode_to_wav(self, job: JobRef, audio: AudioRef) -> str:
        return self.input_wav

    async def separate(self, job: JobRef, input_wav: str) -> AudioRef:
        return await self.impl.separate(job, input_wav)

    async def probe_silence(self, job: JobRef, audio: AudioRef) -> float | None:
        return await self.impl.probe_silence(job, audio)

    async def measure_profile(self, job: JobRef, audio: AudioRef) -> dict[str, object]:
        return {}

    async def publish_stems(self, job: JobRef, audio: AudioRef) -> PublishedStems:
        self.published = True
        return PublishedStems(instrumental="derived/stems/m1-instrumental.flac")


def flow(tmp_path: Path, inst: np.ndarray, voc: np.ndarray, jobs: int = 1) -> tuple[Flow, JobRef]:
    media = tmp_path / "media"
    job = JobRef(job_id="j1", media_id="m1", media_dir=str(media))
    mix = write(Path(job_dir(str(media), job.job_id)) / "input.wav", tone(10.0) + tone(10.0, 440.0))
    impl = SeparateStepsImpl(
        config=Config(media_dir=str(media)),
        audio=None,  # type: ignore[arg-type]  # acquisition is the wrapper's, above
        reporter=Reporter(),
        store=None,  # type: ignore[arg-type]  # nothing is published
        separator=Wrote(inst, voc, jobs),
        probe=Loud(),
    )
    return Flow(impl, mix), job


async def test_a_dropped_chunk_is_refused_naming_the_setting_and_never_published(tmp_path: Path) -> None:
    steps, job = flow(tmp_path, silenced(tone(10.0), 4.0, 6.0), silenced(tone(10.0, 440.0), 4.0, 6.0), jobs=4)
    with pytest.raises(SeparationRefused, match=r"silent for 2\.0 s from 4\.0 s") as refused:
        await run_stems(job, steps)
    assert "(demucs -j 4; try ENCORE_DEMUCS_JOBS=1)" in str(refused.value)
    assert refused.value.retryable is False
    assert not steps.published


async def test_silent_vocals_are_refused(tmp_path: Path) -> None:
    steps, job = flow(tmp_path, tone(10.0), np.zeros(10 * RATE))
    with pytest.raises(SeparationRefused, match="the vocals stem is silent"):
        await run_stems(job, steps)
    assert not steps.published


async def test_a_clean_separation_still_publishes(tmp_path: Path) -> None:
    steps, job = flow(tmp_path, tone(10.0), tone(10.0, 440.0))
    outcome = await run_stems(job, steps)
    assert outcome.published is not None and steps.published


async def test_a_nan_in_a_float32_stem_is_refused(tmp_path: Path) -> None:
    """bs-roformer writes float32 WAV, where a bad chunk stays NaN instead of becoming silence."""
    sf = pytest.importorskip("soundfile")
    steps, job = flow(tmp_path, tone(10.0), tone(10.0, 440.0))
    inst = tone(10.0)
    inst[5 * RATE :] = np.nan
    path = tmp_path / "f" / "inst.wav"
    path.parent.mkdir()
    sf.write(str(path), np.stack([inst, inst], 1), RATE, subtype="FLOAT")
    audio = AudioRef(
        path=str(path), duration_sec=0.0, vocals_path=write(tmp_path / "f" / "v.wav", tone(10.0))
    )
    with pytest.raises(SeparationRefused, match="the instrumental stem has 220500 NaN"):
        await steps.impl.probe_silence(job, audio)
