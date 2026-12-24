"""ALL-VOCALISE lines timed from the stem's sung phrases, on a claim-less decode (#6096).

A line made only of interjections ("aw ah aw", "oh", "Ooh-ooh-ooh") has no word the acoustic model can
recognise, so with no claim to window it its timings are close to arbitrary, and a block of near-identical
vocalise lines slides by whole lines. The STEM still shows where each was sung: inside the window its
published neighbours leave, the sung phrases are counted, and when there are at least as many as lines, the
lines take them in order. Fewer phrases than lines, and the block keeps the decode's timing.

PURE: the step hands over the stem's `activity.envelope`. docs/arch/04-alignment.md §10.1.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import replace

from encore_worker.domain.lyrics.generate import Generated, Line
from encore_worker.domain.lyrics.tail import spread

#: Interjections, each with its repeated letters collapsed ("ooooh" is "oh", "mmm" is "m"). "yeah" is a word
#: the model knows, so a line of it stays the decode's.
INTERJECTIONS = frozenset(
    {"a", "ah", "aw", "o", "oh", "uh", "m", "hm", "mh", "um", "la", "na", "da", "wo", "woa", "whoa", "woah"}
)

#: The envelope level at or above which a frame is SUNG.
SUNG_LEVEL = 0.15

#: Gaps shorter than this inside a phrase are closed: a breath, not a new phrase.
MAX_GAP_SEC = 0.6

#: Runs shorter than this after closing are dropped: a consonant or bleed, not a phrase.
MIN_PHRASE_SEC = 0.8


def time_vocalise(
    generated: Generated, env: Sequence[float], hop: float, *, anchored: bool = True
) -> Generated:
    """`generated` with each block of consecutive all-vocalise lines placed on the stem's sung phrases.

    `anchored` (#6100): a block with more phrases than lines and a published line after it takes the LAST
    phrases, one per line. The surplus at the front is the line before's sung tail; the line after is the
    anchor the decode got right. Off (`vocalise-front`), it takes them from the front as #6096 first did.
    """
    if hop <= 0 or not env:
        return generated
    lines = list(generated.lines)
    song_end = len(env) * hop
    i = 0
    while i < len(lines):
        if not is_vocalise(lines[i]):
            i += 1
            continue
        j = i
        while j < len(lines) and is_vocalise(lines[j]):
            j += 1
        lo = lines[i - 1].end if i > 0 else 0.0
        hi = lines[j].start if j < len(lines) else song_end
        found = phrases(env, hop, lo, hi)
        if anchored and j < len(lines) and len(found) > j - i:
            found = found[len(found) - (j - i) :]
        lines[i:j] = _placed(lines[i:j], found)
        i = j
    out = tuple(lines)
    return generated if out == generated.lines else replace(generated, lines=out)


def moved_vocalise(before: Generated, after: Generated) -> list[float]:
    """Seconds each re-placed line's start moved (absolute), ascending: what the trail reports."""
    return sorted(
        abs(b.start - a.start) for a, b in zip(before.lines, after.lines, strict=True) if b.start != a.start
    )


def is_vocalise(line: Line) -> bool:
    bare = (re.sub(r"[^\w\s-]", "", w.word.lower()) for w in line.words)
    tokens = [t for text in bare for t in re.split(r"[-\s]+", text) if t]
    return bool(tokens) and all(re.sub(r"(.)\1+", r"\1", t) in INTERJECTIONS for t in tokens)


def phrases(env: Sequence[float], hop: float, lo: float, hi: float) -> list[tuple[float, float]]:
    """The sung phrases in [lo, hi): runs at `SUNG_LEVEL`, short gaps closed, then short runs dropped."""
    runs: list[tuple[float, float]] = []
    start = None
    for k in range(max(0, int(lo / hop)), min(len(env), int(hi / hop))):
        if env[k] >= SUNG_LEVEL and start is None:
            start = k * hop
        elif env[k] < SUNG_LEVEL and start is not None:
            runs.append((start, k * hop))
            start = None
    if start is not None:
        runs.append((start, min(hi, len(env) * hop)))
    closed: list[tuple[float, float]] = []
    for a, b in runs:
        if closed and a - closed[-1][1] < MAX_GAP_SEC:
            closed[-1] = (closed[-1][0], b)
        else:
            closed.append((a, b))
    return [(a, b) for a, b in closed if b - a >= MIN_PHRASE_SEC]


def _placed(block: Sequence[Line], found: Sequence[tuple[float, float]]) -> list[Line]:
    """The block's lines on `found` in order, phrases split by word count; the block as is if too few."""
    if len(found) < len(block) or any(not line.words for line in block):
        return list(block)
    total = sum(len(line.words) for line in block)
    out, used, seen = [], 0, 0
    for n, line in enumerate(block):
        seen += len(line.words)
        # Each line at least one phrase, and enough left for every line after it.
        upto = max(used + 1, min(round(len(found) * seen / total), len(found) - (len(block) - n - 1)))
        start, end = found[used][0], found[upto - 1][1]
        words = spread(line.words, start, end)
        out.append(replace(line, start=start, end=end, words=words))
        used = upto
    return out
