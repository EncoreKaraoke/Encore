"""The span the never-sung rule reads (docs/arch/04-alignment.md §4)."""

from __future__ import annotations

from encore_worker.domain.lyrics.generate import Line, Word
from encore_worker.steps.align_unsung import _held_span


def _line(*spans: tuple[float, float]) -> Line:
    words = tuple(Word(f"w{i}", s, e, -1.0) for i, (s, e) in enumerate(spans))
    return Line(" ".join(w.word for w in words), spans[0][0], spans[-1][1], words, -1.0)


def test_a_line_with_no_smeared_word_keeps_its_span() -> None:
    assert _held_span(_line((10.0, 10.4), (10.5, 13.4))) == (10.0, 13.4)


def test_a_last_word_smeared_into_the_break_is_held_at_three_seconds() -> None:
    assert _held_span(_line((166.9, 167.1), (167.2, 167.6), (167.9, 180.9))) == (166.9, 170.9)


def test_a_one_word_line_keeps_its_smeared_span() -> None:
    assert _held_span(_line((236.4, 241.0))) == (236.4, 241.0)


def test_a_smeared_word_mid_line_leaves_the_later_words_their_place() -> None:
    assert _held_span(_line((0.3, 0.8), (0.8, 17.1), (17.1, 17.4))) == (0.3, 17.4)
