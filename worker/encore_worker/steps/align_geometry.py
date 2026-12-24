"""The repair ladder's geometry: its reads of the claim windows, and clamping a repaired line against its
neighbours.

Pure over decoded lines and matrices — no adapters, no config — so the ladder's order can be tested
without a decode. Design: docs/arch/04-alignment.md §4.
"""

from __future__ import annotations

import math
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from statistics import median
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from encore_worker.domain.audio.activity import ShiftFit
    from encore_worker.domain.lyrics.claimmap import ClaimMap
    from encore_worker.domain.lyrics.generate import Generated, Line
    from encore_worker.domain.lyrics.reconcile import Reconciliation

from encore_worker.steps.align_claims import (
    _ADOPT_EDGE_SEC,
    _ADOPT_SCORE_GAP,
    _REOPEN_MAX_SEC,
    _REPAIR_PAD_SEC,
)
from encore_worker.steps.align_notes import _Source
from encore_worker.steps.align_unsung import _SPOKEN_FLOOR, _SPOKEN_RATIO, _speech_mass

#: Seconds a repaired line is widened to WHEN IT IS RE-FITTED, and not a floor on the PUBLISHED width: a
#: later `_pulled_end` can pull this line's end back, and the pull wins. What DOES bound the published width
#: is `_pulled_end`'s own rule, one decoder frame per letter (docs/arch/04-alignment.md §4).
_REPAIRED_MIN_SEC = 0.2


def _with_lines(generated: Generated, repaired: Mapping[int, Line]) -> Generated:
    """`generated` with repaired lines swapped in by index, and any it lacks INSERTED in index order —
    which is the never-sung rule's spared lines coming back."""
    from encore_worker.domain.lyrics.generate import Generated  # noqa: PLC0415

    present = {line.index for line in generated.lines}
    added = [line for index, line in repaired.items() if index not in present]
    lines = [repaired.get(line.index, line) for line in generated.lines]
    return Generated(
        lines=tuple(sorted([*lines, *added], key=lambda line: line.index)) if added else tuple(lines),
        language=generated.language,
    )


def _clamped(
    generated: Generated, repaired: set[int], *, blind: Generated, frame_sec: float, ordered: bool
) -> tuple[Generated, frozenset[int], dict[int, float]]:
    """Repaired lines clipped to their neighbours; with `ordered`, fitted IN ORDER or refused to `blind`.

    Returns `(clamped, reverted, pulled)` — the refusals (the arm only) and `{index: seconds of overrun
    removed}` for each preceding line whose END the default pulled back, both being decisions no metric on
    the report can show. DEFAULT is `_clamped_v2`, which never refuses; `ordered` IS THE `m2-order-clamp` ARM
    (XA-07). LOG.md, "The order-clamp arm's own table", has what the arm bought and the gates it failed.
    """
    from encore_worker.domain.lyrics.generate import Generated  # noqa: PLC0415

    if not ordered:
        clamped, pulled = _clamped_v2(generated, repaired, frame_sec=frame_sec)
        return clamped, frozenset(), pulled
    lines = list(generated.lines)
    # A repaired index is a blind line, except a never-sung line spared back in, which has no
    # blind original: a refused run simply goes without it, which is what the never-sung rule did to it.
    original = {line.index: line for line in blind.lines}
    out: list[Line] = []
    reverted: set[int] = set()
    position = 0
    while position < len(lines):
        if lines[position].index not in repaired:
            out.append(lines[position])
            position += 1
            continue
        stop = position
        while stop < len(lines) and lines[stop].index in repaired:
            stop += 1
        run = lines[position:stop]
        ceiling = lines[stop].start if stop < len(lines) else math.inf
        fitted = _fitted_run(run, out[-1] if out else None, ceiling, frame_sec)
        if fitted is None:
            fitted = [original[line.index] for line in run if line.index in original]
            reverted.update(line.index for line in run)
        out.extend(fitted)
        position = stop
    # The arm moves no trusted end at all (it refuses the run instead), so it reports no pulls.
    return Generated(lines=tuple(out), language=generated.language), frozenset(reverted), {}


