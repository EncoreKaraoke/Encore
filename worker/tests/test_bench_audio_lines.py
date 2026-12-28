"""`audio_lines.py`: which truth lines the transcript grounds, each of its three conditions on its own.

Hermetic: words are built inline as (text, start, probability); no audio and no model is read.
LOG.md, "Three wrecks were truth sheets for another cut".
"""

from __future__ import annotations

import importlib.util
import sys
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


al: Any = _load("audio_lines")


def _said(text: str, start: float, p: float = 0.9) -> list[tuple[str, float, float]]:
    return [(w, start + 0.3 * k, p) for k, w in enumerate(text.split())]


def test_a_line_said_once_at_good_probability_is_grounded() -> None:
    sheet = ["Rook's kettle on the stove", "We are counting seven lanterns"]
    words = _said("we are counting seven lanterns", 12.0) + _said("rook's kettle on the stove", 30.0)
    assert al.grounded(sheet, words) == {0: 30.0, 1: 12.0}


def test_a_line_whose_first_words_repeat_in_the_sheet_is_dropped() -> None:
    sheet = ["Copper kettle on the stove", "Copper kettle on the shelf", "Marble stairs going down"]
    words = _said("copper kettle on the stove", 5.0) + _said("marble stairs going down", 20.0)
    assert al.grounded(sheet, words) == {2: 20.0}


def test_a_phrase_heard_twice_is_dropped() -> None:
    sheet = ["Seven lanterns over the bay", "Marble stairs going down"]
    words = _said("seven lanterns over", 5.0) + _said("seven lanterns over", 40.0)
    words += _said("marble stairs going", 60.0)
    assert al.grounded(sheet, words) == {1: 60.0}


def test_a_word_heard_below_the_probability_floor_drops_its_line() -> None:
    sheet = ["Seven lanterns over the bay", "Marble stairs go down"]
    words = _said("seven lanterns", 5.0) + [("over", 5.6, al.PROB - 0.01)] + _said("marble stairs go", 60.0)
    assert al.grounded(sheet, words) == {1: 60.0}


def test_a_cjk_character_is_a_word() -> None:
    assert al.tokens("天地玄黃 宇宙") == ["天", "地", "玄", "黃", "宇", "宙"]
    assert al.grounded(["天地玄黃宇宙"], [("天地玄", 45.3, 0.8)]) == {0: 45.3}


def test_an_opening_sung_inside_another_line_is_dropped() -> None:
    # "seven lanterns over" opens line 1 and is sung inside line 0: heard once, it is line 0's middle.
    sheet = ["Copper kettle and seven lanterns over the bay", "Seven lanterns over the hill"]
    words = _said("copper kettle and seven lanterns over the bay", 5.0)
    assert al.grounded(sheet, words) == {0: 5.0}


def test_kana_and_thai_lines_ground_on_four_characters() -> None:
    assert al.tokens("あいう abc กขค") == ["あ", "い", "う", "abc", "ก", "ข", "ค"]
    sheet = ["あいうえお", "あいうかき", "กขคงจ"]
    words = [("あいうえお", 10.0, 0.9), ("あいうかき", 20.0, 0.9), ("กขคงจ", 30.0, 0.9)]
    assert al.grounded(sheet, words) == {0: 10.0, 1: 20.0, 2: 30.0}


# ── in_order: a transcript with segment times only (LOG.md, "Line-sync wrecks were sheets on another clock")


def test_in_order_pairs_lines_and_segments_keeping_both_orders() -> None:
    sheet = ["Copper kettle on the stove", "Seven lanterns", "Marble stairs going down"]
    segments = [("crowd noise", 1.0), ("copper kettle", 10.0), ("marble stairs", 30.0)]
    assert al.in_order(sheet, segments) == {0: 10.0, 2: 30.0}
    # Heard in the other order, the two cannot both pair: that would cross.
    assert len(al.in_order(sheet, [("marble stairs", 5.0), ("copper kettle", 10.0)])) == 1


def test_in_order_skips_a_shared_opening_and_a_line_two_segments_match() -> None:
    chorus = ["甲乙丙丁戊己庚", "天地玄黃宇宙洪", "甲乙丙丁戊己辛", "日月盈昃辰宿列"]
    segments = [("甲乙丙丁戊己", 60.0), ("天地玄黃宇宙", 70.0)]
    segments += [("日月盈昃辰宿", 80.0), ("日月盈昃辰宿", 90.0)]
    assert al.in_order(chorus, segments) == {1: 70.0}
