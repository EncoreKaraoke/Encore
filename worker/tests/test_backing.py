"""Backing entries split out of their host line (`domain/lyrics/backing.py`, #5819 phase 1)."""

from __future__ import annotations

from encore_worker.domain.lyrics import backing
from encore_worker.domain.lyrics.generate import OOV_CONFIDENCE, Line, Word


def _line(text: str, *, interpolated: frozenset[int] = frozenset()) -> Line:
    words = tuple(
        Word(word, 1.0 + n, 1.5 + n, -0.1, provenance=OOV_CONFIDENCE if n in interpolated else "aligned")
        for n, word in enumerate(text.split())
    )
    return Line(text, words[0].start, words[-1].end, words, -0.1)


def test_every_bracketed_group_is_an_entry_with_its_own_words_times() -> None:
    entries = backing.entries(_line("(Ooh) hold me (hold me) tight (oh)"))
    assert entries == [
        {"text": "Ooh", "start": 1.0, "end": 1.5, "timing": "aligned"},  # opening the line still counts
        {"text": "hold me", "start": 4.0, "end": 5.5, "timing": "aligned"},
        {"text": "oh", "start": 7.0, "end": 7.5, "timing": "aligned"},
    ]


def test_a_whole_bracketed_line_is_one_entry_of_its_own() -> None:
    assert backing.entries(_line("(is anybody there?)")) == [
        {"text": "is anybody there?", "start": 1.0, "end": 3.5, "timing": "aligned"}
    ]


def test_a_group_the_decode_did_not_place_is_inline_with_no_times() -> None:
    assert backing.entries(_line("go (go 42)", interpolated=frozenset({2}))) == [
        {"text": "go 42", "timing": "inline"}
    ]


def test_no_letter_unbalanced_or_mid_token_brackets_are_not_groups() -> None:
    for text in ("hold me", "wait (!) now", "an (open group", "mid(dle) word", "(oh), yes"):
        assert backing.entries(_line(text)) == [], text
    assert backing.groups(["((a)", "b)"]) == [(0, 2)], "nested brackets close where the outer one does"