def _clamped_v2(
    generated: Generated, repaired: set[int], *, frame_sec: float
) -> tuple[Generated, dict[int, float]]:
    """The shipped default: the v2 clamp with a BOUNDED left floor (`_clamped` without `ordered`).

    `(clamped, {index: seconds of overrun removed})`, the second half naming every PRECEDING line whose end
    this pulled back — a published timing changed on a line the ladder did not repair. It never refuses, so a
    repair landing past its successor still publishes backwards word starts (XA-07;
    docs/arch/04-alignment.md §4; LOG.md, "The fix: resolve the overlap at the neighbour's END").
    """
    from encore_worker.domain.lyrics.generate import Generated, remapped  # noqa: PLC0415

    lines = list(generated.lines)
    out: list[Line] = []
    pulls: dict[int, float] = {}
    for position, line in enumerate(lines):
        if line.index in repaired:
            previous = out[position - 1] if position else None
            previous_end = previous.end if previous is not None else 0.0
            if previous is not None and previous_end > line.start:
                pulled = _pulled_end(previous, line.start, frame_sec=frame_sec)
                if pulled is not None:
                    out[position - 1] = pulled
                    pulls[previous.index] = previous_end - pulled.end
                    previous_end = pulled.end
            low = max(line.start, previous_end)
            high = line.end
            if position + 1 < len(lines) and lines[position + 1].index not in repaired:
                high = min(high, lines[position + 1].start)
            high = max(high, low + _REPAIRED_MIN_SEC)
            if abs(low - line.start) > 1e-9 or abs(high - line.end) > 1e-9:
                line = remapped(line, low, high)
        out.append(line)
    return Generated(lines=tuple(out), language=generated.language), pulls


def _pulled_end(line: Line, boundary: float, *, frame_sec: float) -> Line | None:
    """`line` ending at `boundary` instead of past it, or None where that would not be a decoded timing.

    The one end `_clamped_v2` moves, and the START never moves with it, so a PULLED LINE'S PROVENANCE AND
    GRADE DO NOT MOVE either — the trail owes the pull itself instead (`_pulls_why`). TWO REFUSALS, NEITHER A
    NEW THRESHOLD: one decoder frame per letter, and `trimmed`'s own None. `frame_sec` goes through to
    `trimmed` because the letter rule measures the WHOLE line (docs/arch/04-alignment.md §4; LOG.md, "The
    anchor walk").
    """
    from encore_worker.domain.lyrics.generate import trimmed  # noqa: PLC0415

    if boundary - line.start < max(1, sum(ch.isalpha() for ch in line.text)) * frame_sec:
        return None
    return trimmed(line, boundary, frame_sec=frame_sec)


def _fitted_run(
    run: Sequence[Line], previous: Line | None, ceiling: float, frame_sec: float
) -> list[Line] | None:
    """`run` clipped into the gap after `previous` and before `ceiling`, or None when it cannot keep order.

    The acceptance test is `measure`'s own: word STARTS never decrease, from `previous`'s last word through
    the run to `ceiling`. A line clipped below one frame per LETTER is refused as well — ordered, but no
    longer a timing anyone decoded: CTC gives every target at least a frame, and the targets are letters
    (a digit is out of vocabulary and interpolated, so counting it would refuse a tight but real decode).
    """
    from encore_worker.domain.lyrics.generate import remapped  # noqa: PLC0415

    floor = previous.end if previous is not None else 0.0
    last_start = (
        max((word.start for word in previous.words), default=previous.start)
        if previous is not None
        else -math.inf
    )
    fitted: list[Line] = []
    for line in run:
        low = max(line.start, floor)
        high = min(max(line.end, low + _REPAIRED_MIN_SEC), ceiling)
        if high - low < max(1, sum(ch.isalpha() for ch in line.text)) * frame_sec:
            return None
        if abs(low - line.start) > 1e-9 or abs(high - line.end) > 1e-9:
            line = remapped(line, low, high)
        for word in line.words:
            if word.start < last_start:
                return None
            last_start = word.start
        fitted.append(line)
        floor = line.end
    return fitted if last_start <= ceiling else None


