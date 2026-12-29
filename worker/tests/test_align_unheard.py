"""The talk floor and the lines a blind text leaves untimed (`steps.align_floor`, docs/arch/04-alignment.md
§3.3-3.4): talk before the sheet is heard floors the first line; a line in that talk and a cram the transcript
does not say are left untimed, only on a transcript that hears the sheet. Every text here is synthetic."""

from __future__ import annotations

from typing import Any

from encore_worker.domain.lyrics.generate import Line, Word
from encore_worker.steps.align_floor import FLOOR_MARGIN_SEC, floors, talk_floor, tokens, unheard

SHEET = ["copper kettle on the stove", "seven lanterns over the bay", "marble stairs going down"]
TALK = "thank you all for coming out tonight this next one is an old one"
GIBBERISH = "plenty of noisy words here that are not in it"


def said(*segments: tuple[float, float, str]) -> tuple[dict[str, Any], ...]:
    return tuple({"start": a, "end": b, "text": text} for a, b, text in segments)


def sung(start: float, n: int = 3) -> tuple[tuple[float, float, str], ...]:
    """`n` three-second segments from `start`, each saying a line of the sheet."""
    return tuple((start + 3.0 * k, start + 3.0 * (k + 1), SHEET[k % len(SHEET)]) for k in range(n))


def line(index: int, *words: tuple[float, float, float]) -> Line:
    ws = tuple(Word(word=f"w{k}", start=a, end=b, score=s) for k, (a, b, s) in enumerate(words))
    return Line(text=f"line {index}", start=ws[0].start, end=ws[-1].end, words=ws, score=-1.0, index=index)


def test_talk_before_the_sheet_floors_the_first_line_at_the_first_sung_segment() -> None:
    heard = said((1.0, 20.0, TALK), *sung(30.0))
    assert talk_floor(SHEET, heard) == 30.0 - FLOOR_MARGIN_SEC


def test_no_talk_floor_without_talk_or_when_the_first_sung_segment_is_mostly_not_the_sheet() -> None:
    assert talk_floor(SHEET, said((1.0, 2.0, "yeah"), *sung(30.0))) is None
    mostly_talk = f"{TALK} copper kettle on and then some more words here"
    assert talk_floor(SHEET, said((1.0, 20.0, TALK), (30.0, 40.0, mostly_talk), *sung(40.0))) is None
    assert talk_floor(SHEET, said(*sung(30.0))) is None


def test_a_transcript_that_hardly_hears_the_sheet_floors_and_untimes_nothing() -> None:
    # Whisper told the wrong language: the sung lines come back as words of another, sharing no run.
    wrong = ((20.0 + 3 * k, 23.0 + 3 * k, GIBBERISH) for k in range(6))
    misheard = said((1.0, 20.0, TALK), *wrong, *sung(40.0, 1))
    assert talk_floor(SHEET, misheard) is None
    assert unheard([line(0, (2.0, 2.5, -1.0), (2.6, 3.0, -1.0))], SHEET, misheard) == set()
    coarse = said((1.0, 20.0, TALK), (30.0, 200.0, " ".join(SHEET)))  # two segments over three minutes
    assert talk_floor(SHEET, coarse) is None


def test_a_line_in_the_intro_talk_is_left_untimed() -> None:
    heard = said((1.0, 20.0, TALK), *sung(30.0))
    lines = [line(0, (2.0, 2.5, -1.0), (2.6, 3.0, -1.0)), line(1, (31.0, 31.5, -1.0), (31.6, 32.0, -1.0))]
    assert unheard(lines, SHEET, heard) == {0}


def test_a_whisper_loop_before_the_sheet_is_not_talk() -> None:
    # Whisper repeats one word over a sung opening it cannot read (#6328): no floor, no line untimed.
    loop = ", ".join(["drum"] * 24)
    heard = said((1.0, 20.0, loop), *sung(30.0))
    lines = [line(0, (2.0, 2.5, -1.0), (2.6, 3.0, -1.0)), line(1, (31.0, 31.5, -1.0), (31.6, 32.0, -1.0))]
    assert talk_floor(SHEET, heard) is None
    assert unheard(lines, SHEET, heard) == set()
    # Under the share it is still talk, split over segments or not.
    spoken = said((1.0, 10.0, ", ".join(["drum"] * 5)), (10.0, 20.0, TALK), *sung(30.0))
    assert talk_floor(SHEET, spoken) == 30.0 - FLOOR_MARGIN_SEC
    assert unheard(lines, SHEET, spoken) == {0}


def test_talk_mid_song_untimes_nothing() -> None:
    # A sung line Whisper mishears shares no run with the sheet either: only the intro counts as talk.
    heard = said(*sung(1.0), (20.0, 30.0, TALK))
    assert unheard([line(1, (21.0, 21.5, -1.0), (21.6, 22.0, -1.0))], SHEET, heard) == set()


def test_a_held_note_is_never_untimed() -> None:
    held = line(0, (30.0, 30.2, -0.1), (30.3, 30.5, -6.6), (30.6, 36.9, -0.1))
    assert unheard([held], SHEET, said(*sung(25.0, 6))) == set()


def test_a_cram_goes_only_where_the_transcript_there_is_not_the_sheet() -> None:
    cram = [line(i, (i * 0.5, i * 0.5 + 0.1, -7.0), (i * 0.5 + 0.1, i * 0.5 + 0.2, -7.0)) for i in range(6)]
    later = sung(20.0)
    assert unheard(cram, SHEET, said(*later)) == set(range(6)), "nothing said there"
    assert unheard(cram, SHEET, said((0.0, 3.0, TALK), *later)) == set(range(6)), "talk said there"
    assert unheard(cram, SHEET, said(*sung(0.0), *later)) == set(), "a fast verse the transcript says"
    assert unheard(cram[:4], SHEET, said(*later)) == set(), "four lines is no cram"


def test_kana_and_thai_are_one_token_a_character_and_floored_on_four() -> None:
    assert tokens("あいう abc") == ["あ", "い", "う", "abc"]
    assert tokens("กขค") == ["ก", "ข", "ค"]
    sheet = ["あいうえお", "かきくけこ"]
    heard = said((40.0, 45.0, "あいうえお かきくけこ"))
    assert floors(sheet, heard) == {0: 40.0 - FLOOR_MARGIN_SEC, 1: 40.0 - FLOOR_MARGIN_SEC}
    # Three shared characters are not an opening: the fourth tells the lines apart.
    assert floors(["あいうえ", "あいうお"], said((40.0, 45.0, "あいうえ あいうお"))) == {
        0: 40.0 - FLOOR_MARGIN_SEC,
        1: 40.0 - FLOOR_MARGIN_SEC,
    }
