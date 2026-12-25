"""`reclock.py`: a truth sheet re-clocked to its upload from the vocal stem's envelope alone.

Hermetic: the envelopes are synthesised, so no audio and no model is read. What matters is that the map comes
from the stem (the first onset after silence, and a scale where the energy rises), that it refuses rather than
guesses where the stem gives no anchor or the scale sits on the band's edge, and that lines keep their text.
`--free` fits both where the stem is never silent. LOG.md, "rap-god: a sheet on another clock" and
"Line-sync wrecks were sheets on another clock".
"""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import numpy as np
import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "docs" / "benchmarks" / "forced-alignment" / "scripts"
HOP = 0.02


def _load(name: str) -> ModuleType:
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


reclock: Any = _load("reclock")


def _envelope(onsets: list[float], seconds: float, *, floor: float = 0.0) -> np.ndarray:
    """Silence (or `floor`), then a sung burst of 0.6 s at each onset."""
    env = np.full(int(seconds / HOP), floor)
    for t in onsets:
        env[int(t / HOP) : int((t + 0.6) / HOP)] = 0.8
    return env


SHEET = [2.0 + 3.0 * k for k in range(60)]  # a line every 3 s from 2 s


def test_the_clock_is_read_off_the_stem() -> None:
    truth = [0.5 + 2.0 + (t - 2.0) * 1.0023 for t in SHEET]  # the upload: +0.5 s and 0.23% slower
    clock = reclock.fit(_envelope(truth, 200.0), SHEET, HOP)
    assert not isinstance(clock, str)
    assert clock.anchor == pytest.approx(2.5, abs=HOP)
    assert clock.scale == pytest.approx(1.0023, abs=0.0002)
    assert clock.at(SHEET[-1]) == pytest.approx(truth[-1], abs=0.05)


def test_a_sheet_on_the_same_clock_stays_put() -> None:
    clock = reclock.fit(_envelope(SHEET, 200.0), SHEET, HOP)
    assert not isinstance(clock, str)
    assert clock.anchor == pytest.approx(2.0, abs=HOP)
    assert clock.scale == pytest.approx(1.0, abs=0.0002)


def test_no_silence_before_the_first_line_is_no_anchor() -> None:
    assert isinstance(reclock.fit(_envelope(SHEET, 200.0, floor=0.3), SHEET, HOP), str)


def test_a_scale_outside_the_band_is_refused() -> None:
    truth = [2.0 + (t - 2.0) * 1.006 for t in SHEET]  # past the band: the fit runs to its edge
    assert isinstance(reclock.fit(_envelope(truth, 220.0), SHEET, HOP), str)


#: Irregular line starts (2.5-4.5 s apart), so only the true map lands them all.
IRREGULAR = list(np.cumsum(np.random.default_rng(7).uniform(2.5, 4.5, 50)) + 5.0)


def test_free_reads_offset_and_scale_with_no_silence_first() -> None:
    truth = [IRREGULAR[0] - 1.0 + (t - IRREGULAR[0]) * 0.99 for t in IRREGULAR]  # -1 s and 1% faster
    clock = reclock.fit_free(_envelope(truth, 220.0, floor=0.3), IRREGULAR, HOP)
    assert not isinstance(clock, str) and clock.free
    assert clock.scale == pytest.approx(0.99, abs=0.0005)
    assert clock.at(IRREGULAR[-1]) == pytest.approx(truth[-1], abs=0.05)
    assert clock.as_json()["band"] == list(reclock.FREE_BAND)


def test_free_refuses_a_sheet_whose_phrases_repeat() -> None:
    """Every 3 s a line: shifted a whole line, every map lands as many starts, so no clock is clear."""
    assert isinstance(reclock.fit_free(_envelope(SHEET, 200.0, floor=0.3), SHEET, HOP), str)


def test_apply_writes_the_committed_map_without_a_stem(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A fresh truth build gets rap-god's committed clock back with no audio read (the #6173 review)."""
    song = tmp_path / "rap-god"
    song.mkdir()
    sheet = {"lines": [{"start": 1.0, "end": 2.0, "text": "Look"}]}
    (song / "truth-lines.json").write_text(json.dumps(sheet))
    monkeypatch.setenv("ENCORE_BENCH_ROOT", str(tmp_path))
    assert reclock.main(["rap-god", "--apply"]) == 0
    written = json.loads((song / "truth-lines.json").read_text())
    assert written["lines"] == [{"start": 1.54, "end": 2.542, "text": "Look"}]
    assert written["reclock"]["scale"] == 1.0023 and (song / reclock.UNCLOCKED).is_file()


def test_reclocked_lines_keep_their_text() -> None:
    clock = reclock.Clock(first=1.0, anchor=1.5, scale=1.001)
    out = reclock.reclocked([{"start": 1.0, "end": 3.0, "text": "Look"}], clock)
    assert out == [{"start": 1.5, "end": 3.502, "text": "Look"}]
