"""A line's LEAD WORD, kept inside its line on a claim-less decode. One word per line, forward only.

With no claim to window a line, the global decode is free to start a line's first word on a stray frame
seconds before the rest of the line is sung: the second word sits on the singing and the first one is
stranded in the silence before it. On the 22-song CPU bench that is 20 of the 30 lines published more than
2 s off (#6014). The STEM is the witness: when it is mostly silent between the first two onsets, the first
one moves forward to where the voiced run that reaches the second word begins, never more than
`MAX_LEAD_SEC` before that word and never earlier than where the decode put it.

PURE: the step measures the voiced spans (`activity.voiced_spans`) and hands them over. Why this is not the
onset snap §13 rejects, and why XA-01 reads the way it does: docs/arch/04-alignment.md §10.1.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from encore_worker.domain.lyrics.generate import Generated, Line, Syllable, Word

#: Seconds between a line's first two onsets under which the first word is never questioned: a held or
#: slow-sung opening word is routine at that spacing.
MIN_GAP_SEC = 1.5

#: The voiced share of the stretch between the two onsets under which the stem calls it SILENT. Below one so
#: a block of breath or bleed does not veto the move.
SILENT_SHARE = 0.8

#: The most a moved word may sit before the second word: a run that starts earlier is a previous phrase's
#: tail or an intro, not this word.
MAX_LEAD_SEC = 0.6

#: Seconds trimmed off each side of the stretch the share is read on: the first word's own sound, and the
#: run-up into the second word, are not the gap.
_EDGE_SEC = (0.2, 0.3)

#: Seconds past a span's end within which a word still counts as reached by it — one block of the 0.5 s
#: grid, halved.
_REACH_SEC = 0.25


def keep_leads(generated: Generated, voiced: Sequence[tuple[float, float]]) -> Generated:
    """`generated` with each stranded lead word moved forward into its line. Only a line's FIRST word moves.

    `voiced` is the vocals STEM's `activity.voiced_spans`, in seconds and in order. A line moves only when
    its first two onsets are more than `MIN_GAP_SEC` apart and the stem is voiced for under `SILENT_SHARE`
    of the stretch between them. The word then starts at the later of the voiced run reaching the second
    word and `MAX_LEAD_SEC` before it, never before its own start. Identity on a line that does not qualify.
    """
    if not voiced:
        return generated
    lines = tuple(_kept(line, voiced) for line in generated.lines)
    return generated if lines == generated.lines else replace(generated, lines=lines)


def moved_leads(before: Generated, after: Generated) -> list[float]:
    """Seconds each moved lead word went forward, ascending: what the trail reports."""
    return sorted(
        b.words[0].start - a.words[0].start
        for a, b in zip(before.lines, after.lines, strict=True)
        if a.words and b.words[0].start > a.words[0].start
    )


def _kept(line: Line, voiced: Sequence[tuple[float, float]]) -> Line:
    if len(line.words) < 2:
        return line
    first, second = line.words[0], line.words[1]
    if first.end <= first.start or second.start - first.start <= MIN_GAP_SEC:
        return line  # a zero-width word is an interpolated placeholder, not an onset
    if _voiced_share(voiced, first.start + _EDGE_SEC[0], second.start - _EDGE_SEC[1]) >= SILENT_SHARE:
        return line
    run = _run_start(voiced, second.start)
    floor = second.start - MAX_LEAD_SEC
    start = max(first.start, floor if run is None else max(run, floor))
    if start <= first.start:
        return line
    moved = _shifted(first, start, second.start)
    return replace(
        line, words=(moved, *line.words[1:]), start=min(moved.start, *(w.start for w in line.words[1:]))
    )


def _voiced_share(voiced: Sequence[tuple[float, float]], a: float, b: float) -> float:
    if b <= a:
        return 1.0
    return sum(max(0.0, min(end, b) - max(start, a)) for start, end in voiced) / (b - a)


def _run_start(voiced: Sequence[tuple[float, float]], t: float) -> float | None:
    """The start of the voiced span `t` sits in (or just past), or None when the stem is silent there."""
    for start, end in voiced:
        if start <= t <= end + _REACH_SEC:
            return start
    return None


def _shifted(word: Word, start: float, cap: float) -> Word:
    """`word` moved to `start`, keeping its length but never ending past `cap` (the next word's onset)."""
    delta = start - word.start
    end = max(start, min(word.end + delta, cap))
    return replace(
        word, start=start, end=end, syllables=tuple(_clamp(s, delta, start, end) for s in word.syllables)
    )


def _clamp(syllable: Syllable, delta: float, low: float, high: float) -> Syllable:
    return replace(
        syllable,
        start=min(max(syllable.start + delta, low), high),
        end=min(max(syllable.end + delta, low), high),
    )
