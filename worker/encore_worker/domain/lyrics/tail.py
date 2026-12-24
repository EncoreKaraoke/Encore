"""A line's start on a BORROWED TAIL moves to where its voice begins, on a claim-less decode (#6069).

With no claim to window a line, the decode can start a line on the last half-second of the previous phrase
(or, for a song's first line, on near-silence) and then smear its first word or two across the silent run
before the line is really sung. The STEM is the witness: a run of near-silent frames starting inside the span
of the line's first `LEAD_WORDS` words, with at most `MAX_SUNG_BEFORE_SEC` of the line before it, means the
words before that run were placed on someone else's sound. They then start where the run ends, in order.

Not the rejected onset snap (docs/arch/04-alignment.md §13): only the words the decode already smeared across
measured silence move, forward to that silence's end, inside the same line. PURE: the step hands over the
stem's `activity.envelope`. Why XA-01 reads the way it does: docs/arch/04-alignment.md §10.1.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from encore_worker.domain.lyrics.generate import Generated, Line, Syllable, Word

#: The envelope level (a fraction of the stem's loud level) under which a frame is SILENT.
SILENT_LEVEL = 0.1

#: The shortest silent run that counts: shorter is a breath or a consonant, not a gap between phrases.
MIN_RUN_SEC = 0.75

#: The most of the line sung before the run starts. A longer stretch is the line's own held note, not a tail.
MAX_SUNG_BEFORE_SEC = 1.0

#: The words whose span the run must start inside: the first two, where the decode borrows a tail.
LEAD_WORDS = 2

#: The latest a run may start after the line's first word: further on, it is not this line's opening.
MAX_REACH_SEC = 8.0

#: The level at or above which the stem is LOUD singing. A run past the song's last loud frame is the
#: outro's own silence, so no start moves past it (#6069, Tom Orlando L71).
LOUD_LEVEL = 0.45


def keep_tails(generated: Generated, env: Sequence[float], hop: float) -> Generated:
    """`generated` with each line's borrowed-tail start moved to the end of the silent run that follows it.

    `env` is the STEM's envelope, one level per `hop` seconds. Only words that start before the run's end and
    sit among the line's first `LEAD_WORDS` move; every other onset, and every other line, is untouched.
    """
    if hop <= 0 or not env:
        return generated
    loud_end = _loud_end(env, hop)
    lines = tuple(_kept(line, env, hop, loud_end) for line in generated.lines)
    return generated if lines == generated.lines else replace(generated, lines=lines)


def moved_tails(before: Generated, after: Generated) -> list[float]:
    """Seconds each moved line start went forward, ascending: what the trail reports."""
    return sorted(
        b.start - a.start for a, b in zip(before.lines, after.lines, strict=True) if b.start > a.start
    )


def _kept(line: Line, env: Sequence[float], hop: float, loud_end: float) -> Line:
    words = line.words
    if not words:
        return line
    lead = words[: min(LEAD_WORDS, len(words))]
    run = _silent_run(env, hop, lead[0].start, min(lead[-1].end, lead[0].start + MAX_REACH_SEC))
    if run is None:
        return line
    run_start, run_end = run
    if run_start - line.start > MAX_SUNG_BEFORE_SEC or run_end >= words[-1].end or run_end > loud_end:
        return line
    moved = [w for w in lead if w.start < run_end]
    rest = words[len(moved) :]
    cap = rest[0].start if rest else words[-1].end
    end = min(cap, max(moved[-1].end, run_end + sum(w.end - w.start for w in moved)))
    if end <= run_end:
        return line
    placed = spread(moved, run_end, end)
    return replace(line, words=(*placed, *rest), start=min(w.start for w in (*placed, *rest)))


def _silent_run(env: Sequence[float], hop: float, a: float, b: float) -> tuple[float, float] | None:
    """The first run of silent frames at least `MIN_RUN_SEC` long starting in [a, b): its (start, end).

    A run already under way at `a` (a line opened on near-silence) counts from `a`.
    """
    i, last, need = max(0, int(a / hop)), min(len(env), int(b / hop)), int(round(MIN_RUN_SEC / hop))
    while i < last:
        if env[i] >= SILENT_LEVEL:
            i += 1
            continue
        j = i
        while j < len(env) and env[j] < SILENT_LEVEL:
            j += 1
        if j - i >= need:
            return i * hop, j * hop
        i = j
    return None


def _loud_end(env: Sequence[float], hop: float) -> float:
    for i in range(len(env) - 1, -1, -1):
        if env[i] >= LOUD_LEVEL:
            return (i + 1) * hop
    return 0.0


def spread(words: Sequence[Word], start: float, end: float) -> tuple[Word, ...]:
    """`words` in order, each an equal share of [start, end], syllables mapped into their word's new span."""
    share = (end - start) / len(words)
    return tuple(_placed(w, start + k * share, start + (k + 1) * share) for k, w in enumerate(words))


def _placed(word: Word, start: float, end: float) -> Word:
    span = word.end - word.start

    def at(t: float) -> float:
        return start if span <= 0 else start + (t - word.start) / span * (end - start)

    syllables = tuple(
        Syllable(text=s.text, start=min(max(at(s.start), start), end), end=min(max(at(s.end), start), end))
        for s in word.syllables
    )
    return replace(word, start=start, end=end, syllables=syllables)
