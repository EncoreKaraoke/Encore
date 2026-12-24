"""`domain/lyrics/snap.py`: a quiet-led line's start snaps to the voice's onset; nothing else moves."""

from __future__ import annotations

import pytest

from encore_worker.domain.lyrics.generate import Generated, Line, Word
from encore_worker.domain.lyrics.snap import snap_starts

HOP = 0.02


def line(*spans: tuple[str, float, float]) -> Line:
    words = tuple(Word(t, a, b, -0.1) for t, a, b in spans)
    return Line(" ".join(w.word for w in words), words[0].start, words[-1].end, words, -0.1)


def env(seconds: float, *sung: tuple[float, float]) -> list[float]:
    return [0.8 if any(a <= k * HOP < b for a, b in sung) else 0.05 for k in range(int(seconds / HOP))]


#: Decoded at 10.0 s, sung from 10.6 s: the first 0.3 s are quiet.
EARLY = line(("how", 10.0, 10.9), ("many", 11.0, 11.5))


def test_a_quiet_lead_snaps_the_start_and_the_first_word_to_the_onset() -> None:
    got = snap_starts(Generated(lines=(EARLY,), language="en"), env(20.0, (10.6, 12.0)), HOP).lines[0]
    assert got.start == pytest.approx(10.6)
    assert got.words[0].start == pytest.approx(10.6)
    assert got.words[0].end == EARLY.words[0].end
    assert got.words[1:] == EARLY.words[1:]


def test_a_start_on_singing_does_not_move() -> None:
    doc = Generated(lines=(EARLY,), language="en")
    assert snap_starts(doc, env(20.0, (9.8, 12.0)), HOP) is doc


def test_an_onset_inside_the_second_word_shares_its_span_with_the_first() -> None:
    got = snap_starts(Generated(lines=(EARLY,), language="en"), env(20.0, (11.2, 12.0)), HOP).lines[0]
    assert got.start == pytest.approx(11.2)
    assert [(w.start, w.end) for w in got.words] == [
        pytest.approx((11.2, 11.35)),
        pytest.approx((11.35, 11.5)),
    ]


def test_an_onset_past_the_second_word_or_too_far_moves_nothing() -> None:
    doc = Generated(lines=(EARLY,), language="en")
    assert snap_starts(doc, env(20.0, (11.6, 12.0)), HOP) is doc
    assert snap_starts(doc, env(20.0, (10.03, 12.0)), HOP) is doc  # under 0.1 s: already on the voice


def test_a_kept_line_is_left_alone() -> None:
    doc = Generated(lines=(EARLY,), language="en")
    assert snap_starts(doc, env(20.0, (10.6, 12.0)), HOP, keep=[True]) is doc
