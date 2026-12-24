"""A line's start past a short QUIET LEAD snaps to the stem's first sung frame, claim-less only (#6101).

With no claim to window it, the decode often opens a line 0.5-0.9 s early, in the quiet just before its
first sung frame. #6069 moves a head holding a silent run of 0.75 s or more; this is its short-range sibling.
When a line's first `QUIET_SEC` are quiet on the stem, and the voice then comes in and stays, the line's
start and its first word's start move to that onset. No other word moves, unless the onset is past word
2's start: then words 1 and 2 share the span up to word 2's end.

The quiet-start test is what keeps it safe: a wider version that also snapped starts sitting on the line
before's sung tail made 427 lines worse (#6101). PURE: the step hands over the stem's `activity.envelope`.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from encore_worker.domain.lyrics.generate import Generated, Line
from encore_worker.domain.lyrics.tail import spread

#: Seconds at a line's start read for quiet, and the mean level under which they are QUIET.
QUIET_SEC = 0.3
QUIET_LEVEL = 0.15

#: The level the voice must reach, and how long it must stay there, to count as the onset.
ONSET_LEVEL = 0.3
ONSET_HOLD_SEC = 0.2

#: How far after the start the onset may sit.
MIN_SNAP_SEC = 0.1
MAX_SNAP_SEC = 1.5


def snap_starts(
    generated: Generated, env: Sequence[float], hop: float, keep: Sequence[bool] = ()
) -> Generated:
    """`generated` with each quiet-led line's start snapped to its onset. A line `keep` marks stays put."""
    if hop <= 0 or not env:
        return generated
    lines = tuple(
        line if (k < len(keep) and keep[k]) else _snapped(line, after, env, hop)
        for k, (line, after) in enumerate(zip(generated.lines, (*generated.lines[1:], None), strict=True))
    )
    return generated if lines == generated.lines else replace(generated, lines=lines)


def _snapped(line: Line, after: Line | None, env: Sequence[float], hop: float) -> Line:
    if not line.words:
        return line
    first = line.words[0]
    head = env[int(line.start / hop) : int((line.start + QUIET_SEC) / hop)]
    if not head or sum(head) / len(head) >= QUIET_LEVEL:
        return line
    onset = _onset(env, hop, line.start + MIN_SNAP_SEC, line.start + MAX_SNAP_SEC)
    # Before the second word ends (a one-word line: before that word ends), and before the next line.
    second = line.words[1] if len(line.words) > 1 else None
    limit = second.end if second is not None else first.end
    if onset is None or onset >= limit or (after is not None and onset >= after.start):
        return line
    if second is not None and onset >= second.start:
        # Past word 2's start: words 1 and 2 share [onset, word 2's end], so word 1 never crosses word 2.
        return replace(line, start=onset, words=(*spread(line.words[:2], onset, second.end), *line.words[2:]))
    end = max(first.end, onset)
    syllables = tuple(
        replace(s, start=min(max(s.start, onset), end), end=min(max(s.end, onset), end))
        for s in first.syllables
    )
    word = replace(first, start=onset, end=end, syllables=syllables)
    return replace(line, start=onset, words=(word, *line.words[1:]))


def _onset(env: Sequence[float], hop: float, a: float, b: float) -> float | None:
    """The first frame in [a, b] from which the level stays at `ONSET_LEVEL` for `ONSET_HOLD_SEC`."""
    need = int(round(ONSET_HOLD_SEC / hop))
    for k in range(max(0, int(a / hop)), min(len(env) - need, int(b / hop)) + 1):
        if all(level >= ONSET_LEVEL for level in env[k : k + need]):
            return k * hop
    return None
