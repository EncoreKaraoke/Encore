"""Backing entries split out of their host line or read off a TTML (`domain/lyrics/backing.py`, #5819)."""

from __future__ import annotations

from encore_worker.domain.lyrics import backing, ttml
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
    for text in ("hold me", "wait (!) now", "an (open group", "mid(dle) word"):
        assert backing.entries(_line(text)) == [], text
    assert backing.groups(["((a)", "b)"]) == [(0, 2)], "nested brackets close where the outer one does"


def test_punctuation_after_the_closing_bracket_still_closes_the_group() -> None:
    assert backing.entries(_line("(oh), yes (la la)!")) == [
        {"text": "oh", "start": 1.0, "end": 1.5, "timing": "aligned"},
        {"text": "la la", "start": 3.0, "end": 4.5, "timing": "aligned"},
    ]


# ── from_source: a TTML's backing on the lines it matches (#5819 phase 2) ──────────────────────────────

_SHEET = ["red kite over (high) the fen", "blue gate by the mill", "green lamp at the quay", "grey"]


def _sheet(starts: tuple[float, ...] = (10.0, 20.0, 30.0, 40.0)) -> list[Line]:
    out = []
    for text, start in zip(_SHEET, starts, strict=True):
        words = tuple(Word(word, start + n, start + n + 0.5, -0.1) for n, word in enumerate(text.split()))
        out.append(Line(text, start, words[-1].end, words, -0.1))
    return out


def _source(lag: float = 2.0, *, agents: tuple[str, ...] = ("v1", "v2", "v1", "v2")) -> tuple[ttml.Line, ...]:
    """The sheet's lines in TTML, each `lag` s EARLIER than the decode; backing on lines 0 and 2."""
    lines = []
    for number, text in enumerate(_SHEET):
        lead = text.replace(" (high)", "").split()
        start = 10.0 * (number + 1) - lag
        words = tuple(ttml.Span(word, start + n, start + n + 0.5) for n, word in enumerate(lead))
        bg = {
            0: (ttml.Span("(high)", start + 2.0, start + 2.6),),
            2: (ttml.Span("(far)", start + 6.0, start + 7.0),),
        }
        lines.append(ttml.Line(words, agents[number], bg.get(number, ())))
    return tuple(lines)


def test_a_matching_ttml_attaches_its_backing_at_the_measured_offset() -> None:
    got = backing.from_source(_sheet(), [_source()])
    assert got.backing == {
        0: [{"text": "high", "start": 12.0, "end": 12.6, "timing": "source", "concurrent": True}],
        # in the TTML's clock line 2's lead is 28-32.5 and line 3's starts at 38: "far" at 34-35 is alone
        2: [{"text": "far", "start": 36.0, "end": 37.0, "timing": "source", "concurrent": False}],
    }
    assert got.voice == {0: "v1", 1: "v2", 2: "v1", 3: "v2"}
    note = "amll: used #1 of 1, 4/4 lines found at offset +2.00 s, 2 backing on 2 lines, 1 concurrent"
    assert got.note == note


def test_a_respelt_repeated_line_is_found_at_its_own_occurrence() -> None:
    def words(t: float) -> tuple[Word, ...]:
        return tuple(Word(w, t + n / 2, t + n / 2 + 0.4, 0.0) for n, w in enumerate(["hold", "you", "near"]))

    def spans(at: float) -> tuple[ttml.Span, ...]:
        return tuple(ttml.Span(w, at + n / 2, at + n / 2 + 0.4) for n, w in enumerate(["hold", "u", "near"]))

    sheet = [Line("hold you near", at, at + 2.0, words(at), -0.1) for at in (10.0, 13.0, 16.0, 19.0)]
    bg = (ttml.Span("(near)", 16.5, 17.5),)
    source = tuple(ttml.Line(spans(at), backing=bg if at == 15.0 else ()) for at in (9.0, 12.0, 15.0, 18.0))
    got = backing.from_source(sheet, [source])
    assert list(got.backing) == [2], "the third occurrence, not a neighbour holding the same words"
    assert got.backing[2][0]["start"] == 17.5 and "4/4 lines found at offset +1.00 s" in got.note


def test_one_singer_names_no_voice() -> None:
    assert backing.from_source(_sheet(), [_source(agents=("v1",) * 4)]).voice == {}


def test_a_ttml_of_other_lines_is_refused_and_the_next_one_tried() -> None:
    other = tuple(ttml.Line((ttml.Span(w, 1.0, 1.5),)) for w in ("alpha", "beta", "gamma", "delta"))
    got = backing.from_source(_sheet(), [other, None, _source()])
    assert set(got.backing) == {0, 2}
    assert "refused #1 too few of its 4 lines matched, #2 unreadable or refused" in got.note


def test_another_cut_matches_its_words_but_not_its_clock_and_is_refused() -> None:
    # The same words, but the last line 15 s later than the TTML has it: a section one version does not have.
    got = backing.from_source(_sheet((10.0, 20.0, 30.0, 55.0)), [_source()])
    assert (got.backing, got.voice) == ({}, {})
    assert got.note == "amll: refused #1 3/4 lines found at offset +2.00 s"


def test_too_few_lines_or_no_documents_attach_nothing() -> None:
    assert backing.from_source(_sheet()[:2], [_source()[:2]]) == backing.Attached(
        note="amll: refused #1 too few of its 2 lines matched"
    )
    assert backing.from_source(_sheet(), []) == backing.Attached()
