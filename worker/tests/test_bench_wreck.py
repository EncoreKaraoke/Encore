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
    shifted = ws.classify(_row("published", [20.1] * 10), set(), shift=20.0)
    assert shifted["class"] == "ok" and shifted["worst"] == 0.1
    counts = ws.tally([shifted, ws.classify(_row("refused", [None]), set())])
    assert counts == {"wrong": 0, "missing": 0, "no-timing": 1, "ok": 1}
