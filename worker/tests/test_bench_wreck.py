"""`wreck_score.py`: only published wrong timing is a wreck; a refusal and a missing line are counted apart.

Hermetic: rows are built inline, the shape `e2e.py` writes.
LOG.md, "A compound claim map grades nothing high".
"""

from __future__ import annotations

import importlib.util
import sys
from collections.abc import Sequence
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "docs" / "benchmarks" / "forced-alignment" / "scripts"


def _load(name: str) -> ModuleType:
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def _row(outcome: str, errors: Sequence[float | None]) -> dict[str, Any]:
    errs = list(enumerate(errors))
    return {"song": "s", "outcome": outcome, "truth_lines": len(errors), "line_errors": errs}


def test_a_refusal_is_no_timing_not_a_wreck() -> None:
    ws = _load("wreck_score")
    assert ws.classify(_row("refused", [None] * 10), set())["class"] == "no-timing"


def test_a_missing_line_with_right_timing_elsewhere_is_missing() -> None:
    ws = _load("wreck_score")
    assert ws.classify(_row("published", [0.1] * 9 + [None]), set())["class"] == "missing"


def test_one_line_past_five_seconds_or_a_tenth_past_two_is_wrong() -> None:
    ws = _load("wreck_score")
    assert ws.classify(_row("published", [0.1] * 9 + [5.5]), set())["class"] == "wrong"
    assert ws.classify(_row("published", [0.1] * 8 + [3.0, 3.0]), set())["class"] == "wrong"
    assert ws.classify(_row("published", [0.1] * 9 + [3.0]), set())["class"] == "ok"


def test_unsung_lines_are_skipped_and_a_reclock_shift_is_subtracted() -> None:
    ws = _load("wreck_score")
    assert ws.classify(_row("published", [0.1] * 9 + [None]), {9})["class"] == "ok"
    shifted = ws.classify(_row("published", [20.1] * 10), set(), shift=dict.fromkeys(range(10), 20.0))
    assert shifted["class"] == "ok" and shifted["worst"] == 0.1
    counts = ws.tally([shifted, ws.classify(_row("refused", [None]), set())])
    assert counts == {"wrong": 0, "missing": 0, "no-timing": 1, "no-truth": 0, "ok": 1}


def test_a_span_reclock_moves_only_its_own_lines() -> None:
    ws = _load("wreck_score")
    truth = {"lines": [{"start": 0.0}] * 4, "reclocked": {"spans": [{"lines": [2, 3], "shift_sec": -22.0}]}}
    assert ws.reclock_of(truth) == {2: -22.0, 3: -22.0}
    assert ws.reclock_of({"lines": [{"start": 0.0}] * 2, "reclocked": {"shift_sec": 2.0}}) == {0: 2.0, 1: 2.0}


def test_a_shift_already_in_the_file_is_not_subtracted_again() -> None:
    ws = _load("wreck_score")
    truth = {"lines": [{"start": 2.0}] * 2, "reclocked": {"shift_sec": 2.0, "in_file": True}}
    assert ws.reclock_of(truth) == {}


def _cut(audio: dict[str, float]) -> dict[str, Any]:
    return {
        "lines": [{"start": 10.0 * i} for i in range(12)],
        "another_cut": {"why": "w", "audio_lines": audio},
    }


def test_a_sheet_for_another_cut_is_no_truth_unless_its_audio_lines_show_it_wrong() -> None:
    """The truth's own errors (here 30 s) do not count; only lines the audio grounds do."""
    ws = _load("wreck_score")
    row = _row("published", [30.0] * 12)
    on_audio = {str(i): 10.0 * i + 30.0 for i in range(12)}
    assert ws.classify(row, set(), truth=_cut(on_audio))["class"] == "no-truth"
    off_audio = {str(i): 10.0 * i + (30.0 if i else 0.0) for i in range(12)}
    assert ws.classify(row, set(), truth=_cut(off_audio))["class"] == "wrong", "one line 30 s off the audio"
    assert ws.classify(_row("refused", [None] * 12), set(), truth=_cut(off_audio))["class"] == "no-timing"


def test_one_grounded_line_past_five_seconds_is_a_wreck_however_few_there_are() -> None:
    """Below `MIN_AUDIO_LINES` only the share rule waits; one line Whisper grounds 5 s off decides (#6256)."""
    ws = _load("wreck_score")
    row = _row("published", [0.0] * 12)
    few = {str(i): 10.0 * i + (5.5 if i == 0 else 0.0) for i in range(ws.MIN_AUDIO_LINES - 1)}
    assert ws.classify(row, set(), truth=_cut(few))["class"] == "wrong"
    shared = {str(i): 10.0 * i + (3.0 if i < 3 else 0.0) for i in range(ws.MIN_AUDIO_LINES - 1)}
    assert ws.classify(row, set(), truth=_cut(shared))["class"] == "no-truth", "a third past 2 s, few lines"


def test_a_cut_sheet_ignores_a_reclock_and_spans_may_not_overlap() -> None:
    ws = _load("wreck_score")
    on_audio = {str(i): 10.0 * i + 30.0 for i in range(12)}
    shift = dict.fromkeys(range(12), 30.0)
    assert ws.classify(_row("published", [30.0] * 12), set(), shift, _cut(on_audio))["class"] == "no-truth"
    spans = [{"lines": [0, 2], "shift_sec": 1.0}, {"lines": [2, 3], "shift_sec": 2.0}]
    with pytest.raises(ValueError, match="line 2"):
        ws.reclock_of({"lines": [{"start": 0.0}] * 4, "reclocked": {"spans": spans}})
