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
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from encore_worker.domain.lyrics import ttml
from encore_worker.domain.lyrics.generate import Line, Word
from encore_worker.domain.lyrics.policy import normalised_words

ALIGNED = "aligned"
INLINE = "inline"
SOURCE = "source"

#: Share of the TTML's lead lines that must be found in the sheet, at one offset, for its backing to attach.
MATCH_SHARE = 0.8
#: Share of a TTML lead line's words that must sit in one sheet line for the two to be the same line.
LINE_WORDS = 0.5
#: How far from where the offset puts a TTML line its sheet line may lie. Another cut's lines lie further.
LAG_TOLERANCE_SEC = 1.0
MIN_MATCHED = 3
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


def _tokens(words: Sequence[tuple[str, float]], owner: int) -> list[tuple[str, float, int]]:
    return [(token, start, owner) for text, start in words for token in normalised_words([text]).split()]


def _sung(line: Line) -> list[tuple[str, float, int]]:
    """A sheet line's tokens without its bracketed groups, which the TTML holds apart from its lead."""
    aside = {n for start, stop in groups([word.word for word in line.words]) for n in range(start, stop)}
    return _tokens([(word.word, word.start) for n, word in enumerate(line.words) if n not in aside], 0)


def _offset(sheet: Sequence[list[tuple[str, float, int]]], document: Sequence[ttml.Line]) -> float | None:
    """The TTML's clock against ours: the median over its lines of each line's median word lag, ours minus
    theirs, off one alignment of the two whole word streams. None with fewer than `MIN_MATCHED` lines.

    Text alone, so a repeated chorus can pair with the wrong occurrence; the median is robust to that, and
    `_pairs` then matches every line at this one offset.
    """
    ours = [(token, start, position) for position, tokens in enumerate(sheet) for token, start, _ in tokens]
    theirs = [t for n, src in enumerate(document) for t in _tokens([(w.text, w.start) for w in src.words], n)]
    blocks = difflib.SequenceMatcher(a=[t[0] for t in theirs], b=[t[0] for t in ours], autojunk=False)
    lags: dict[int, list[float]] = {}
    for block in blocks.get_matching_blocks():
        for k in range(block.size):
            (_, at, index), (_, start, _) = theirs[block.a + k], ours[block.b + k]
            lags.setdefault(index, []).append(start - at)
    sizes = Counter(t[2] for t in theirs)
    per_line = [statistics.median(lag) for n, lag in lags.items() if len(lag) >= LINE_WORDS * sizes[n]]
    return statistics.median(per_line) if len(per_line) >= MIN_MATCHED else None


def _attach(lines: Sequence[Line], document: Sequence[ttml.Line]) -> tuple[Attached | None, str]:
    """Each TTML lead line found at the offset; its backing attached when `MATCH_SHARE` of them are.

    Found: a sheet line within `LAG_TOLERANCE_SEC` of where the offset puts it holds at least `LINE_WORDS` of
    its words. A respelling, a split or a merged line costs only its own words; another cut's lines are
    not where the offset puts them, so they are not found.
    """
    sheet = [_sung(line) for line in lines]
    offset = _offset(sheet, document)
    if offset is None:
        return None, f"too few of its {len(document)} lines matched"
    pairs = []
    for index, source in enumerate(document):
        theirs = Counter(normalised_words([source.text]).split())
        start, end = source.start + offset - LAG_TOLERANCE_SEC, source.end + offset + LAG_TOLERANCE_SEC
        near = [n for n, line in enumerate(lines) if line.start <= end and line.end >= start]
        shares = {n: sum((theirs & Counter(t[0] for t in sheet[n])).values()) for n in near}
        # The most of its words, then the nearest start: a repeated line's neighbour holds the same words.
        at = source.start + offset
        best = max(near, key=lambda n: (shares[n], -abs(lines[n].start - at)), default=None)
        if best is not None and theirs and shares[best] >= LINE_WORDS * sum(theirs.values()):
            pairs.append((index, best))
    timing = f"{len(pairs)}/{len(document)} lines found at offset {offset:+.2f} s"
    if len(pairs) < MIN_MATCHED or len(pairs) < MATCH_SHARE * len(document):
        return None, timing
    leads = [(source.start, source.end) for source in document]
    voiced = len({source.agent for source in document if source.agent}) > 1
    backing: dict[int, list[dict[str, Any]]] = {}
    voice: dict[int, str] = {}
    for index, position in pairs:
        source = document[index]
        if voiced and source.agent:
            voice.setdefault(position, source.agent)
        found = [_entry(span, offset, leads) for span in source.backing]
        if found := [entry for entry in found if entry["text"]]:
            backing.setdefault(position, []).extend(found)  # two TTML lines may share one sheet line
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
