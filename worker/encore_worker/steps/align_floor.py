"""The intro floor: a blind decode may not start singing before the transcript first hears the sheet (#6257).

A sheet with no line times decodes over the whole recording, so a spoken intro takes the first lines. The
stem's transcript (`TimeRequest.heard`) floors the FIRST line whose opening words open no other line and are
said once, or the first line after talk the sheet is not in; a decode that put that line far earlier is
decoded again, split at that line and that frame. Where the floor does not bind, the first decode is
returned untouched. Then the lines the audio does not support (`unheard`) are left untimed: an honest
"can't time this" over a wrong line. docs/arch/04-alignment.md §3.3-3.4.
"""

from __future__ import annotations

import asyncio
import itertools
import re
from collections import Counter
from collections.abc import Callable, Mapping, Sequence
from typing import Any

from encore_worker.adapters.ports import InfraFault
from encore_worker.domain.lyrics.generate import Decoder, Generated, Line, char_targets, line_blocks
from encore_worker.domain.lyrics.policy import Tier
from encore_worker.steps.align_core import StepCore
from encore_worker.steps.records import TimeRequest

#: Words a line opens with, and seconds a floor sits under its segment's start, since a batched whisperX
#: segment can start up to 2.6 s after its first word (LOG.md, "A spoken intro in blind mode").
OPENING_WORDS, FLOOR_MARGIN_SEC = 3, 3.0
#: How far under its floor a decode must start the line for the floor to act: a transcript can say an
#: opening in a segment that starts after the line was sung (Buckley's line 15, 4.6 s), so a decode this
#: close is within the floor's own error, where a spoken intro puts lines tens of seconds early.
BIND_SEC = 10.0
#: A character of a script written without spaces (kana, Han, Thai) is a token on its own; elsewhere a run
#: of letters, with one inner apostrophe. A kana or Thai character is a syllable, so a line opening with one
#: is floored on `SYLLABIC_WORDS` of them.
_NO_SPACE = "\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f"
_TOKEN = re.compile(rf"[{_NO_SPACE}]|[^\W\d_{_NO_SPACE}]+(?:'[^\W\d_{_NO_SPACE}]+)?", re.UNICODE)
_SYLLABIC, SYLLABIC_WORDS = re.compile("[\u3040-\u30ff\u0e00-\u0e7f]"), 4
#: A segment of this many words with no three-word run of the sheet is TALK; the first segment that has
#: one hears the sheet when this share of its runs are the sheet's (LOG.md, "Talk, crams and held words").
TALK_WORDS, SUNG_SHARE = 10, 0.5
#: A line this much of whose span lies in talk is not sung there.
TALK_SHARE = 0.8
#: Talk in which one word makes up this share of the words is Whisper looping over singing it cannot read
#: (one word 24 times over a sung rap opening, #6328), not speech: it neither floors nor untimes.
LOOP_SHARE = 0.6
#: A transcript the talk rules may read: this share of its segments hear the sheet, and this many segments a
#: minute. Whisper told the wrong language (a Spanish stem as English) hears almost none, and a coarse one
#: cannot place talk; either way "no run of the sheet" stops meaning "not sung".
HEARD_SHARE, SEGMENTS_PER_MIN = 0.3, 6.0
#: A CRAM is this many lines in a row decoded faster than this per word, each with a word scored under
#: `BAD_WORD_SCORE`, where under `VOCAB_SHARE` of the transcript's words within `NEAR_SEC` are the sheet's.
CRAM_LINES, CRAM_WORD_SEC, BAD_WORD_SCORE = 5, 0.25, -5.0
VOCAB_SHARE, NEAR_SEC = 0.3, 1.0


def tokens(text: str) -> list[str]:
    return [t.lower() for t in _TOKEN.findall(text)]


def _runs(words: Sequence[str]) -> list[tuple[str, ...]]:
    return [tuple(words[i : i + 3]) for i in range(len(words) - 2)]


