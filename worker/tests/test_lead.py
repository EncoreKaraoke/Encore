"""`domain/lyrics/lead.py`'s properties: one word per line, forward only, across stem silence only."""

from __future__ import annotations

import pytest

from encore_worker.domain.lyrics.generate import Generated, Line, Syllable, Word
from encore_worker.domain.lyrics.lead import MAX_LEAD_SEC, SUNG_LEVEL, keep_leads, moved_leads


def word(text: str, start: float, end: float, *, syllables: bool = False) -> Word:
    sylls = (
        (Syllable(text[:1], start, (start + end) / 2), Syllable(text[1:], (start + end) / 2, end))
        if syllables
        else ()
    )
    return Word(text, start, end, -0.1, sylls)


def line(*words: Word, index: int = 0) -> Line:
    return Line(" ".join(w.word for w in words), words[0].start, words[-1].end, words, -0.1, index)


def doc(*lines: Line) -> Generated:
    return Generated(lines=lines, language="en")


#: A first word decoded at 10.0 s, its line sung from 13.7 s: the stem is silent from 10.5 to 13.5.
STRANDED = line(word("hold", 10.0, 10.2, syllables=True), word("me", 14.0, 14.4), word("now", 14.5, 15.0))
SUNG_FROM = 13.5
VOICED = [(9.5, 10.5), (SUNG_FROM, 15.5)]


def test_a_stranded_lead_word_moves_to_the_run_that_reaches_its_line_capped_before_the_second_word() -> None:
    got = keep_leads(doc(STRANDED), VOICED).lines[0]
    first = got.words[0]
    # The run starts at 13.5, but the cap is 0.6 s before "me": 13.4. The later of the two wins.
    assert first.start == pytest.approx(max(SUNG_FROM, 14.0 - MAX_LEAD_SEC))
    assert got.start == first.start
    assert first.end == pytest.approx(first.start + 0.2)
    assert first.end <= got.words[1].start
    assert got.words[1:] == STRANDED.words[1:]
    assert got.end == STRANDED.end
    # The syllables travel with the word and stay nested in it (XA-09).
    assert first.syllables[0].start == first.start
    assert first.syllables[-1].end == pytest.approx(first.end)


def test_the_cap_binds_when_the_run_starts_long_before_the_second_word() -> None:
    got = keep_leads(doc(STRANDED), [(9.5, 10.5), (12.9, 15.5)]).lines[0]
    assert got.words[0].start == pytest.approx(14.0 - MAX_LEAD_SEC)


def test_a_sung_gap_is_a_held_word_and_nothing_moves() -> None:
    """The stem voiced across the whole gap: a long first word, not a stranded one."""
    held = doc(STRANDED)
    assert keep_leads(held, [(9.5, 15.5)]) is held


def test_a_close_pair_of_onsets_is_never_questioned() -> None:
    close = doc(line(word("hold", 12.6, 12.8), word("me", 14.0, 14.4)))
    assert keep_leads(close, VOICED) is close


def test_a_one_word_line_and_an_empty_stem_are_untouched() -> None:
    single = doc(line(word("hey", 10.0, 10.3)))
    assert keep_leads(single, VOICED) is single
    stranded = doc(STRANDED)
    assert keep_leads(stranded, []) is stranded


def test_a_zero_width_placeholder_is_not_an_onset() -> None:
    oov = doc(line(word("xyz", 10.0, 10.0), word("me", 14.0, 14.4)))
    assert keep_leads(oov, VOICED) is oov


def test_no_word_moves_earlier_and_only_the_first_word_of_a_line_moves() -> None:
    later = line(word("and", 20.0, 20.2), word("so", 23.0, 23.3), word("on", 26.0, 26.4), index=1)
    before = doc(STRANDED, later)
    after = keep_leads(before, [*VOICED, (19.5, 20.5), (22.6, 23.5), (25.6, 26.6)])
    for a, b in zip(before.lines, after.lines, strict=True):
        assert b.words[0].start >= a.words[0].start
        assert b.words[1:] == a.words[1:]
        assert b.index == a.index
    assert len(moved_leads(before, after)) == 2


def test_a_silent_stem_at_the_second_word_falls_back_to_the_cap() -> None:
    """No voiced span reaches "me" (a quiet entry under the floor): the cap alone places the word."""
    got = keep_leads(doc(STRANDED), [(9.5, 10.5)]).lines[0]
    assert got.words[0].start == pytest.approx(14.0 - MAX_LEAD_SEC)


def test_moved_leads_reports_each_forward_move_ascending() -> None:
    before = doc(STRANDED)
    after = keep_leads(before, VOICED)
    assert moved_leads(before, after) == [pytest.approx(13.5 - 10.0)]
    assert moved_leads(before, before) == []


#: "'Cause you're the one" with its tail decoded onto the next line's "You're the one" (tfr-chosen L27).
REPEAT_TAILED = line(
    word("'Cause", 10.0, 10.2), word("you're", 14.0, 14.2), word("the", 14.2, 14.4), word("one", 14.4, 15.0)
)
NEXT_REPEAT = line(word("You're", 16.0, 16.3), word("the", 16.3, 16.5), word("one", 16.5, 17.0), index=1)
HOP = 0.02


def envelope(level: float, *, sung: tuple[float, float] = (10.0, 12.0), length: float = 20.0) -> list[float]:
    """`level` inside `sung`, silence elsewhere, one value per `HOP`."""
    return [level if sung[0] <= k * HOP < sung[1] else 0.0 for k in range(int(length / HOP))]


def test_a_sung_first_word_before_a_repeated_tail_stays_put() -> None:
    """The tail may sit on the next line's repeat; word 1 on singing is then the decode's right word."""
    before = doc(REPEAT_TAILED, NEXT_REPEAT)
    assert keep_leads(before, VOICED, envelope(SUNG_LEVEL + 0.2), HOP) is before


def test_a_silent_first_word_before_a_repeated_tail_still_moves() -> None:
    """Color Out L28's shape: the tail repeats the next line, but word 1 sits on silence: stranded."""
    got = keep_leads(doc(REPEAT_TAILED, NEXT_REPEAT), VOICED, envelope(SUNG_LEVEL / 4), HOP)
    assert got.lines[0].words[0].start > REPEAT_TAILED.words[0].start


def test_a_sung_first_word_moves_when_the_tail_repeats_nothing() -> None:
    """The refusal is the repeat's: a stranded word on loud bleed with a unique tail still moves."""
    got = keep_leads(doc(STRANDED, NEXT_REPEAT), VOICED, envelope(SUNG_LEVEL + 0.2), HOP)
    assert got.lines[0].words[0].start > STRANDED.words[0].start
