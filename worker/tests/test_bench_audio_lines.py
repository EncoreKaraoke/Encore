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
    sheet = ["Tom's diner on the corner", "I am sitting in the morning"]
    words = _said("I am sitting in the morning", 12.0) + _said("tom's diner on the corner", 30.0)
    assert al.grounded(sheet, words) == {0: 30.0, 1: 12.0}


def test_a_line_whose_first_words_repeat_in_the_sheet_is_dropped() -> None:
    sheet = ["Hello from the other side", "Hello from the outside", "Rolling in the deep"]
    words = _said("hello from the other side", 5.0) + _said("rolling in the deep", 20.0)
    assert al.grounded(sheet, words) == {2: 20.0}


def test_a_phrase_heard_twice_is_dropped() -> None:
    sheet = ["Never gonna give you up", "Rolling in the deep"]
    words = _said("never gonna give", 5.0) + _said("never gonna give", 40.0) + _said("rolling in the", 60.0)
    assert al.grounded(sheet, words) == {1: 60.0}


def test_a_word_heard_below_the_probability_floor_drops_its_line() -> None:
    sheet = ["Never gonna give you up", "Rolling in the deep"]
    words = _said("never gonna", 5.0) + [("give", 5.6, al.PROB - 0.01)] + _said("rolling in the", 60.0)
    assert al.grounded(sheet, words) == {1: 60.0}


def test_a_cjk_character_is_a_word() -> None:
    assert al.tokens("即使別人 原諒") == ["即", "使", "別", "人", "原", "諒"]
    assert al.grounded(["即使別人原諒"], [("即使別", 45.3, 0.8)]) == {0: 45.3}
