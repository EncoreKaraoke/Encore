"""Placing a text that brought its own timings onto THIS recording's clock.

An LRC written for another master is *confidently wrong*: real, internally consistent timings offset from the
recording in hand. TWO THINGS LIVE HERE: `estimate_shift` fits an offset and a gentle scale onto a REFERENCE
series measured on this audio, BEFORE aligning, and `residual_against` measures afterwards how far the placed
series sits from where the alignment put the words — which is what makes `Knob.RESHIFT` worth spending.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from statistics import median

from encore_worker.domain.document import Segment
from encore_worker.domain.lyrics.measure import line_spans, timed_words

#: Below this, a shift is noise rather than a misplacement, and applying it would jitter a text that was
#: already correct. Also the floor for reporting one.
MIN_SHIFT_SEC = 0.35

#: Fewer paired lines than this and the fit is being drawn through too few points to trust. The
#: estimator ABSTAINS rather than guessing: a wrong shift is worse than none, because it moves a text
#: that was right.
MIN_PAIRS = 3

#: A scale further from 1.0 than this is refused. Two masters of one song differ by a few percent in
#: tempo at most; a larger factor means the pairing is wrong, not that the recording is faster.
MAX_SCALE_DRIFT = 0.15


@dataclass(frozen=True, slots=True)
class Shift:
    """An affine placement: `t' = offset + scale * t`. `applied` is False for the identity, which an
    abstention and a measured no-op both produce — neither justifies a retry on its own."""

    offset_sec: float = 0.0
    scale: float = 1.0
    pairs: int = 0
    applied: bool = False
    why: str = "identity"


def estimate_shift(segments: Sequence[Segment], reference: Sequence[Segment]) -> Shift:
    """Fit the text's own line starts onto a reference series of SEGMENTS measured on this audio."""
    return estimate_shift_from_starts(
        [start for start, _end in line_spans(segments)],
        [start for start, _end in line_spans(reference)],
    )


def estimate_shift_from_starts(text_starts: Sequence[float], ref_starts: Sequence[float]) -> Shift:
    """The core of placement, over two series of line START times.

    Takes starts rather than segments, so a caller holding only the previous ALIGNMENT's line starts can use
    it. Pairs by ORDER and not by content, the reference's wording differing from the sheet's even on one
    performance; the offset is the MEDIAN of per-pair differences, an LRC commonly having one wildly wrong
    line that a mean would follow.
    """
    pairs = min(len(text_starts), len(ref_starts))
    if pairs < MIN_PAIRS:
        return Shift(pairs=pairs, why=f"only {pairs} comparable line(s); need {MIN_PAIRS}")

    text_starts = list(text_starts[:pairs])
    ref_starts = list(ref_starts[:pairs])

    scale = _scale_of(text_starts, ref_starts)
    if abs(scale - 1.0) > MAX_SCALE_DRIFT:
        # A scale this far out means the pairing is wrong. Fall back to offset alone, which is still
        # usually right, rather than abandoning the placement entirely.
        scale = 1.0
    offset = median(ref - scale * own for own, ref in zip(text_starts, ref_starts, strict=True))

    # Noise when no line would move by MIN_SHIFT_SEC: the move is affine, so its ends bound it (#4619).
    moves = (offset + (scale - 1.0) * own for own in (text_starts[0], text_starts[-1]))
    if max(abs(move) for move in moves) < MIN_SHIFT_SEC:
        return Shift(pairs=pairs, why=f"offset {offset:+.2f}s, scale {scale:.3f} is within noise")
    return Shift(
        offset_sec=offset,
        scale=scale,
        pairs=pairs,
        applied=True,
        why=f"offset {offset:+.2f}s, scale {scale:.3f} over {pairs} reference line(s)",
    )


def _scale_of(text_starts: Sequence[float], ref_starts: Sequence[float]) -> float:
    """Tempo ratio between the two series: the MEDIAN of every pair of lines' slope (Theil-Sen), so one
    stray line, often an LRC's last credit stamp, cannot set it as it did the span's ratio (#4619). Neither
    a least-squares fit, which one wild point drags. No usable pair yields 1.0."""
    slopes = [
        (ref_starts[j] - ref_starts[i]) / (text_starts[j] - text_starts[i])
        for i in range(len(text_starts))
        for j in range(i + 1, len(text_starts))
        if text_starts[j] > text_starts[i]
    ]
    return median(slopes) if slopes else 1.0


