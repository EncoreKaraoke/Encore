"""The intro floor: a blind decode may not start singing before the transcript first hears the sheet (#6257).

A sheet with no line times decodes over the whole recording, so a spoken intro takes the first lines. The
stem's transcript (`TimeRequest.heard`) floors the FIRST line whose opening words open no other line and are
said once; a decode that put that line far earlier is decoded again, split at that line and that frame.
Where the floor does not bind, the first decode is returned untouched. docs/arch/04-alignment.md §3.3.
"""

from __future__ import annotations

import asyncio
import re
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
#: A CJK character is a word on its own; elsewhere a run of letters, with one inner apostrophe.
_TOKEN = re.compile(r"[\u3400-\u9fff]|[^\W\d_]+(?:'[^\W\d_]+)?", re.UNICODE)


def tokens(text: str) -> list[str]:
    return [t.lower() for t in _TOKEN.findall(text)]


def floors(sheet: Sequence[str], heard: Sequence[Mapping[str, Any]]) -> dict[int, float]:
    """{line: the earliest it may start}: the start of the one segment that says the line's opening words,
    less the margin. A floor above a LATER line's is dropped, the transcript having missed a first sing."""
    words = [(t, float(s.get("start") or 0.0)) for s in heard for t in tokens(str(s.get("text") or ""))]
    said: dict[tuple[str, ...], list[float]] = {}
    for j in range(len(words) - OPENING_WORDS + 1):
        said.setdefault(tuple(w for w, _ in words[j : j + OPENING_WORDS]), []).append(words[j][1])
    opens = [tuple(tokens(line)[:OPENING_WORDS]) for line in sheet]
    raw = {
        i: hits[0]
        for i, key in enumerate(opens)
        if len(key) == OPENING_WORDS and opens.count(key) == 1 and len(hits := said.get(key, [])) == 1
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
        if (hit := binding(out.lines, floors(texts, req.heard))) is None:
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
