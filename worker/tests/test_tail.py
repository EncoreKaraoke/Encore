"""`domain/lyrics/tail.py`: a start on a borrowed tail moves to the end of the silence after it, only."""

from __future__ import annotations

import pytest

from encore_worker.domain.lyrics.generate import Generated, Line, Syllable, Word
from encore_worker.domain.lyrics.tail import keep_tails, moved_tails

HOP = 0.02


def word(text: str, start: float, end: float) -> Word:
    mid = (start + end) / 2
    return Word(text, start, end, -0.1, (Syllable(text[:1], start, mid), Syllable(text[1:], mid, end)))


def line(*words: Word) -> Line:
    return Line(" ".join(w.word for w in words), words[0].start, words[-1].end, words, -0.1)


def env(seconds: float, *sung: tuple[float, float], level: float = 0.8) -> list[float]:
    """A stem envelope: `level` inside each sung span, silent elsewhere."""
    return [level if any(a <= k * HOP < b for a, b in sung) else 0.02 for k in range(int(seconds / HOP))]


#: Color Out L21's shape: "i've" on the last of the previous phrase, "waited" smeared across 106.5-108.2.
SMEARED = line(word("i've", 106.1, 106.2), word("waited", 106.2, 110.4), word("so", 110.4, 110.8))
STEM = env(120.0, (100.0, 106.5), (108.2, 112.0))


def test_the_words_before_the_silence_start_where_it_ends_in_order() -> None:
    got = keep_tails(Generated(lines=(SMEARED,), language="en"), STEM, HOP).lines[0]
    assert got.start == pytest.approx(108.2)
    assert got.words[0].start == pytest.approx(108.2)
    assert got.words[0].end <= got.words[1].start + 1e-9
    assert got.words[1].end == pytest.approx(110.4)
    assert got.words[2] == SMEARED.words[2]
    assert got.end == SMEARED.end
    # Syllables are mapped into their word's new span (XA-09).
    for w in got.words[:2]:
        assert all(w.start <= s.start <= s.end <= w.end for s in w.syllables)


def test_a_line_sung_for_over_a_second_before_the_silence_keeps_its_start() -> None:
    held = line(word("hold", 104.0, 106.4), word("on", 106.4, 110.4), word("now", 110.4, 110.8))
    assert keep_tails(Generated(lines=(held,), language="en"), STEM, HOP).lines[0] == held


def test_a_short_breath_is_not_a_run() -> None:
    breath = env(120.0, (100.0, 106.5), (107.0, 112.0))
    doc = Generated(lines=(SMEARED,), language="en")
    assert keep_tails(doc, breath, HOP) is doc


def test_a_silence_that_reaches_the_line_end_moves_nothing() -> None:
    late = env(120.0, (100.0, 106.5), (111.0, 112.0))
    doc = Generated(lines=(SMEARED,), language="en")
    assert keep_tails(doc, late, HOP) is doc


def test_no_start_moves_past_the_songs_last_loud_singing() -> None:
    # Loud until 106.5, then only quiet singing: the run after 106.5 is the outro's own silence.
    outro = [0.8 if k * HOP < 106.5 else (0.3 if 108.2 <= k * HOP < 112.0 else 0.02) for k in range(6000)]
    doc = Generated(lines=(SMEARED,), language="en")
    assert keep_tails(doc, outro, HOP) is doc


def test_moved_tails_reports_each_moved_start() -> None:
    before = Generated(lines=(SMEARED,), language="en")
    assert moved_tails(before, keep_tails(before, STEM, HOP)) == [pytest.approx(2.1)]
