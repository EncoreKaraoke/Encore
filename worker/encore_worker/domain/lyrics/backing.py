"""Backing vocals as entries of their own on the host line (#5819 phases 1 and 2).

Each bracketed group in a word line becomes `{"text", "start", "end", "timing"}` in the line's `backing`
list. The host line's text, words and times are not touched, so the lead stays byte-identical and a reader
that does not know `backing` sees the document it always saw. Times are the group's own words from the one
decode (`timing: "aligned"`). A group with a word the decode did not place is `"inline"` and has no times.
`from_source` adds a word-timed TTML's backing (`timing: "source"`, with `concurrent`) on the lines it
matches, once the TTML passes the line-match and offset guards (docs/arch/04-alignment.md §11.3).
"""

from __future__ import annotations

import difflib
import re
import statistics
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from encore_worker.domain.lyrics import ttml
from encore_worker.domain.lyrics.generate import Line, Word
from encore_worker.domain.lyrics.policy import normalised_words

ALIGNED = "aligned"
INLINE = "inline"
SOURCE = "source"

#: Share of the TTML's lead lines that must match a sheet line, in order, for its backing to attach.
MATCH_SHARE = 0.8
#: Word-level similarity at which a TTML lead line and a sheet line are the same line.
LINE_SIMILARITY = 0.8
#: Matched lines whose lag sits this close to the median lag: fewer than `MATCH_SHARE` of them is another cut.
LAG_TOLERANCE_SEC = 1.0
MIN_MATCHED = 3
#: How far ahead of the last match a TTML line looks for its sheet line (a sheet may repeat or skip some).
WINDOW = 6
#: As `overlap.py`'s rule: a backing span sung over a lead line by at least this much is concurrent.
OVERLAP_SEC = 0.2

_LETTER = re.compile(r"[^\W\d_]", re.UNICODE)
_TRAILING = ",.;:!?…'\"’”"


def groups(words: Sequence[str]) -> list[tuple[int, int]]:
    """Every balanced bracketed run of TOKENS as `(start, stop)`, `stop` exclusive, with a letter in it.

    Token-anchored, as `parts`' R1 is: a group opening inside a token is not one, and an unbalanced line has
    none. Unlike R1, a group that opens the line or is the whole line counts: it is still backing.
    """
    out: list[tuple[int, int]] = []
    depth = 0
    start = 0
    for position, word in enumerate(words):
        if depth == 0:
            if not word.startswith("("):
                continue
            start = position
        depth += word.count("(") - word.count(")")
        if depth > 0:
            continue
        # `(oh),` closes its group too: punctuation after the bracket is the line's, not the group's.
        closed = word.rstrip(_TRAILING).endswith(")")
        if depth == 0 and closed and _LETTER.search(" ".join(words[start : position + 1])):
            out.append((start, position + 1))
        depth = 0
    return out


def entries(line: Line) -> list[dict[str, Any]]:
    """`line`'s backing entries, in order; empty for a line with no bracketed group."""
    out: list[dict[str, Any]] = []
    for start, stop in groups([word.word for word in line.words]):
        sung: Sequence[Word] = line.words[start:stop]
        text = " ".join(word.word for word in sung).rstrip(_TRAILING)
        entry: dict[str, Any] = {"text": text[1:-1].strip()}  # a group opens on "(" and closes on ")"
        if all(word.provenance == ALIGNED for word in sung):
            entry.update(start=sung[0].start, end=max(word.end for word in sung), timing=ALIGNED)
        else:
            entry["timing"] = INLINE
        out.append(entry)
    return out


@dataclass(frozen=True, slots=True)
class Attached:
    """What a TTML adds, keyed by position in the decoded lines, and the trail's account of it."""

    backing: Mapping[int, list[dict[str, Any]]] = field(default_factory=dict)
    voice: Mapping[int, str] = field(default_factory=dict)
    note: str = ""


def from_source(lines: Sequence[Line], documents: Sequence[tuple[ttml.Line, ...] | None]) -> Attached:
    """The first document, in the order given, whose lines are this sheet's; else empty, with the reasons."""
    refused: list[str] = []
    for number, document in enumerate(documents, start=1):
        if not document:
            refused.append(f"#{number} unreadable or refused")
            continue
        attached, why = _attach(lines, document)
        if attached is None:
            refused.append(f"#{number} {why}")
            continue
        tail = f"; refused {', '.join(refused)}" if refused else ""
        note = f"amll: used #{number} of {len(documents)}, {why}{tail}"
        return Attached(attached.backing, attached.voice, note)
    return Attached(note=f"amll: refused {', '.join(refused)}" if refused else "")


def _lead_key(text: str) -> list[str]:
    """A sheet line's words without its bracketed groups, which the TTML holds apart from its lead."""
    words = text.split()
    for start, stop in reversed(groups(words)):
        del words[start:stop]
    return normalised_words([" ".join(words)]).split()


def _match(lines: Sequence[Line], document: Sequence[ttml.Line]) -> list[tuple[int, int]]:
    """`(ttml index, line position)` pairs, in order on both sides."""
    keys = [_lead_key(line.text) for line in lines]
    pairs: list[tuple[int, int]] = []
    cursor = 0
    for index, source in enumerate(document):
        theirs = normalised_words([source.text]).split()
        for position in range(cursor, min(cursor + WINDOW, len(lines))):
            if theirs and difflib.SequenceMatcher(a=theirs, b=keys[position]).ratio() >= LINE_SIMILARITY:
                pairs.append((index, position))
                cursor = position + 1
                break
    return pairs


def _attach(lines: Sequence[Line], document: Sequence[ttml.Line]) -> tuple[Attached | None, str]:
    pairs = _match(lines, document)
    matched = f"{len(pairs)}/{len(document)} lines matched"
    if len(pairs) < MIN_MATCHED or len(pairs) < MATCH_SHARE * len(document):
        return None, matched
    lags = [lines[position].start - document[index].start for index, position in pairs]
    offset = statistics.median(lags)
    steady = sum(1 for lag in lags if abs(lag - offset) <= LAG_TOLERANCE_SEC) / len(lags)
    timing = f"{matched}, offset {offset:+.2f} s, {steady:.0%} within {LAG_TOLERANCE_SEC:.0f} s of it"
    if steady < MATCH_SHARE:
        return None, timing
    leads = [(source.start, source.end) for source in document]
    voiced = len({source.agent for source in document if source.agent}) > 1
    backing: dict[int, list[dict[str, Any]]] = {}
    voice: dict[int, str] = {}
    for index, position in pairs:
        source = document[index]
        if voiced and source.agent:
            voice[position] = source.agent
        found = [_entry(span, offset, leads) for span in source.backing]
        if found := [entry for entry in found if entry["text"]]:
            backing[position] = found
    every = [entry for found in backing.values() for entry in found]
    concurrent = sum(1 for entry in every if entry["concurrent"])
    found_note = f"{len(every)} backing on {len(backing)} lines, {concurrent} concurrent"
    return Attached(backing, voice), f"{timing}, {found_note}"


def _entry(span: ttml.Span, offset: float, leads: Sequence[tuple[float, float]]) -> dict[str, Any]:
    over = max((min(span.end, end) - max(span.start, start) for start, end in leads), default=0.0)
    return {
        "text": span.text.strip().removeprefix("(").removesuffix(")").strip(),
        "start": round(span.start + offset, 3),
        "end": round(span.end + offset, 3),
        "timing": SOURCE,
        "concurrent": over >= OVERLAP_SEC,
    }