Heard = tuple[float, float, int, int, int, Counter[str]]


def _heard(sheet: Sequence[str], heard: Sequence[Mapping[str, Any]]) -> list[Heard]:
    """(start, end, words, runs, runs in the sheet, word counts) per transcript segment, in time order."""
    grams = set(_runs([t for line in sheet for t in tokens(line)]))
    out: list[Heard] = []
    for s in sorted(heard, key=lambda s: float(s.get("start") or 0.0)):
        words = tokens(str(s.get("text") or ""))
        runs = _runs(words)
        hits = sum(r in grams for r in runs)
        start, end = float(s.get("start") or 0.0), float(s.get("end") or 0.0)
        out.append((start, end, len(words), len(runs), hits, Counter(words)))
    return out


def _looped(talk: Sequence[Heard]) -> bool:
    """Whether one word makes up `LOOP_SHARE` of `talk`'s words: a Whisper loop, not speech."""
    counts = sum((s[5] for s in talk), Counter[str]())
    total = sum(counts.values())
    return total > 0 and max(counts.values()) >= LOOP_SHARE * total


def readable(segs: Sequence[Heard]) -> bool:
    """Whether "no run of the sheet" can mean "not sung" on this transcript (`HEARD_SHARE`)."""
    if not segs:
        return False
    minutes = max(s[1] for s in segs) / 60.0
    hearing = sum(1 for s in segs if s[4])
    return hearing >= HEARD_SHARE * len(segs) and len(segs) >= SEGMENTS_PER_MIN * minutes


def talk_floor(sheet: Sequence[str], heard: Sequence[Mapping[str, Any]]) -> float | None:
    """The earliest the FIRST line may start, after talk: the start of the first segment that hears the
    sheet, less the margin, when talk came before it and most of that segment is the sheet."""
    segs = _heard(sheet, heard)
    if not readable(segs):
        return None
    for i, (start, _end, _words, runs, hits, _counts) in enumerate(segs):
        if hits:
            talk = segs[:i]
            sung = sum(s[2] for s in talk) >= TALK_WORDS and not _looped(talk) and hits >= SUNG_SHARE * runs
            return max(0.0, start - FLOOR_MARGIN_SEC) if sung else None
    return None


def _talk(segs: Sequence[Heard]) -> list[tuple[float, float]]:
    """The intro's TALK: the segments before the first that hears the sheet, `TALK_WORDS` words or more.
    Only the intro: mid-song, a sung line Whisper mishears can share no run with the sheet either."""
    run = list(itertools.takewhile(lambda s: not s[4], segs))
    return [(run[0][0], run[-1][1])] if sum(s[2] for s in run) >= TALK_WORDS and not _looped(run) else []


def _runs_of(indices: set[int], n: int) -> set[int]:
    """The members of `indices` in runs of `n` or more consecutive integers."""
    out: set[int] = set()
    run: list[int] = []
    for i in [*sorted(indices), None]:
        if run and (i is None or i != run[-1] + 1):
            out |= set(run) if len(run) >= n else set()
            run = []
        if i is not None:
            run.append(i)
    return out


def crammed(lines: Sequence[Line]) -> set[int]:
    """Indices of the lines in runs of `CRAM_LINES` or more fast, badly scored lines, one other bridged."""
    fast = [
        bool(ln.words)
        and sum(w.end - w.start for w in ln.words) < CRAM_WORD_SEC * len(ln.words)
        and min(w.score for w in ln.words) < BAD_WORD_SCORE
        for ln in lines
    ]
    fast = [f or (0 < k < len(fast) - 1 and fast[k - 1] and fast[k + 1]) for k, f in enumerate(fast)]
    out: set[int] = set()
    k = 0
    while k < len(fast):
        j = k
        while j < len(fast) and fast[j]:
            j += 1
        if j - k >= CRAM_LINES:
            out |= {lines[i].index for i in range(k, j)}
        k = max(j, k + 1)
    return out


