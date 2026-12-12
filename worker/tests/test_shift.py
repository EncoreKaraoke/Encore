"""A `shift` job: a song's stems made again in the keys singers set on On deck (#4514)."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path

import pytest

from encore_worker.adapters.encode import SHIFT_LIMITER, shift_argv, shift_level_argv
from encore_worker.artifacts.keys import BadOutputTag
from encore_worker.steps import shift
from encore_worker.steps.records import JobRef

MEDIA = "01m9media"
INST = f"derived/stems/{MEDIA}-instrumental.flac"
GUIDE = f"derived/stems/{MEDIA}-guidemix.flac"
TAG = "01m9job"


def _job(tmp_path: Path, **params: object) -> JobRef:
    base: dict[str, object] = {"instrumentalRef": INST, "guideMixRef": GUIDE, "keys": [2, -1]}
    base["outputTag"] = TAG
    return JobRef(job_id="01M9JOB", media_id=MEDIA, media_dir=str(tmp_path), params={**base, **params})


class _Shifter:
    def __init__(self) -> None:
        self.calls: list[tuple[str, int]] = []

    def shifted(self, source: str, out_path: str, semitones: int) -> str:
        self.calls.append((os.path.basename(source), semitones))
        Path(out_path).write_bytes(b"flac")
        return out_path


class _Store:
    def __init__(self) -> None:
        self.refs: list[str] = []

    async def put(self, ref: str, source: str) -> None:
        assert os.path.isfile(source)
        self.refs.append(ref)

    async def placed(self, ref: str) -> None:  # pragma: no cover - not used
        raise AssertionError

    async def exists(self, ref: str) -> bool:  # pragma: no cover - not used
        return False


class _Owner:
    def __init__(self, ours: bool) -> None:
        self.ours = ours

    async def confirm_ownership(self, job_id: str, *, timeout_sec: float = 10.0) -> bool:
        return self.ours


def _stems(tmp_path: Path) -> None:
    (tmp_path / "derived" / "stems").mkdir(parents=True)
    for ref in (INST, GUIDE):
        (tmp_path / ref).write_bytes(b"stem")


def test_every_key_is_made_for_both_stems_then_placed_under_its_own_name(tmp_path: Path) -> None:
    _stems(tmp_path)
    shifter, store = _Shifter(), _Store()
    got = asyncio.run(shift.run_shift(_job(tmp_path), store=store, shifter=shifter, owner=_Owner(True)))
    assert shifter.calls == [
        ("01m9media-instrumental.flac", -1),
        ("01m9media-guidemix.flac", -1),
        ("01m9media-instrumental.flac", 2),
        ("01m9media-guidemix.flac", 2),
    ]
    assert got["keys"] == {
        "from": INST,
        "made": [
            {
                "key": -1,
                "instrumental": f"derived/stems/{MEDIA}-{TAG}km1-instrumental.flac",
                "guideMix": f"derived/stems/{MEDIA}-{TAG}km1-guidemix.flac",
            },
            {
                "key": 2,
                "instrumental": f"derived/stems/{MEDIA}-{TAG}kp2-instrumental.flac",
                "guideMix": f"derived/stems/{MEDIA}-{TAG}kp2-guidemix.flac",
            },
        ],
    }
    assert len(store.refs) == 4


def test_a_song_without_a_guide_mix_gets_its_instrumental_alone(tmp_path: Path) -> None:
    _stems(tmp_path)
    job = _job(tmp_path, guideMixRef=None, keys=[3])
    got = asyncio.run(shift.run_shift(job, store=_Store(), shifter=_Shifter(), owner=_Owner(True)))
    only = {"key": 3, "instrumental": f"derived/stems/{MEDIA}-{TAG}kp3-instrumental.flac"}
    assert got["keys"] == {"from": INST, "made": [only]}


def test_nothing_is_placed_when_the_job_is_no_longer_ours(tmp_path: Path) -> None:
    _stems(tmp_path)
    store = _Store()
    with pytest.raises(shift.NotOurs):
        asyncio.run(shift.run_shift(_job(tmp_path), store=store, shifter=_Shifter(), owner=_Owner(False)))
    assert store.refs == []


@pytest.mark.parametrize(
    "params",
    [
        {"instrumentalRef": None},
        {"instrumentalRef": "derived/stems/another-instrumental.flac"},
        {"instrumentalRef": f"derived/stems/{MEDIA}-../../../etc/passwd"},
        {"guideMixRef": "audio/x.wav"},
        {"keys": []},
        {"keys": [0]},
        {"keys": [8]},
        {"keys": [True]},
        {"keys": "2"},
        {"outputTag": None},
        {"outputTag": "../x"},
    ],
)
def test_params_core_never_sends_are_refused_for_good(tmp_path: Path, params: dict[str, object]) -> None:
    with pytest.raises((shift.BadShift, BadOutputTag)) as refused:
        shift.plan_of(_job(tmp_path, **params))
    assert getattr(refused.value, "retryable", None) is False


def test_the_shift_keeps_every_channel_together_at_the_semitones_ratio_then_levels_and_limits() -> None:
    argv = shift_argv("in.flac", "raw.wav", -2, "ffmpeg")
    rubberband = argv[argv.index("-af") + 1]
    assert rubberband.startswith("rubberband=pitch=0.890899:") and "channels=together" in rubberband
    assert argv[-1] == "raw.wav"
    assert argv[argv.index("-c:a") + 1] == "pcm_f32le", "float, so no peak clips here"
    level = shift_level_argv("raw.wav", "out.flac", 0.84, "ffmpeg")
    assert level[level.index("-af") + 1] == f"volume=0.84dB,{SHIFT_LIMITER}"
    assert level[-1] == "out.flac" and level[level.index("-sample_fmt") + 1] == "s16"
    assert "latency=true" in SHIFT_LIMITER, "a limiter's lookahead would move the song against its lyrics"
