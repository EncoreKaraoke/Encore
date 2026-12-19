"""Backing vocals as entries of their own on the host line (#5819 phase 1).

Each bracketed group in a word line becomes `{"text", "start", "end", "timing"}` in the line's `backing`
list. The host line's text, words and times are not touched, so the lead stays byte-identical and a reader
that does not know `backing` sees the document it always saw. Times are the group's own words from the one
decode (`timing: "aligned"`). A group with a word the decode did not place is `"inline"` and has no times.
There is no `concurrent` flag: the held-out check failed its gate (docs/arch/04-alignment.md §11.3).
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from typing import Any

from encore_worker.domain.lyrics.generate import Line, Word

ALIGNED = "aligned"
INLINE = "inline"

_LETTER = re.compile(r"[^\W\d_]", re.UNICODE)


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
        if depth == 0 and word.endswith(")") and _LETTER.search(" ".join(words[start : position + 1])):
            out.append((start, position + 1))
        depth = 0
    return out


def entries(line: Line) -> list[dict[str, Any]]:
    """`line`'s backing entries, in order; empty for a line with no bracketed group."""
    out: list[dict[str, Any]] = []
    for start, stop in groups([word.word for word in line.words]):
        sung: Sequence[Word] = line.words[start:stop]
        text = " ".join(word.word for word in sung)
        entry: dict[str, Any] = {"text": text[1:-1].strip()}  # a group opens on "(" and closes on ")"
        if all(word.provenance == ALIGNED for word in sung):
            entry.update(start=sung[0].start, end=max(word.end for word in sung), timing=ALIGNED)
        else:
            entry["timing"] = INLINE
        out.append(entry)
    return out
