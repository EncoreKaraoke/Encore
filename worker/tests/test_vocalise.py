"""`domain/lyrics/vocalise.py`: all-vocalise blocks take the stem's sung phrases in order, or stay put."""

from __future__ import annotations

import pytest

from encore_worker.domain.lyrics.generate import Generated, Line, Word
from encore_worker.domain.lyrics.vocalise import is_vocalise, phrases, time_vocalise

HOP = 0.02


def line(text: str, start: float, end: float) -> Line:
    tokens = text.split()
    step = (end - start) / len(tokens)
    words = tuple(Word(t, start + k * step, start + (k + 1) * step, -0.1) for k, t in enumerate(tokens))
    return Line(text, start, end, words, -0.1)


def env(seconds: float, *sung: tuple[float, float]) -> list[float]:
    return [0.8 if any(a <= k * HOP < b for a, b in sung) else 0.02 for k in range(int(seconds / HOP))]


def test_interjection_lines_are_vocalise_and_a_line_with_a_word_is_not() -> None:
    assert is_vocalise(line("aw ah aw ah", 0, 1))
    assert is_vocalise(line("Ooh-ooh-ooh", 0, 1))
    assert is_vocalise(line("Ooooh, mmm", 0, 1))
    assert not is_vocalise(line("yeah yeah", 0, 1))
    assert not is_vocalise(line("oh my love", 0, 1))


def test_phrases_close_short_gaps_and_drop_short_runs() -> None:
    stem = env(20.0, (1.0, 2.0), (2.3, 3.0), (5.0, 5.5), (8.0, 9.0))
    assert phrases(stem, HOP, 0.0, 20.0) == [pytest.approx((1.0, 3.0)), pytest.approx((8.0, 9.0))]


def test_a_vocalise_block_takes_the_phrases_inside_its_neighbours_in_order() -> None:
    lines = (
        line("we sing", 0.0, 2.0),
        line("aw ah", 2.5, 3.0),  # both decoded early, on the first phrase's ground
        line("ah aw", 3.0, 3.5),
        line("and then", 12.0, 13.0),
    )
    stem = env(20.0, (0.0, 2.0), (4.0, 6.0), (8.0, 10.0), (12.0, 13.0))
    got = time_vocalise(Generated(lines=lines, language="en"), stem, HOP).lines
    assert got[0] == lines[0] and got[3] == lines[3]
    assert (got[1].start, got[1].end) == (pytest.approx(4.0), pytest.approx(6.0))
    assert (got[2].start, got[2].end) == (pytest.approx(8.0), pytest.approx(10.0))
    assert [w.word for w in got[1].words] == ["aw", "ah"]
    assert got[1].words[0].start == got[1].start and got[1].words[-1].end == got[1].end


def test_surplus_phrases_anchor_the_block_on_the_next_line_unless_it_is_the_songs_end() -> None:
    """#6100: the front phrase is the line before's sung tail, so the block takes the LAST phrases."""
    lines = (
        line("we sing", 0.0, 2.0),
        line("aw ah", 2.5, 3.0),
        line("ah aw", 3.0, 3.5),
        line("and then", 12.0, 13.0),
    )
    stem = env(20.0, (0.0, 3.0), (4.0, 6.0), (8.0, 10.0), (12.0, 13.0))  # 0-3 s is "we sing", sung long
    got = time_vocalise(Generated(lines=lines, language="en"), stem, HOP).lines
    assert (got[1].start, got[2].start) == (pytest.approx(4.0), pytest.approx(8.0))
    front = time_vocalise(Generated(lines=lines, language="en"), stem, HOP, anchored=False).lines
    assert front[1].start == pytest.approx(2.0)
    at_end = time_vocalise(Generated(lines=lines[:3], language="en"), stem, HOP).lines
    assert at_end[1].start == pytest.approx(2.0)


def test_too_few_phrases_keeps_the_decodes_timing() -> None:
    lines = (
        line("we sing", 0.0, 2.0),
        line("oh", 2.5, 3.0),
        line("oh", 3.0, 3.5),
        line("and then", 12.0, 13.0),
    )
    doc = Generated(lines=lines, language="en")
    assert time_vocalise(doc, env(20.0, (0.0, 2.0), (4.0, 6.0), (12.0, 13.0)), HOP) is doc
