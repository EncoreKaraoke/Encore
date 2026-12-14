"""The caption parser: cues from a WebVTT or SRT body, YouTube's rolling auto-captions included.

Pure text in, segments out. Its four rules are docs/arch/05-worker.md §6.1.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from encore_worker.domain.document import Segment
from encore_worker.domain.lyrics.clean import clean_segments


def parse_vtt(text: str, *, authored: bool = False) -> tuple[Segment, ...]:
    """Cues from a WebVTT or SRT body, with YouTube's ROLLING auto-caption shape handled.

    One parser for both formats, body lines joined with SPACES (with NEWLINES in an `authored` track: a
    person's own line breaks), and four rules for a roll-up — each of them a defect the parser this replaced
    had: docs/arch/05-worker.md §6.1, with the counts in LOG.md, "Caption cues: the two populations a duration
    floor separates".
    """
    blocks: list[tuple[tuple[float, float], list[str]]] = []
    open_at: tuple[float, float] | None = None
    body: list[str] = []

    def close() -> None:
        nonlocal open_at, body
        if open_at is not None:
            blocks.append((open_at, [line for line in body if line.strip()]))
        open_at, body = None, []

    # NO `.strip()` ON THE LINE ITSELF: a line of one space is cue payload (docs/arch/05-worker.md §6.1).
    for raw in text.replace("\r\n", "\n").split("\n"):
        line = raw.lstrip("﻿").rstrip("\r")
        found = _TIMESTAMP.search(line)
        if found is not None:
            close()
            open_at = (_secs(*found.groups()[:4]), _secs(*found.groups()[4:]))
            continue
        if not line:
            close()
            continue
        if open_at is not None:
            body.append(line)
    close()

    # RULE 3's VERDICT IS READ OVER THE WHOLE TRACK BEFORE ANY CUE IS BUILT (`_track_roll`), because that is
    # what it is a fact about (docs/arch/05-worker.md §6.1).
    rolling = _track_roll(blocks).certain
    cues: list[dict[str, object]] = []
    for span, lines in blocks:
        cue = _cue_of(span, lines, previous=cues[-1] if cues else None, rolling=rolling, authored=authored)
        if cue is not None:
            cues.append(cue)
    # CAPTION FORMAT IS NOT LYRIC, and published unfiltered it was drawn on the television as words to sing
    # (docs/arch/05-worker.md §6.1; docs/arch/04-alignment.md §8 for what is deliberately kept).
    return clean_segments(cues)


#: WebVTT may leave the hours out (`01:02.500`); SRT never does.
_STAMP = r"(?:(\d{1,2}):)?(\d\d):(\d\d)[.,](\d{1,3})"
_TIMESTAMP = re.compile(_STAMP + r"\s*-->\s*" + _STAMP)

#: An inline per-word onset in a roll-up track: `we're<00:00:19.039><c> no</c>`. The tag PRECEDES the word
#: it times, and the cue's own start times the first.
_INLINE_ONSET = re.compile(f"<{_STAMP}>")

#: Markup inside a cue line, removed only for the word split and the carry comparison: the published text
#: keeps it until `clean_line` decides what is format.
_TAG_SPAN = re.compile(r"</?[a-zA-Z][^<>]*>")

#: Seconds below which a cue is a roll-up MARKER rather than a caption: placed in the EMPTY band the two
#: populations leave, 10 ms markers against 1.15 s captions. NOT a frame count — it is 2.5 of `adapters/ml`'s
#: 20 ms hops (LOG.md, "Caption cues: the two populations a duration floor separates").
MIN_CUE_SEC = 0.05

#: How many cues must overlap their predecessor before OVERLAP ALONE proves a roll-up. One pair is not a
#: convention and latching on it deleted a repeated line (docs/arch/05-worker.md §6.1; LOG.md, "Caption cues:
#: the two populations a duration floor separates", for the 16-track census).
_ROLLING_OVERLAPS = 2


@dataclass(frozen=True, slots=True)
class _Roll:
    """A track's accumulated roll-up evidence, rule 3's precondition.

    A record and not a bool because the two signals are of unequal strength: a tag PROVES the track tags its
    words, where an overlap has to REPEAT before it proves anything (`_ROLLING_OVERLAPS`).
    """

    tagged: bool = False
    overlaps: int = 0

    @property
    def certain(self) -> bool:
        """Is the track a roll-up, so rule 3's carry removal applies to every cue of it?"""
        return self.tagged or self.overlaps >= _ROLLING_OVERLAPS


def _cue_of(
    span: tuple[float, float],
    body: Sequence[str],
    previous: Mapping[str, object] | None,
    *,
    rolling: bool,
    authored: bool = False,
) -> dict[str, object] | None:
    """One cue, or None when it carries no words, is a roll-up marker, or is all carried-over text.

    `previous` is the last cue this parse KEPT and `rolling` is the WHOLE TRACK's verdict, decided before the
    first cue is built; both choices are docs/arch/05-worker.md §6.1, as is an `authored` cue's kept breaks.
    """
    start, end = span
    if end - start < MIN_CUE_SEC:
        return None
    lines = [line for line in body if line.strip()]
    if not lines:
        return None  # a timestamp and no words is a positioning or style cue, not a lyric
    lines = _rolled(lines, previous, rolling=rolling)
    if not lines:
        return None
    text = ("\n" if authored else " ").join(lines).strip()
    if not text:
        return None
    cue: dict[str, object] = {"start": start, "end": end, "text": text}
    words = _inline_words(lines, start, end)
    if words:
        cue["words"] = words
    return cue


def _track_roll(blocks: Sequence[tuple[tuple[float, float], Sequence[str]]]) -> _Roll:
    """The whole track's roll-up evidence: a tag, which is proof on its own, and overlaps, which are COUNTED.

    ADJACENCY IS NOT OVERLAP, and a marker or positioning cue is not evidence either
    (docs/arch/05-worker.md §6.1).
    """
    tagged = False
    overlaps = 0
    previous_end: float | None = None
    for (start, end), lines in blocks:
        if end - start < MIN_CUE_SEC or not lines:
            continue
        if any(_INLINE_ONSET.search(line) for line in lines):
            tagged = True
        if previous_end is not None and start < previous_end:
            overlaps += 1
        previous_end = end
    return _Roll(tagged=tagged, overlaps=overlaps)


def _rolled(lines: Sequence[str], previous: Mapping[str, object] | None, *, rolling: bool) -> list[str]:
    """Rule 3: the roll-up's carried-over leading lines removed, or `lines` unchanged.

    The carry is TEXT IDENTITY against what the previous cue published, and identity alone is not enough — the
    track must be a roll-up first (`rolling`), or an ordinary repeated line is deleted from the served text.
    docs/arch/05-worker.md §6.1.
    """
    if previous is None or len(lines) < 2 or not rolling:
        return list(lines)
    carried = _plain(str(previous.get("text") or ""))
    if not carried:
        return list(lines)
    kept = list(lines)
    while len(kept) > 1 and _plain(kept[0]) and carried.endswith(_plain(kept[0])):
        kept.pop(0)
    return kept


def _plain(line: str) -> str:
    """A cue line with its inline onsets and tags removed, whitespace collapsed — for comparison only."""
    return re.sub(r"\s+", " ", _INLINE_ONSET.sub("", _TAG_SPAN.sub("", line))).strip()


def _inline_words(lines: Sequence[str], start: float, end: float) -> tuple[Segment, ...]:
    """Rule 4: `<hh:mm:ss.mmm>`-tagged words as word claims, or empty when the cue carries no tags.

    EVERY WORD GETS A SPAN, and A TAG TIMES A RUN rather than always one word, so the run is APPORTIONED by
    character count; a cue is refused whole only when it carries NO tag at all. docs/arch/05-worker.md §6.1.
    """
    runs: list[tuple[float, list[str]]] = []
    tagged = False
    for line in lines:
        for at, piece in _onset_runs(line):
            if at is not None:
                tagged = True
            tokens = _TAG_SPAN.sub(" ", piece).split()
            if not tokens:
                continue
            if at is None:
                # The run no tag opens: the cue's own start on its first line, and the run the line before
                # left open on a later one (docs/arch/05-worker.md §6.1).
                if runs:
                    runs[-1][1].extend(tokens)
                    continue
                at = start
            runs.append((at, tokens))
    if not tagged or not runs:
        return ()
    out: list[Segment] = []
    for index, (at, tokens) in enumerate(runs):
        closes = runs[index + 1][0] if index + 1 < len(runs) else end
        out.extend(_apportioned(tokens, at, max(at, closes)))
    return tuple(out)


def _apportioned(tokens: Sequence[str], low: float, high: float) -> list[Segment]:
    """`tokens` across `[low, high]` BY CHARACTER COUNT — one claim each, and no zero-width span unless the
    room itself is zero, which no clock could separate either."""
    room = max(0.0, high - low)
    total = sum(len(token) for token in tokens) or 1
    out: list[Segment] = []
    at = low
    for position, token in enumerate(tokens):
        closes = high if position == len(tokens) - 1 else at + room * (len(token) / total)
        out.append({"word": token, "start": at, "end": max(at, closes)})
        at = max(at, closes)
    return out


def _onset_runs(line: str) -> list[tuple[float | None, str]]:
    """The line as `(onset of what follows, text)` runs. The first run's onset is None (the cue's own)."""
    out: list[tuple[float | None, str]] = []
    at: float | None = None
    pos = 0
    for found in _INLINE_ONSET.finditer(line):
        out.append((at, line[pos : found.start()]))
        at = _secs(*found.groups())
        pos = found.end()
    out.append((at, line[pos:]))
    return out


def _secs(hours: str | None, minutes: str, seconds: str, millis: str) -> float:
    return int(hours or 0) * 3600 + int(minutes) * 60 + int(seconds) + int(millis.ljust(3, "0")) / 1000.0
