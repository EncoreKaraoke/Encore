"""Backing vocals labelled for display (`parts.labelled`, proposal 48 part B): real-sheet lines, and the
property that the label is the ONLY change a written document gets."""

from __future__ import annotations

import copy
from typing import Any

from encore_worker.domain.lyrics import parts


def _word_doc(*texts: str) -> dict[str, Any]:
    lines = []
    t = 0.0
    for text in texts:
        words = []
        for token in text.split():
            words.append({"word": token, "start": t, "end": t + 0.3, "score": -0.1})
            t += 0.4
        lines.append({"text": text, "start": words[0]["start"], "end": words[-1]["end"], "words": words})
    return {"language": "en", "lines": lines}


def _asides(doc: dict[str, Any], line: int) -> list[str]:
    return [w["word"] for w in doc["lines"][line]["words"] if w.get("aside")]


def _unlabelled(doc: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(doc)
    for line in out["lines"]:
        line.pop("echo", None)
        for word in line.get("words", []):
            word.pop("aside", None)
    return out


def test_mid_line_and_trailing_brackets_are_asides() -> None:
    doc = parts.labelled(
        _word_doc("Somebody (somebody)", "I bless the rains down in Africa (I bless the rain)")
    )
    assert _asides(doc, 0) == ["(somebody)"]
    assert _asides(doc, 1) == ["(I", "bless", "the", "rain)"]


def test_a_bracket_that_opens_the_line_is_left_unlabelled_as_r1_rules() -> None:
    doc = parts.labelled(_word_doc("(Galileo) Galileo, (Galileo) Galileo"))
    assert _asides(doc, 0) == ["(Galileo)"]  # the mid-line one only


def test_a_whole_bracketed_line_is_an_echo_and_carries_no_asides() -> None:
    doc = parts.labelled(
        _word_doc("(Dance)", "♪ (Oh-oh, oh-oh) ♪", "Hold me (hold me) tight", "(Ooh) (ooh)", "(!)")
    )
    assert doc["lines"][0].get("echo") is True
    assert doc["lines"][1].get("echo") is True
    assert "echo" not in doc["lines"][2]
    # Two groups and nothing else: the whole row is the echo, not only its second half.
    assert doc["lines"][3].get("echo") is True
    assert "echo" not in doc["lines"][4]  # no letter
    assert all(_asides(doc, n) == [] for n in (0, 1, 3, 4))


def test_a_line_with_no_brackets_or_only_punctuation_in_them_gets_nothing() -> None:
    doc = parts.labelled(_word_doc("Livin' on a prayer", "Take my hand (!) we'll make it"))
    assert doc == _word_doc("Livin' on a prayer", "Take my hand (!) we'll make it")


def test_a_line_synced_document_gets_echoes_only() -> None:
    doc = {
        "language": "en",
        "lines": [
            {"text": "(Under pressure)", "start": 1.0, "end": 2.0},
            {"text": "Why", "start": 2.0, "end": 3.0},
        ],
    }
    out = parts.labelled(doc)
    assert out["lines"][0]["echo"] is True and "echo" not in out["lines"][1]


def test_labels_are_the_only_change_and_the_input_is_not_mutated() -> None:
    """Alignment is untouched: every text, word, time and score is the one main writes."""
    doc = _word_doc("Somebody (somebody)", "(Dance)", "Mama, ooh (any way the wind blows)")
    before = copy.deepcopy(doc)
    out = parts.labelled(doc)
    assert doc == before
    assert _unlabelled(out) == before
