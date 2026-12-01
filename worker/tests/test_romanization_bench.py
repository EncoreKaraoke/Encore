"""The romanization bench (`docs/benchmarks/romanization/score.py`, #1479): its pairing and exclusion rules.

The bench decides whether proposal 46's accuracy bars are met, so a pairing defect would move every verdict.
Hermetic: invented two-line sheets and a stub reading, no network and no model.
"""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

SCRIPT = Path(__file__).resolve().parents[2] / "docs" / "benchmarks" / "romanization" / "score.py"


def _bench() -> ModuleType:
    spec = importlib.util.spec_from_file_location("romanization_bench", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # a dataclass resolves its own module while the class is built
    spec.loader.exec_module(module)
    return module


bench = _bench()


def test_a_second_line_on_the_same_timestamp_is_a_translation_and_dropped() -> None:
    sheet = "[00:01.00]雨の日\n[00:01.00]Ngày mưa\n[00:03.50]晴れの日\n[00:05.00]"
    assert bench.sheet_lines(sheet) == [(1.0, "雨の日"), (3.5, "晴れの日")]


def test_normalize_folds_the_spellings_fans_write_interchangeably() -> None:
    assert bench.normalize("Kimi wo Tokyo e", "ja") == bench.normalize("kimi o toukyou he", "ja")
    assert bench.normalize("zecchou tsuzuku", "ja") == bench.normalize("zetchou tsudzuku", "ja")
    assert bench.normalize("Oppan, gangnam!", "ko") == "oppangangnam"
    assert bench.normalize("haru", "ko") != bench.normalize("halu", "ko"), "Korean spelling is not folded"


def test_a_segment_joins_the_lines_each_sheet_splits_differently() -> None:
    native = [(1.0, "あめ"), (3.0, "はれ"), (6.0, "くもり")]
    fan = [(1.1, "ame hare"), (6.2, "(oh) kumori")]  # one fan line covers two native ones; an ad-lib
    read = {"あめ はれ": "ame hare", "くもり": "kumori"}.get
    lines = bench.score_pair(native, fan, "ja", read)
    assert [(line.native, line.fan, line.exact) for line in lines] == [
        ("あめ はれ", "ame hare", True),
        ("くもり", "kumori", True),
    ]


def test_credit_lines_and_lines_without_cjk_are_not_scored() -> None:
    native = [(0.0, "作詞: 誰か"), (1.0, "Yeah"), (2.0, "そら")]
    fan = [(0.0, "Lyrics: someone"), (1.0, "Yeah"), (2.0, "sora")]
    lines = bench.score_pair(native, fan, "ja", lambda text: "sora" if text == "そら" else None)
    assert [line.native for line in lines] == ["そら"]


def test_a_pair_that_is_not_the_same_words_is_excluded_by_rule() -> None:
    same = [bench.Line("x", "y", "y", True, 0.9)] * bench.MIN_LINES
    other = [bench.Line("x", "y", "z", False, 0.2)] * bench.MIN_LINES
    assert bench.excluded(same) is None
    assert bench.excluded(other) == "median similarity 0.20"
    assert bench.excluded(same[:3]) == "3 paired lines"


def test_the_pinned_pairs_hold_ids_only() -> None:
    pairs = json.loads((SCRIPT.parent / "pairs.json").read_text(encoding="utf-8"))["pairs"]
    assert {"ja", "ko"} <= {p["language"] for p in pairs}
    for pair in pairs:
        assert set(pair) == {"language", "title", "native", "fan"}
        assert isinstance(pair["native"], int) and isinstance(pair["fan"], int)