def apply_shift(segments: Sequence[Segment], shift: Shift) -> tuple[Segment, ...]:
    """Re-place every segment's `start`/`end`. Returns copies, a `TextRef` being checkpointed: mutating in
    place would compound the offset on every recovery. Clamped at zero."""
    if not shift.applied:
        return tuple(segments)
    moved: list[Segment] = []
    for segment in segments:
        copy = dict(segment)
        for key in ("start", "end"):
            value = segment.get(key)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                copy[key] = max(0.0, shift.offset_sec + shift.scale * float(value))
        moved.append(copy)
    return tuple(moved)


def residual_against(doc: Mapping[str, object], segments: Sequence[Segment]) -> float | None:
    """How far the text's own line starts sit from where the alignment actually put the words.

    `None` when the question is unanswerable, which is why `misplaced` is then False: treating "cannot tell"
    as "misplaced" would spend a retry on every ASR text. The MEDIAN again, and SIGNED, so the sign says
    whether the sheet runs early or late.
    """
    if not timed_words(doc):
        return None
    # Paired by LINE INDEX, either side's untimed line skipped on both: dropping it from one list only
    # compared every later line with its neighbour (#4620). The aligned document has one line per segment.
    diffs = [
        aligned - own
        for own, aligned in zip(_own_line_starts(segments), _aligned_line_starts(doc), strict=False)
        if own is not None and aligned is not None
    ]
    return median(diffs) if len(diffs) >= MIN_PAIRS else None


def _own_line_starts(segments: Sequence[Segment]) -> list[float | None]:
    """Each segment's own start, or None where it has none, keeping its index."""
    return [spans[0][0] if (spans := line_spans([segment])) else None for segment in segments]


def _aligned_line_starts(doc: Mapping[str, object]) -> list[float | None]:
    """The start of each line in the aligned document, from its FIRST TIMED WORD: some aligners copy the
    input's start through unchanged, which would make the residual read zero for the very misplacement
    this detects. None for a line with no timed word, keeping its index."""
    lines = doc.get("lines")
    if not isinstance(lines, Sequence) or isinstance(lines, (str, bytes)):
        return []
    starts: list[float | None] = []
    for line in lines:
        words = timed_words({"lines": [line]}) if isinstance(line, Mapping) else []
        starts.append(min(start for _w, start, _e in words) if words else None)
    return starts


def spread_over(segments: Sequence[Segment], duration_sec: float) -> tuple[Segment, ...]:
    """Give untimed segments provisional spans covering `duration_sec`, apportioned by character count.

    whisperx CROPS THE AUDIO PER SEGMENT, so an untimed segment raises inside the aligner — and a plain lyrics
    sheet has no timings by definition, so without this every plain candidate fell through to ASR. The spans
    are a PRIOR and not a claim, by character share rather than evenly because a six-word line occupies more
    of the song. Returns the input unchanged when the duration is unknown.
    """
    if duration_sec <= 0 or not segments:
        return tuple(segments)

    lengths = [max(1, len(str(segment.get("text") or "").strip())) for segment in segments]
    total = sum(lengths)
    out: list[Segment] = []
    at = 0.0
    for index, (segment, length) in enumerate(zip(segments, lengths, strict=True)):
        share = duration_sec * (length / total)
        # The last span takes the remainder, so rounding cannot leave the tail of the song uncovered.
        end = duration_sec if index == len(segments) - 1 else at + share
        out.append({**dict(segment), "start": at, "end": end})
        at = end
    return tuple(out)


def needs_spans(segments: Sequence[Segment]) -> bool:
    """Does ANY segment lack a usable start? Then the whole series needs provisional spans — all-or-nothing,
    since mixing measured spans with invented ones means two different things in one document."""
    return len(line_spans(segments)) != len(segments)
