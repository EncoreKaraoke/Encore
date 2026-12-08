"""D-15 B4 and B5: the catalogue's per-kind model lists, and the English bundle a job's `aligner` picks."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from encore_worker import __main__ as main
from encore_worker.adapters import catalogue, ml, zoo
from encore_worker.host.config import ASR_MODELS, Config
from encore_worker.steps.align_steps import Adapters
from encore_worker.steps.completion import aligner_of
from encore_worker.steps.records import JobRef


def _job(**params: object) -> JobRef:
    return JobRef(job_id="j1", media_id="m1", media_dir="/tmp", params=params)


@pytest.fixture(autouse=True)
def _no_disk(monkeypatch: pytest.MonkeyPatch) -> None:
    """No torch hub or whisper cache lookups: what is on this test box must not decide the lists."""
    monkeypatch.setattr(ml, "bundle_downloaded", lambda bundle: bundle == "HUBERT_ASR_LARGE")
    monkeypatch.setattr(ml, "asr_downloaded", lambda checkpoint: checkpoint == "base")
    monkeypatch.setattr(zoo, "catalogue", lambda: ())


def test_the_stems_list_is_the_models_of_the_engines_this_box_proved() -> None:
    plain = {m.id: m for m in catalogue.stems({"stems", "align"}, "")}
    assert set(plain) == {"htdemucs", "htdemucs_ft", "htdemucs_6s"}
    both = {m.id for m in catalogue.stems({"stems", "stems:roformer"}, "")}
    assert "bs-roformer-1297" in both
    # The MLX melband is offered only by a box that proved it, at roformer's rank (core's ladder, #3965).
    assert "melband-kim-vocal-2" not in {m.id for m in catalogue.stems({"stems"}, "")}
    mac = {m.id: m for m in catalogue.stems({"stems", "stems:melband-mlx"}, "")}
    assert mac["melband-kim-vocal-2"].rank == 35
    assert plain["htdemucs_ft"].rank > plain["htdemucs"].rank


def test_the_stems_ranks_are_cores_quality_ranks() -> None:
    """A picker orders built-ins as core's quality ceiling does, so the two are one table."""
    here = Path(__file__).resolve()
    source = next(
        p / "core/src/lib/contract/lyrics/separators.ts"
        for p in here.parents
        if (p / "core/src/lib/contract/lyrics/separators.ts").is_file()
    ).read_text()
    core = dict(re.findall(r"id: '([\w.-]+)',\s*label: '[^']*',[^{}]*?rank: (\d+)", source, re.S))
    for model, rank in catalogue._STEMS_RANK.items():
        assert int(core[model]) == rank, model


def test_the_aligners_are_the_calibrated_english_bundles_with_whether_each_is_here() -> None:
    listed = catalogue.aligners(available=True, pinned=None)
    assert [m.id for m in listed] == ["WAV2VEC2_ASR_BASE_960H", "HUBERT_ASR_LARGE", "HUBERT_ASR_XLARGE"]
    assert [m.downloaded for m in listed] == [False, True, False]
    assert [m.rank for m in listed] == [1, 2, 3]


def test_a_box_set_by_hand_offers_only_its_own_bundle() -> None:
    assert [m.id for m in catalogue.aligners(available=True, pinned="HUBERT_ASR_XLARGE")] == [
        "HUBERT_ASR_XLARGE"
    ]


def test_a_box_that_cannot_align_or_transcribe_offers_none() -> None:
    assert catalogue.aligners(available=False, pinned=None) == ()
    assert catalogue.asr(available=False) == ()


def test_the_asr_list_is_every_checkpoint_the_worker_accepts() -> None:
    listed = catalogue.asr(available=True)
    assert tuple(m.id for m in listed) == ASR_MODELS
    assert {m.id for m in listed if m.downloaded} == {"base"}


def test_a_jobs_aligner_is_taken_when_calibrated_and_a_hand_set_box_keeps_its_own() -> None:
    assert aligner_of(_job(aligner="HUBERT_ASR_XLARGE"), None) == "HUBERT_ASR_XLARGE"
    assert aligner_of(_job(aligner="NOT_A_BUNDLE"), None) is None
    assert aligner_of(_job(), None) is None
    assert aligner_of(_job(aligner="HUBERT_ASR_XLARGE"), "WAV2VEC2_ASR_BASE_960H") == "WAV2VEC2_ASR_BASE_960H"


def test_a_job_aligns_on_its_own_bundle_and_shares_the_loaded_weights() -> None:
    box = ml.WhisperXAligner(device="cpu", jobs=2, model="HUBERT_ASR_LARGE")
    adapters = Adapters(aligner=box)
    picked = main.adapters_for(adapters, _job(aligner="HUBERT_ASR_XLARGE"), Config())
    assert isinstance(picked.aligner, ml.WhisperXAligner)
    assert picked.aligner._model == "HUBERT_ASR_XLARGE"
    assert picked.aligner._matrices == box._matrices
    assert box._model == "HUBERT_ASR_LARGE", "the box's own aligner is untouched"
    assert main.adapters_for(adapters, _job(), Config()) is adapters