def _anchored_runs(
    lines: Sequence[Line], needs_fix: set[int], duration_sec: float
) -> list[tuple[tuple[Line, ...], tuple[float, float]]]:
    """Contiguous runs of to-be-repaired lines, each windowed between its nearest KEPT neighbours.

    The kept lines are the anchors: a run's window opens where the previous trusted line ends and closes
    where the next one starts (track edges at the ends), so a re-decode cannot wander outside the region
    its anchors vouch for. Runs are decoded jointly to keep order within the run monotonic.
    """
    ordered = list(lines)
    runs: list[tuple[tuple[Line, ...], tuple[float, float]]] = []
    position = 0
    while position < len(ordered):
        if ordered[position].index not in needs_fix:
            position += 1
            continue
        stop = position
        while stop < len(ordered) and ordered[stop].index in needs_fix:
            stop += 1
        window_start = ordered[position - 1].end if position > 0 else 0.0
        window_end = ordered[stop].start if stop < len(ordered) else duration_sec
        runs.append((tuple(ordered[position:stop]), (window_start, window_end)))
        position = stop
    return runs


@dataclass(slots=True)
class _Ladder:
    """The repair ladder's reads of one attempt's claim windows, and the record its stages keep.

    Built once the claim clock and the blind verdict are read; every stage after that asks it where a line
    may be re-decoded, whether a witness heard it, and what a re-decode may publish (docs/arch/04-alignment.md
    §4). The lists and sets are the step's own, appended to in place for its trail.
    """

    #: The MAPPED claims (after the claim clock) and their windows.
    claimed: Mapping[int, float]
    claim_windows: Mapping[int, tuple[float, float]]
    claim_ends_given: Collection[int]
    #: Where the CLAIM-FREE decode put each line, spares included.
    blind_spans: Mapping[int, tuple[float, float]]
    blind_decode: Generated
    blind_verdict: Reconciliation
    blind_median: float
    claim_clock: ClaimMap
    claim_lag: ShiftFit | None
    end_bias: float | None
    sheet_settled: bool
    emissions: Any
    units: Any
    experiments: Collection[str]
    provenance: dict[int, _Source]
    returned: set[int]
    oversized: list[int]
    repaired_all: set[int]
    adoption_medians: list[str]
    truncated: list[int]
    unmapped: list[int]
    #: The window each claim-anchored re-decode ACTUALLY ran in, by line index. The edge tests read it
    #: rather than rebuilding it from the claim span, the two differing once a window is widened.
    repair_windows: dict[int, tuple[float, float]] = field(default_factory=dict)
    #: `_speech_mass` over the blind decode's own lines, per emission matrix: what singing reads as there.
    sung_mass: dict[int, float | None] = field(default_factory=dict)
    #: Lines `lost` takes out of the document: their claim is unsung and their decode ran past it.
    untimed: set[int] = field(default_factory=set)
    #: Every MAPPED claim onset, in time order: the ceiling `claim_run`'s hold-open may not widen past
    #: (the next one after the cue's own start). In TIME order rather than by line index, because a sheet
    #: may stamp its lines out of order and the question here is which cue comes next in the audio.
    claim_onsets: list[float] = field(init=False)
    #: The slot this sheet gives a typical cue: the MEDIAN gap between consecutive onsets, standing in for
    #: the missing next onset at the LAST cue. A median rather than the previous gap, so one instrumental
    #: break cannot hand the final line a minute nor one rapid-fire couplet cut it to nothing.
    typical_slot: float = field(init=False)

    def __post_init__(self) -> None:
        self.claim_onsets = sorted(start for start, _end in self.claim_windows.values())
        claim_onsets = self.claim_onsets
        self.typical_slot = (
            median(later - earlier for earlier, later in zip(claim_onsets, claim_onsets[1:], strict=False))
            if len(claim_onsets) > 1
            else 0.0
        )

    def steer(self, gen: Generated) -> Reconciliation:
        from encore_worker.domain.lyrics import reconcile as rc  # noqa: PLC0415

        return rc.reconcile([line for line in gen.lines if line.index not in self.returned], self.claimed)

    def claim_run(self, line: Line) -> tuple[tuple[Line, ...], tuple[float, float]]:
        """The run a claim-anchored stage (R1 / R2 / R4, the never-sung spare) re-decodes: this line
        alone, inside its MAPPED claim span held open to the END of the blind decode's span, then padded.

        THE END ONLY, only where the claim span cannot HOLD the line, and only where the blind decode
        STARTS inside the padded claim span — a window being an anchor, and a wider one anchoring less.
        And NEVER PAST THE NEXT CLAIM'S ONSET, nor past the sheet's own `typical_slot` for the last cue.
        Both caps and their exhibits: LOG.md, "The repair window's two caps, priced".
        """
        start, end = self.claim_windows[line.index]
        blind = self.blind_spans.get(line.index)
        near_claim = blind is not None and start - _REPAIR_PAD_SEC <= blind[0] <= end + _REPAIR_PAD_SEC
        if blind is not None and near_claim and not self.holds(line.text, (start, end)):
            after = next((onset for onset in self.claim_onsets if onset > start), None)
            ceiling = (
                start + max(self.typical_slot, self.needs(line.text))
                if after is None
                else after - _REPAIR_PAD_SEC
            )
            end = max(end, min(blind[1], ceiling))
        window = (max(0.0, start - _REPAIR_PAD_SEC), end + _REPAIR_PAD_SEC)
        self.repair_windows[line.index] = window
        return ((line,), window)

    def needs(self, text: str) -> float:
        """The seconds `text` takes at `regenerate`'s floor: two emission frames per alignable character.

        A FLOOR and not an expected duration, which is why `claim_run` bounds its hold-open with the next
        cue instead. `generate.alignable_chars` is imported rather than restated, and read with the
        MATRIX's blank (XA-10), so the two floors cannot be read off different texts.
        """
        from encore_worker.domain.lyrics.generate import alignable_chars  # noqa: PLC0415

        return 2 * alignable_chars(text, self.emissions, self.units) * float(self.emissions.frame_sec)

    def holds(self, text: str, span: tuple[float, float]) -> bool:
        """Could `span` hold `text` at all? `needs`' floor asked of a span about to be PUBLISHED rather
        than decoded in: a span tighter than it is a truncated cue — the reader's defaulted end, an LRC's
        last line, a caption cue covering only the first phrase of a long line."""
        return bool(span[1] - span[0] >= self.needs(text))

    def edge_stuck(self, line: Line) -> bool:
        """Did this repaired line's decode collapse onto its window's LEFT EDGE — a forced path through
        emissions with nothing in them to find? The tolerance is `_ADOPT_EDGE_SEC`."""
        window = self.repair_windows.get(line.index)
        return window is not None and abs(line.start - window[0]) < _ADOPT_EDGE_SEC

    def heard(self, matrix: Any, line: Line, window: tuple[float, float]) -> bool:
        """Did THIS witness hear a spared line: its decode not stuck at its window's left edge (a forced
        path through emissions with nothing to find), and the matrix's acoustic model hearing speech over
        the claim window at `_SPOKEN_RATIO` of what it hears over the blind decode's lines."""
        if self.edge_stuck(line):
            return False
        if id(matrix) not in self.sung_mass:
            masses = [_speech_mass(matrix, ln.start, ln.end) for ln in self.blind_decode.lines]
            known = [m for m in masses if m is not None]
            self.sung_mass[id(matrix)] = median(known) if known else None
        reference, got = self.sung_mass[id(matrix)], _speech_mass(matrix, *window)
        if reference is None or reference < _SPOKEN_FLOOR:
            return False
        return got is not None and got >= _SPOKEN_RATIO * reference

    @staticmethod
    def opening_is_free(index: int, onset: float, pending: Mapping[int, Line], lines: Sequence[Line]) -> bool:
        """Is `onset` clear of the line published before this one, as THIS BATCH will publish it?

        `_clamped_v2` resolves a repaired start against its predecessor's end by RESCALING the whole line,
        so re-opening onto occupied time pays with every measured word onset in it (XA-07,
        docs/arch/04-alignment.md §4). The end is read off `pending`, the batch being built: `lines` (the
        document as it stands) still carry the end this batch is about to replace. An index not in
        the document is NOT free — nothing can be checked against a line that is not there.
        """
        position = next((i for i, line in enumerate(lines) if line.index == index), None)
        if position is None:
            return False
        if position == 0:
            return True
        previous = lines[position - 1]
        return pending.get(previous.index, previous).end <= onset

    def skipped_opening(
        self,
        index: int,
        line: Line,
        claim: tuple[float, float],
        pending: Mapping[int, Line],
        lines: Sequence[Line],
    ) -> bool:
        """Did this re-decode open past its claim while ENDING where this document's agreeing lines end?
        Then the two disagree about the line's OPENING alone, which is what a forced path does to a
        sustained leading vowel: it absorbs it into blank and keeps the rest.

        ONE-SIDED; it needs the envelope's ABSOLUTION, not the absence of its conviction; the move is
        capped at `_REOPEN_MAX_SEC`; and it may only re-open into free time. Each guard, the rejected
        witnesses and the per-song reach: LOG.md, "W8a: the late half of the band, and the end that
        witnesses it"; docs/arch/04-alignment.md §4 has the truth table."""
        from encore_worker.domain.lyrics import reconcile as rc  # noqa: PLC0415

        if self.end_bias is None or not self.sheet_settled or index not in self.claim_ends_given:
            return False
        move = line.start - claim[0]
        if move > _REOPEN_MAX_SEC:
            self.oversized.append(index)
            return False
        return (
            rc.AGREE_TOLERANCE_SEC < move <= line.end - line.start
            and abs((line.end - claim[1]) - self.end_bias) <= rc.AGREE_TOLERANCE_SEC
            and self.opening_is_free(index, claim[0], pending, lines)
        )

    def record(self, stage: _Source, repaired: Mapping[int, Line], adopted: Collection[int] = ()) -> None:
        self.repaired_all.update(repaired)
        for index in repaired:
            self.provenance[index] = _Source.ADOPTED if index in adopted else stage

    def adopt_where_unheard(
        self, stage: str, repaired: dict[int, Line], generated: Generated
    ) -> tuple[dict[int, Line], set[int], set[int]]:
        """What a claim-anchored re-decode may publish: its own span, the claim's wholesale, or its own
        span RE-OPENED at the claim (docs/arch/04-alignment.md §4). `generated` is the document as it stands.
        """
        from encore_worker.domain.lyrics import claimmap  # noqa: PLC0415
        from encore_worker.domain.lyrics import reconcile as rc  # noqa: PLC0415
        from encore_worker.domain.lyrics.generate import adopted_line, reopened_line  # noqa: PLC0415

        experiments = self.experiments
        claim_lag = self.claim_lag
        # A window decode that cannot HEAR the line sticks to the window's LEFT EDGE or scores far below
        # the song's median, and either way a human's claim beats it; `m5-adopt-floor` (default OFF)
        # refuses that unless the claim span can HOLD the line. NOT ON A SHEET THE AUDIO SAYS IS SECONDS
        # OFF AND THE CLOCK DECLINED TO MOVE, the displacement being read off the AUDIO and only where the
        # BLIND decode relates nothing (docs/arch/04-alignment.md §4, §7).
        off_clock = (
            not self.claim_clock.applied
            and claim_lag is not None
            and claim_lag.correlation >= claimmap.MIN_ENVELOPE_CORRELATION
            and abs(claim_lag.seconds) > rc.COARSE_TOLERANCE_SEC
            and self.blind_verdict.verdict == rc.UNRELATED
        )
        reference = (
            self.blind_median
            if "l1-blind-median" in experiments
            else median(line.score for line in generated.lines if line.index not in self.returned)
        )
        self.adoption_medians.append(f"{reference:.2f} ({stage})")
        out = dict(repaired)
        adopted: set[int] = set()
        reopened: set[int] = set()
        for index, fixed in repaired.items():
            window = self.claim_windows.get(index)
            if window is None:
                continue
            flat = fixed.score < reference - _ADOPT_SCORE_GAP
            unheard = self.edge_stuck(fixed) or flat
            # A decode that DID hear the line but opened past its claim over singing keeps every word it
            # measured and only its opening boundary moves — the cheaper half of the same surrender, and
            # the one an adoption cannot make (`generate.reopened_line`).
            # DEFAULT ON by owner decision: it buys coverage, and the four
            # Jamendo words it costs are a recorded waiver, not a loosened bound
            # (docs/arch/04-alignment.md §14; `gates/w8b-arms.yaml` §2). `band-late-kept` is the control.
            late = (
                not unheard
                and "band-late-kept" not in experiments
                and self.skipped_opening(index, fixed, window, out, generated.lines)
            )
            lost = not (unheard or late) and self.lost(fixed, window)
            if not (unheard or late or lost):
                continue
            if off_clock:
                # The re-decode's timing stays, whatever it heard: it is at least measured on THIS
                # audio, where the claim is a stamp from a clock we have evidence does not fit it.
                self.unmapped.append(index)
                continue
            if late:
                opened = reopened_line(fixed, window[0])
                if opened is not None:
                    out[index] = opened
                    reopened.add(index)
                continue
            if lost:
                # Untimed rather than the claim's span: adopting it (#6159's arm a) saved one line fewer. The
                # decode stays for the trial clamp (`keep_ordered`); `without_untimed` takes it out.
                self.untimed.add(index)
                continue
            if "m5-adopt-floor" in experiments and not self.holds(fixed.text, window):
                out.pop(index)
                self.truncated.append(index)
                continue
            claim_span = adopted_line(fixed.text, index, window[0], window[1])
            if claim_span is not None:
                out[index] = claim_span
                adopted.add(index)
        return out, adopted, reopened

    def lost(self, line: Line, window: tuple[float, float]) -> bool:
        """Did this re-decode leave its claim WHOLLY, more than `_REOPEN_MAX_SEC` on, because nothing is
        sung there? The model hears no speech over the claim, so the forced path ran on to the next line's
        onset (never-be-alone's '(Ooh!)' lines, #6159). Such a line is left untimed; `lost-kept` keeps its
        decode, as before (docs/arch/04-alignment.md §4)."""
        if "lost-kept" in self.experiments or line.start < window[1]:
            return False  # a decode inside its own claim found the line there: a merged cue, not a lost one
        return line.start - window[0] > _REOPEN_MAX_SEC and not self.heard(self.emissions, line, window)

    def keep_ordered(self, clamped: Generated) -> None:
        """Keep timed every `lost` line out of order in `clamped`, the document as `decide` would read it with
        them: untimed, it would hide the one start that degrades its attempt (wc-hi-tumhiho [32])."""
        self.untimed = {
            line.index
            for line in clamped.lines
            if line.index in self.untimed and not _breaks_order(line, clamped.lines)
        }

    def without_untimed(self, generated: Generated, repairs: list[str]) -> Generated:
        """`generated` less the lines `lost` left untimed, said on the trail; the identity otherwise."""
        from encore_worker.domain.lyrics.generate import Generated  # noqa: PLC0415

        if not self.untimed:
            return generated
        for index in self.untimed:
            self.provenance.pop(index, None)
        repairs.append(
            "left untimed, their claim unsung and their decode run past it: "
            + " ".join(f"[{i}]" for i in sorted(self.untimed))
        )
        lines = tuple(line for line in generated.lines if line.index not in self.untimed)
        return Generated(lines=lines, language=generated.language)

    def mix_kept(self, index: int) -> bool:
        """`l1-mix-kept`: is this a line R4 timed on the MIX, which R1 / R2 then leave alone? Their decode
        is the stem's, where R4 found nothing to hear. Default: they may re-decode it. The exhibit is in
        docs/benchmarks/forced-alignment/LOG.md, "The adoption guard's exhibit"."""
        return "l1-mix-kept" in self.experiments and self.provenance.get(index) == _Source.MIX


def _breaks_order(line: Line, lines: Sequence[Line]) -> bool:
    """Does `line` put word starts out of order among `lines`? Untiming it would then hide the
    incoherence that degrades its attempt to line sync (wc-hi-tumhiho [32], #6159)."""

    def backwards(kept: Sequence[Line]) -> int:
        starts = [word.start for each in sorted(kept, key=lambda each: each.index) for word in each.words]
        return sum(1 for prev, nxt in zip(starts, starts[1:], strict=False) if nxt < prev)

    return backwards(lines) > backwards([each for each in lines if each.index != line.index])
