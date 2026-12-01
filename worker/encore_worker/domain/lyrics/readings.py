"""Each lyric word's slice of its line's reading, so the TV fills the reading with the words (proposal 49).

Display-only, like the reading itself (XA-19): one `[start, end)` range into `line.romanization` per word,
in order. Exact where a word owns whole pieces of the reading (a pinyin syllable per hanzi, an RR word per
eojeol, a MeCab token's romaji); where several words share one piece (a token of three characters timed one
character at a time) the piece's letters are split between them in proportion to their characters, so the
fill is exact at every piece's edge and a guess inside one. None, and the TV shows the reading unfilled,
whenever the pieces do not rebuild the published reading exactly or a word cannot be found in the line:
a fill out of step with the words is worse than none. docs/arch/04-alignment.md §11.4.
"""

from __future__ import annotations

from collections.abc import Sequence

from encore_worker.domain.lyrics.romanize import Unit


def slices(text: str, words: Sequence[str], reading: str, units: Sequence[Unit]) -> list[list[int]] | None:
    """Each word's `[start, end)` in `reading`, or None (see the module docstring)."""
    placed, spelled = _placed(units)
    if spelled != reading or not words:
        return None
    out: list[list[int]] = []
    at, last = 0, 0
    for word in words:
        start = text.find(word.strip(), at)
        if start < 0 or not word.strip():
            return None
        at = start + len(word.strip())
        a, b = _span(placed, start, at)
        a, b = max(a, last), max(b, a, last)
        out.append([a, b])
        last = b
    return out


def _placed(units: Sequence[Unit]) -> tuple[list[tuple[int, int, int, int]], str]:
    """Each unit as (char start, char end, reading start, reading end), and the reading they spell."""
    placed: list[tuple[int, int, int, int]] = []
    reading = ""
    spaced = False
    for a, b, piece, space in units:
        piece = " ".join(piece.split())
        if piece and reading and spaced:
            reading += " "
        placed.append((a, b, len(reading), len(reading) + len(piece)))
        reading += piece
        spaced = space if piece else spaced
    return placed, reading


def _span(placed: Sequence[tuple[int, int, int, int]], start: int, end: int) -> tuple[int, int]:
    """The reading range of characters `[start, end)`: whole pieces inside it, and a share of each piece that
    straddles one of its edges, by characters."""
    lo: int | None = None
    hi = 0
    for a, b, ra, rb in placed:
        if b <= start or a >= end or rb == ra:
            continue
        width = b - a
        left = ra + round((max(a, start) - a) / width * (rb - ra))
        right = ra + round((min(b, end) - a) / width * (rb - ra))
        lo = left if lo is None else min(lo, left)
        hi = max(hi, right)
    if lo is None:  # a word no piece reads (punctuation timed as a word): an empty slice where it sits
        before = [rb for a, _b, _ra, rb in placed if a < start]
        lo = hi = max(before, default=0)
    return lo, hi
