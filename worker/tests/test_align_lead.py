"""The lead-word pass through the REAL step: WHEN it runs, which is the part only the step can say.

`tests/test_lead.py` holds the pure function's properties. Here: a decode with claims never reaches the pass
(arm A's onsets cannot move, whatever the stem says), a claim-less decode on a stem does, `lead-raw` is the
control, and a stemless job keeps the raw decode. docs/arch/04-alignment.md §10.1 carries the rule.

The rig is `test_align_provenance`'s: a tone under each phrase, and the CTC fixture's Viterbi over a matrix.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from tests.test_align_provenance import UNIQUE, UNIQUE_DURATION, Outcome, align, truth


def calls_to_the_pass(monkeypatch: pytest.MonkeyPatch) -> list[Any]:
    from encore_worker.domain.lyrics import lead

    seen: list[Any] = []
    real = lead.keep_leads

    def spy(generated: Any, voiced: Any, *rest: Any) -> Any:
        seen.append(voiced)
        return real(generated, voiced, *rest)

    monkeypatch.setattr(lead, "keep_leads", spy)
    return seen


def run(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, arm: str = "", *, claimed: bool, stemless: bool = False
) -> Outcome:
    where = (
        tmp_path / f"{'claimed' if claimed else 'blind'}-{arm or 'default'}-{'mix' if stemless else 'stem'}"
    )
    where.mkdir()
    return align(
        where,
        monkeypatch,
        phrases=UNIQUE,
        duration=UNIQUE_DURATION,
        claims=truth(UNIQUE) if claimed else [None] * len(UNIQUE),
        stemless=stemless,
        mix_bed=0.1 if stemless else 0.0,
        experiments=frozenset({arm} if arm else ()),
    )


def lead_clause(got: Outcome) -> str | None:
    return next((part for part in got.notes[-1][4].split("; ") if part.startswith("lead words:")), None)


def starts(got: Outcome) -> list[float]:
    return [word["start"] for line in got.lines for word in line["words"]]


def test_a_claimed_decode_never_reaches_the_pass(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Arm A: the pass is not called, the trail carries no clause, and every onset is the control's."""
    seen = calls_to_the_pass(monkeypatch)
    got = run(tmp_path, monkeypatch, claimed=True)
    assert seen == []
    assert lead_clause(got) is None
    assert starts(got) == starts(run(tmp_path, monkeypatch, "lead-raw", claimed=True))


def test_a_claim_less_decode_on_a_stem_runs_the_pass_on_the_stems_voiced_spans(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen = calls_to_the_pass(monkeypatch)
    got = run(tmp_path, monkeypatch, claimed=False)
    assert len(seen) == 1 and seen[0], "the pass ran on a stem's non-empty voiced spans"
    clause = lead_clause(got)
    assert clause is not None and clause.startswith("lead words: ")
    # The fixture decodes every line where it is sung, so there is nothing stranded to move: the clause
    # says so, and the document is the control's onset for onset.
    assert clause == f"lead words: none of {len(UNIQUE)} stranded"
    control = run(tmp_path, monkeypatch, "lead-raw", claimed=False)
    assert lead_clause(control) == "lead words: the raw decode's (lead-raw)"
    assert starts(got) == starts(control)
    assert len(seen) == 1, "the control never calls the pass"


def calls_to_the_tail_passes(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    from encore_worker.domain.lyrics import snap, tail, vocalise

    seen: list[str] = []
    for module, name in ((tail, "keep_tails"), (vocalise, "time_vocalise"), (snap, "snap_starts")):
        real = getattr(module, name)

        def spy(*args: Any, _real: Any = real, _name: str = name, **kwargs: Any) -> Any:
            seen.append(_name)
            return _real(*args, **kwargs)

        monkeypatch.setattr(module, name, spy)
    return seen


def test_a_claimed_decode_never_reaches_the_tail_or_vocalise_pass(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#6069, #6096 and #6101 are claim-less only: arm A's onsets are the controls' onset for onset."""
    seen = calls_to_the_tail_passes(monkeypatch)
    got = run(tmp_path, monkeypatch, claimed=True)
    assert seen == []
    both_off = run(tmp_path, monkeypatch, "onset-tail-off", claimed=True)
    assert starts(got) == starts(both_off)


def test_a_claim_less_decode_on_a_stem_runs_each_pass_and_each_control_skips_its_own(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen = calls_to_the_tail_passes(monkeypatch)
    run(tmp_path, monkeypatch, claimed=False)
    assert seen == ["keep_tails", "time_vocalise", "snap_starts"]
    for arm, left in (
        ("onset-tail-off", ["time_vocalise", "snap_starts"]),
        ("vocalise-raw", ["keep_tails", "snap_starts"]),
        ("onset-snap-raw", ["keep_tails", "time_vocalise"]),
    ):
        seen.clear()
        run(tmp_path, monkeypatch, arm, claimed=False)
        assert seen == left, arm


def test_a_stemless_claim_less_job_keeps_the_raw_decode(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A mix is voiced nearly everywhere, so its spans would veto nothing honestly: the pass does not run."""
    seen = calls_to_the_pass(monkeypatch)
    got = run(tmp_path, monkeypatch, claimed=False, stemless=True)
    assert seen == []
    assert lead_clause(got) == "lead words: the raw decode's (no vocals stem)"