def _said(heard: Sequence[Mapping[str, Any]]) -> list[tuple[float, str]]:
    """Each transcript word at its place in its segment, the segment's words spaced evenly."""
    out: list[tuple[float, str]] = []
    for s in heard:
        words = tokens(str(s.get("text") or ""))
        a, b = float(s.get("start") or 0.0), float(s.get("end") or 0.0)
        out += [(a + (b - a) * (i + 0.5) / len(words), w) for i, w in enumerate(words)]
    return out


def unheard(lines: Sequence[Line], sheet: Sequence[str], heard: Sequence[Mapping[str, Any]]) -> set[int]:
    """Lines the audio does not support, on a `readable` transcript: inside the intro's talk, or in a cram
    the transcript there does not say. Each is left untimed, an honest "can't time this" over a wrong line."""
    segs = _heard(sheet, heard)
    if not readable(segs):
        return set()
    talk = _talk(segs)
    vocab = {t for line in sheet for t in tokens(line)}
    said = _said(heard)
    out, cram = set(), set()
    fast = crammed(lines)
    for ln in lines:
        inside = sum(max(0.0, min(b, ln.end) - max(a, ln.start)) for a, b in talk)
        if ln.end > ln.start and inside >= TALK_SHARE * (ln.end - ln.start):
            out.add(ln.index)
        elif ln.index in fast:
            near = [w for at, w in said if ln.start - NEAR_SEC <= at <= ln.end + NEAR_SEC]
            if sum(w in vocab for w in near) < VOCAB_SHARE * len(near) or not near:
                cram.add(ln.index)
    return out | _runs_of(cram, CRAM_LINES)


def floors(sheet: Sequence[str], heard: Sequence[Mapping[str, Any]]) -> dict[int, float]:
    """{line: the earliest it may start}: the start of the one segment that says the line's opening words,
    less the margin. A floor above a LATER line's is dropped, the transcript having missed a first sing."""
    words = [(t, float(s.get("start") or 0.0)) for s in heard for t in tokens(str(s.get("text") or ""))]
    said: dict[tuple[str, ...], list[float]] = {}
    for n in (OPENING_WORDS, SYLLABIC_WORDS):
        for j in range(len(words) - n + 1):
            said.setdefault(tuple(w for w, _ in words[j : j + n]), []).append(words[j][1])
    lines = [tokens(line) for line in sheet]
    widths = [
        SYLLABIC_WORDS if any(_SYLLABIC.match(t) for t in toks[:OPENING_WORDS]) else OPENING_WORDS
        for toks in lines
    ]
    opens = [tuple(toks[:n]) for toks, n in zip(lines, widths, strict=True)]
    raw = {
        i: hits[0]
        for i, (key, n) in enumerate(zip(opens, widths, strict=True))
        if len(key) == n and opens.count(key) == 1 and len(hits := said.get(key, [])) == 1
    }
    out: dict[int, float] = {}
    low = float("inf")
    for i in sorted(raw, reverse=True):
        if raw[i] <= low:
            out[i], low = max(0.0, raw[i] - FLOOR_MARGIN_SEC), raw[i]
    return out


def binding(lines: Sequence[Line], found: Mapping[int, float]) -> tuple[int, float] | None:
    """(line, floor) when the decode started the FIRST floored line over `BIND_SEC` under its floor. Only
    the first: a floor mid-song can come from a transcript that missed a sing, and moved a line that the
    repairs had placed right (Slingshot's line 27, 16 s)."""
    if not found:
        return None
    k = min(found)
    start = next((ln.start for ln in lines if ln.index == k), None)
    return (k, found[k]) if start is not None and start < found[k] - BIND_SEC else None


