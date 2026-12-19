"""Apple-style TTML (the amll-ttml-db format), read for its singers and backing vocals (#5819 phase 2).

Our own reader, the AMLL player being AGPL-3.0. Each `<p>` is a lead line: its role-less spans are the lead's
words, its `ttm:agent` the singer, and each `ttm:role="x-bg"` span one backing vocal with the source's own
times. A `<p>` holding only backing belongs to the lead line before it. Translation and romanisation roles
are skipped. A document with a DOCTYPE or an ENTITY is refused before parsing: the file is network input.
How the result is used: docs/arch/04-alignment.md §11.3.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET  # noqa: S405 - entity declarations are refused before parsing
from collections.abc import Iterator
from dataclasses import dataclass

_TTML = "{http://www.w3.org/ns/ttml}"
_TTM = "{http://www.w3.org/ns/ttml#metadata}"

_DECLARATION = re.compile(r"<!\s*(?:DOCTYPE|ENTITY)", re.IGNORECASE)


@dataclass(frozen=True, slots=True)
class Span:
    text: str
    start: float
    end: float


@dataclass(frozen=True, slots=True)
class Line:
    """One lead line: its words, its singer (`""` when untagged) and the backing vocals sung with it."""

    words: tuple[Span, ...]
    agent: str = ""
    backing: tuple[Span, ...] = ()

    @property
    def text(self) -> str:
        return " ".join(word.text for word in self.words)

    @property
    def start(self) -> float:
        return self.words[0].start

    @property
    def end(self) -> float:
        return max(word.end for word in self.words)


def seconds(stamp: str | None) -> float | None:
    """`h:mm:ss.sss`, `mm:ss.sss`, `ss.sss` or `12.5s` in seconds; None when absent or unreadable."""
    text = (stamp or "").strip()
    try:
        if text.endswith("s") and ":" not in text:
            return float(text[:-1])
        parts = [float(part) for part in text.split(":")] if text else []
    except ValueError:
        return None
    if not parts or len(parts) > 3:
        return None
    while len(parts) < 3:
        parts.insert(0, 0.0)
    return parts[0] * 3600.0 + parts[1] * 60.0 + parts[2]


def parse(xml: str) -> tuple[Line, ...] | None:
    """The document's lead lines in order, or None for a refused or unreadable document."""
    if _DECLARATION.search(xml):
        return None
    try:
        root = ET.fromstring(xml)  # noqa: S314 - no DOCTYPE, so no entity can expand
    except ET.ParseError:
        return None
    lines: list[Line] = []
    for paragraph in root.iter():
        if paragraph.tag not in (f"{_TTML}p", "p"):
            continue
        words = tuple(_words(paragraph))
        backing = tuple(_backing(paragraph))
        if words:
            lines.append(Line(words, str(paragraph.get(f"{_TTM}agent") or ""), backing))
        elif lines and backing:
            last = lines[-1]
            lines[-1] = Line(last.words, last.agent, (*last.backing, *backing))
    return tuple(lines)


def _words(paragraph: ET.Element) -> Iterator[Span]:
    """The lead's words: role-less spans, joined into one word unless the markup puts whitespace between."""
    word: Span | None = None
    joined = False
    for span in paragraph:
        if span.tag not in (f"{_TTML}span", "span"):
            continue
        if span.get(f"{_TTM}role") is not None:
            joined = False
            continue
        text = (span.text or "").strip()
        start, end = seconds(span.get("begin")), seconds(span.get("end"))
        if text and start is not None and end is not None:
            if word is not None and joined:
                word = Span(word.text + text, word.start, max(word.end, end))
            else:
                if word is not None:
                    yield word
                word = Span(text, start, max(start, end))
        tail = span.tail or ""
        joined = tail == tail.strip()
    if word is not None:
        yield word


def _backing(paragraph: ET.Element) -> Iterator[Span]:
    """Each `x-bg` span: its words' text and the extent of its timed children, else its own stamps."""
    for span in paragraph:
        if span.get(f"{_TTM}role") != "x-bg":
            continue
        sung = [child for child in span if child.get(f"{_TTM}role") is None]
        starts = [s for s in (seconds(child.get("begin")) for child in sung) if s is not None]
        ends = [e for e in (seconds(child.get("end")) for child in sung) if e is not None]
        start = min(starts) if starts else seconds(span.get("begin"))
        end = max(ends) if ends else seconds(span.get("end"))
        text = " ".join("".join((child.text or "") + (child.tail or "") for child in sung).split())
        if text and start is not None and end is not None:
            yield Span(text, start, max(start, end))