def split_decoder(decoder: Decoder, cuts: Sequence[tuple[int, int]]) -> Decoder:
    """`decoder` run on each (targets, frames) part between `cuts` of (target position, frame), the paths
    joined; a part with no target is all blank."""

    def decode(log_probs: Any, targets: Sequence[int], blank: int = 0) -> tuple[list[int], list[float]]:
        at_t = [0, *(t for t, _ in cuts), len(targets)]
        at_f = [0, *(f for _, f in cuts), int(log_probs.shape[0])]
        labels: list[int] = []
        scores: list[float] = []
        for i in range(len(at_t) - 1):
            part, frames = list(targets[at_t[i] : at_t[i + 1]]), log_probs[at_f[i] : at_f[i + 1]]
            if not part:
                labels += [blank] * (at_f[i + 1] - at_f[i])
                scores += [float(v) for v in frames[:, blank].tolist()]
                continue
            got, score = decoder(frames, part, blank)
            labels += list(got)
            scores += list(score)
        return labels, scores

    return decode


class IntroFloor(StepCore):
    """The global decode under a blind text's intro floor (see the module docstring)."""

    async def _floored(
        self,
        req: TimeRequest,
        generate: Callable[..., Generated],
        texts: Sequence[str],
        matrix: Any,
        *,
        units: Any,
        **kw: Any,
    ) -> Generated:
        """`generate(texts, matrix, **kw)`, decoded again from the floor when it broke it (`binding`)."""
        out = await asyncio.to_thread(generate, texts, matrix, units=units, **kw)
        if req.text.has_own_timings or req.text.tier is Tier.ASR or not req.heard:
            return out
        found = floors(texts, req.heard)
        if (
            0 not in found
            and (sec := talk_floor(texts, req.heard)) is not None
            and sec <= min(found.values(), default=sec)
        ):
            found[0] = sec
        if (hit := binding(out.lines, found)) is None:
            return out
        k, sec = hit
        lines, stars = kw["separate_lines"], kw["stars"]
        blocks = line_blocks(char_targets(texts, matrix, separate_lines=lines, stars=stars, units=units))
        # THE CUT SITS AFTER THE LAST CHARACTER OF THE LINES BEFORE: a separator or star line k owes goes with
        # it, into the part the floor starts.
        cut = (max((hi for i, (_, hi) in blocks.items() if i < k), default=0), int(sec / matrix.frame_sec))
        split = {**kw, "decoder": split_decoder(kw["decoder"], [cut])}
        try:
            floored = await asyncio.to_thread(generate, texts, matrix, units=units, **split)
        except InfraFault:
            raise  # the machinery, not this text (XA-17)
        except Exception as exc:  # noqa: BLE001 - a floor the frames cannot hold is dropped, never the text
            why = f"the floor at [{k}] was dropped: {type(exc).__name__}: {exc}"
            await self._out.state(req.job.job_id, "align-global", 0, "intro-floor", why, None)
            return out
        why = f"the transcript floors line [{k}] at {sec:.1f}s, over {BIND_SEC:g}s after the decode put it"
        await self._out.state(req.job.job_id, "align-global", 0, "intro-floor", why, None)
        return floored

    def _unheard(
        self, req: TimeRequest, generated: Generated, repairs: list[str], provenance: dict[int, Any]
    ) -> Generated:
        """A blind text's document less the lines `unheard` names, said on the trail; else the identity. Only
        where the floor is armed (`req.heard`): never on a pinned text, whose lines a person chose."""
        if req.text.has_own_timings or req.text.tier is Tier.ASR or not req.heard:
            return generated
        texts = [line.text for line in generated.lines]
        gone = unheard(generated.lines, texts, req.heard)
        # shortcut: a document all of whose lines go is kept whole; refuse the text instead once one is seen.
        if not gone or len(gone) == len(generated.lines):
            return generated
        for index in gone:
            provenance.pop(index, None)
        named = " ".join(f"[{i}]" for i in sorted(gone))
        repairs.append(f"left untimed, the audio not the sheet there: {named}")
        lines = tuple(line for line in generated.lines if line.index not in gone)
        return Generated(lines=lines, language=generated.language)
