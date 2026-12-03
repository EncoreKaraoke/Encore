"""The LINE_SYNC lane's reads: documents, the claim clock, the envelope gates and the lexical lift.

Everything the gated line rung needs that is not itself a decision (docs/arch/04-alignment.md §5, §7).
"""

from __future__ import annotations

import asyncio
import math
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass
from functools import partial
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from encore_worker.domain.audio.activity import ShiftFit
    from encore_worker.domain.lyrics import reconcile as rc
    from encore_worker.domain.lyrics.generate import Generated, Line
    from encore_worker.domain.lyrics.reconcile import AsClaimed

from encore_worker.adapters.ports import InfraFault, Translator
from encore_worker.domain.document import Segment
from encore_worker.domain.lyrics import (
    claimmap,
    language,
    lexical,
    measure,
    readings,
    romanize,
    units,
)
from encore_worker.steps.align_geometry import _REPAIRED_MIN_SEC
from encore_worker.steps.align_notes import _Source
from encore_worker.steps.records import (
    TextRef,
)


def _word_doc(aligned: Sequence[Segment], language: str) -> dict[str, object]:
    """The aligner's output in the core's document shape."""
    return {"language": language, "lines": [dict(line) for line in aligned]}


def _grade_every_line_low(doc: dict[str, object]) -> None:
    """Stamp `confidence: "low"` on every line of `doc`, in place — what "every line graded low" means on
    the wire, the global engine's `line_confidence` doing it per line (XA-14)."""
    lines = doc.get("lines")
    if isinstance(lines, list):
        for line in lines:
            if isinstance(line, dict):
                line["confidence"] = "low"


def _nonlatin_script(text: TextRef) -> str:
    """This text's own dominant non-Latin script, or `""` — the lane's question asked of the TEXT.

    `TextRef.language` cannot answer it: a script `language.SCRIPT_LANGUAGES` can name no language for
    reaches here as `en` (docs/arch/04-alignment.md §5.4, §11.2).
    """
    return language.nonlatin_script([str(segment.get("text") or "") for segment in text.segments])


def _envelope_passes(fit: ShiftFit) -> bool:
    """The envelope gate's three tiers: r >= 0.40 within ±0.5 s, r >= 0.25 within ±0.1 s, or r >= 0.60 at any
    lag, where the shape agrees and the lag is an offset. The reasoning is at the global engine's gate."""
    return (
        (fit.usable and abs(fit.seconds) <= 0.5)
        or (fit.correlation >= 0.25 and abs(fit.seconds) <= 0.1)
        or (fit.correlation >= 0.60)
    )


def _sheet_passes(fit: ShiftFit) -> bool:
    """The envelope gate for a SHEET's own claimed spans: tiers 1 and 3 of `_envelope_passes`, NOT tier 2 —
    zero lag is evidence only for timings MEASURED ON this audio (docs/arch/04-alignment.md §5.2)."""
    return (fit.usable and abs(fit.seconds) <= 0.5) or fit.correlation >= 0.60


def _timed_spans(segments: Sequence[Segment]) -> list[tuple[float, float]]:
    """The (start, end) of every segment with a positive-length claimed span — what an envelope fits."""
    return [(start, end) for start, end in measure.line_spans(list(segments)) if end > start]


#: Seconds within which a line of the text's own blind decode counts as agreeing with its MAPPED claim. TWO
#: BANDS IN ONE — the gate's and `_line_sync_clock`'s — so `line_gate.py --near` moves both. In SECONDS, which
#: no model makes mean something else, so it is not a per-model row (LOG.md, "The LINE_SYNC rung").
_LINE_SYNC_NEAR_SEC = 1.0


#: Share of a sheet's claimed lines that must DECODE before the decode may speak for it — one bar for both
#: readers of that decode, so a mixed-script track's Latin fragment cannot decide for forty Korean lines.
#: What this gate cannot see, and why the lag term that would was rejected: LOG.md, "The LINE_SYNC rung".
_LINE_SYNC_MIN_DECODED_SHARE = 0.5


@dataclass(frozen=True, slots=True)
class _LineEvidence:
    """What the stem's emission matrix says about a line-sync text (`AlignStepsImpl._line_sync_evidence`)."""

    #: The text's lexical lift, or None — and why (`unlifted`).
    lift: lexical.Lift | None
    unlifted: str
    #: The calibration row the matrix's model has, or None. NONE MEANS DIFFERENT THINGS to the rung's two
    #: thresholds: the nats-per-letter ones stand down while the SECONDS-based share is still gated, at
    #: `lexical.LINE_SYNC_SHARE_UNCALIBRATED` (XA-06).
    bands: lexical.Bands | None
    #: The matrix the lift was read on, for the DECODE check the caller runs only once the lexical verdict has
    #: passed: a text about to be refused must not pay for a decode. None when there was no matrix to read,
    #: and then `unlifted` says why nothing decoded either.
    emissions: Any
    #: The unit rules the lift was measured under, carried so the rung's DECODE check reads the same
    #: tokenisation and spelling rather than building a second set (docs/arch/04-alignment.md §9.1).
    units: units.Rules | None = None


@dataclass(frozen=True, slots=True)
class _LexicalVerdict:
    """What the global engine reads off its lexical gate once the text got through
    (`AlignStepsImpl._lexical_gate`; docs/arch/04-alignment.md §5.1)."""

    on_stem: bool
    #: Why nothing vouches for a pin's words, or None: a wrong-text gate would have refused them.
    unvouched: str | None
    doubted: bool
    words_doubted: bool
    words_measured: bool
    lexical_note: str
    envelope_gates: bool


@dataclass(frozen=True, slots=True)
class _LineGrades:
    """The global engine's per-line grade, read on the BLIND verdict (XA-02, XA-03; docs/arch/04-alignment.md
    §6). Only the blind decode is independent of the claims, so a line whose timing a stage replaced is
    `high` only where the blind decode corroborated its claim AND the repair kept that position."""

    unvouched: str | None
    doubted: bool
    #: The coherence check's conviction where it may demote (`band-off-sheet`), else None.
    off_sheet: rc.OffSheet | None
    interpolated_lines: Collection[int]
    provenance: Mapping[int, _Source]
    reverted: Collection[int]
    claimed: Mapping[int, float]
    blind_verdict: rc.Reconciliation
    #: The document as the ladder left it, before the ends pass (which moves no start).
    published: Mapping[int, Line]
    corroborated: Collection[int]
    disputed: Collection[int]
    claims_disagree: bool
    ambiguous: Collection[int]
    #: R3's EXACT-repeat set.
    repeats: Collection[int]

    def line_confidence(self, index: int) -> str:
        if self.unvouched is not None:
            return "low"  # a pin a wrong-text gate would have refused: nothing vouches for any line
        if self.doubted:
            # The lexical doubt band of this bundle's own calibration row: the words may not be the sung
            # ones.
            return "low"
        if self.off_sheet is not None:
            # The whole document is coherently off the sheet it was given and the audio sides with the
            # sheet, so no line of it can be trusted to the word — whatever any per-line witness says.
            return "low"
        if index in self.interpolated_lines:
            # This line's words were held OUT of the lead decode and apportioned across the gap its host
            # left: derived from a measurement rather than being one, so the TV renders it line-level with
            # no word wipe. A DEMOTION only, so `high_gross` cannot rise.
            return "low"
        source = self.provenance.get(index, _Source.BLIND)
        if source == _Source.ADOPTED:
            # An adopted line ECHOES the claim; a reconcile would count it corroborated, but agreement
            # with evidence you copied is not agreement.
            return "low"
        if index in self.reverted:
            # A line some stage judged needed repair (a repeat, stem-invisible, disputed), whose repair
            # `_clamped` refused: the blind timing is back with that doubt unresolved.
            return "low"
        if source == _Source.ANCHORED:
            # R3 re-decoded it between unique anchors WITHOUT the claims, so landing on its claim is two
            # witnesses agreeing. Blind corroboration is absent here by construction, R3 taking exactly
            # the repeats the blind verdict did NOT corroborate.
            return (
                "high"
                if index in self.claimed
                and self.blind_verdict.agrees(self.published[index].start, self.claimed[index])
                else "low"
            )
        if source != _Source.BLIND:
            kept = index in self.corroborated and self.blind_verdict.agrees(
                self.published[index].start, self.claimed[index]
            )
            return "high" if kept else "low"
        if index in self.corroborated:
            return "high"
        if index in self.disputed:
            return "low"
        if self.claims_disagree:
            return "low"
        # ── HERE AND NOWHERE ELSE: the only grade that rests on OUR DECODE ALONE. The margin is the
        # decode's own opinion of itself, so charging a CORROBORATED line for it double-counts the
        # uncertainty a second witness just settled — measured, it cost word wipes and found nothing.
        # `conf-legacy` is the control.
        if index in self.ambiguous:
            return "low"
        # THE AT-CHANCE RULE, KEPT AS A CONJUNCT: on its own it separates nothing, but it is a DEMOTION
        # and dropping it can only PROMOTE lines, the one direction the reject-if forbids taking on faith.
        # Nearly unreachable, and kept for the lines R3's anchoring cannot cover.
        return "low" if index in self.repeats else "high"


async def _line_sync_decode(
    texts: Sequence[str], emissions: Any, language: str, unit_rules: units.Rules | None = None
) -> tuple[Generated | None, str]:
    """`texts`' BLIND decode on `emissions`, off the event loop, or None and why it could not be read.

    A machinery fault raises (XA-17); anything else is an unanswered question whose reason starts `it raised`,
    which the bench scores as an ERROR row. The rung's SECOND witness, answering two questions off one decode
    and on the tokenisation its lift was measured with (docs/arch/04-alignment.md §9.1).
    """
    from encore_worker.adapters.ml import forced_align_decoder  # noqa: PLC0415
    from encore_worker.domain.lyrics.generate import generate  # noqa: PLC0415

    try:
        return (
            await asyncio.to_thread(
                partial(generate, decoder=forced_align_decoder, language=language, units=unit_rules),
                texts,
                emissions,
            ),
            "",
        )
    except InfraFault:
        raise  # the machinery, not this text: fails the job (XA-17)
    except Exception as exc:  # noqa: BLE001 - an unanswered question, not a verdict on the text
        return None, f"it raised {type(exc).__name__}: {exc}"


def _agreement_of(decoded: Generated, placed: Sequence[Segment]) -> tuple[AsClaimed | None, str]:
    """`reconcile.as_claimed` of `placed`'s starts against `decoded`, or None and why it could not be read.

    `placed` is the sheet AS IT WILL PUBLISH, so the gate reads the timings the room would see.
    """
    from encore_worker.domain.lyrics import reconcile as rc  # noqa: PLC0415

    claims = _claimed_starts(placed)
    got = rc.as_claimed(decoded.lines, claims, tolerance_sec=_LINE_SYNC_NEAR_SEC)
    if got is None:
        return None, f"fewer than {rc.MIN_PAIRS} lines both decoded and claimed"
    # THE SHARE IS ONLY OF THE LINES THAT DECODED, so the denominator has to be most of the sheet before it
    # may speak for it. Below the share the sheet gate decides instead, reading the WHOLE sheet's spans
    # against the envelope. Inert on every case the bench has measured.
    if got.pairs < (bar := _enough_decoded(len(claims))):
        # WHICH OF `_enough_decoded`'s TWO BOUNDS BIT, because they refuse different sheets and a bare
        # "under 50%" on a decode that read every line of its sheet reads as a broken counter.
        rule = (
            f"{_LINE_SYNC_MIN_DECODED_SHARE:.0%} of it"
            if bar > claimmap.MIN_PAIRS
            else "the floor a placement may be read on"
        )
        return None, (
            f"only {got.pairs} of {len(claims)} claimed lines decoded, under the {bar} this check needs "
            f"to speak for the sheet ({rule})"
        )
    return got, ""


def _enough_decoded(claims: int) -> int:
    """How many of a sheet's `claims` lines must DECODE before the decode may speak for the sheet: at least
    `claimmap.MIN_PAIRS` lines, and at least `_LINE_SYNC_MIN_DECODED_SHARE` of it — ONE bar for both readers
    of that decode, and `claimmap`'s floor rather than `reconcile`'s because this reader ACTS
    (docs/arch/04-alignment.md §5.3)."""
    return max(claimmap.MIN_PAIRS, math.ceil(_LINE_SYNC_MIN_DECODED_SHARE * claims))


def _claimed_starts(segments: Sequence[Segment]) -> dict[int, float]:
    """Every segment's claimed start, keyed by its POSITION in the text — which is the key `generate` gives a
    line (`Line.index`) and `reconcile` pairs on, so the decode, the vote and the gate all pair the same way
    and one dropped decorative line cannot shear the comparison after it."""
    return {
        index: float(start)
        for index, segment in enumerate(segments)
        if isinstance(start := segment.get("start"), (int, float)) and not isinstance(start, bool)
    }


def _line_sync_clock(
    fit: ShiftFit | None, claimed: Mapping[int, float], decoded: Generated | None
) -> claimmap.ClaimMap | None:
    """THE LINE_SYNC RUNG'S CLAIM CLOCK: which clock this sheet is on, by the same vote the global engine
    takes — or None when there is no decode to vote with.

    Its own call because the rung PUBLISHES the claims, so THE TOLERANCE IS THIS RUNG'S and NOT PIECEWISE.
    None rather than `IDENTITY` with no vote to take, and the bar is LITERALLY the gate's own
    `_enough_decoded` call (docs/arch/04-alignment.md §7).
    """
    if decoded is None:
        return None
    pairs = sum(1 for line in decoded.lines if line.index in claimed)
    if pairs < _enough_decoded(len(claimed)):
        return None
    return claimmap.consensus(
        {line.index: line.start for line in decoded.lines},
        claimed,
        envelope_lag=(
            fit.seconds if fit is not None and fit.correlation >= claimmap.MIN_ENVELOPE_CORRELATION else None
        ),
        tolerance_sec=_LINE_SYNC_NEAR_SEC,
    )


async def _global_claim_clock(
    env: Any,
    lines: Sequence[Line],
    claimed: Mapping[int, float],
    claim_windows: Mapping[int, tuple[float, float]],
    *,
    piecewise: bool,
) -> tuple[claimmap.ClaimMap, ShiftFit | None]:
    """THE GLOBAL ENGINE'S CLAIM CLOCK, voted on its blind decode `lines` (docs/arch/04-alignment.md §7), and
    the claims' lag as the AUDIO measures it, kept past the vote: `adopt_where_unheard` reads it to decide
    whether a raw claim time is a measurement at all. None on a sheet too short to map."""
    from encore_worker.domain.audio import activity  # noqa: PLC0415

    claim_clock = claimmap.IDENTITY
    claim_lag: ShiftFit | None = None
    if claimed:
        # The claims' own lag, measured on the AUDIO: the one candidate independent of our decode. Its
        # correlation floor is weaker than `activity.MIN_CORRELATION` on purpose, buying only a place in
        # the vote; ANY claimed sheet still goes through `consensus`, so the trail gets a reason.
        claim_lag = lag = (
            await asyncio.to_thread(
                activity.fit_shift,
                env,
                activity.expected_envelope(list(claim_windows.values()), len(env)),
            )
            if len(claimed) >= claimmap.MIN_PAIRS
            else None
        )
        claim_clock = claimmap.consensus(
            {line.index: line.start for line in lines},
            claimed,
            envelope_lag=(
                lag.seconds
                if lag is not None and lag.correlation >= claimmap.MIN_ENVELOPE_CORRELATION
                else None
            ),
            piecewise=piecewise,
        )
    return claim_clock, claim_lag


def _mapped(segments: Sequence[Segment], clock: claimmap.ClaimMap) -> tuple[Segment, ...]:
    """`segments` with every claimed timestamp on our clock (`ClaimMap.at`), so a claim that PUBLISHES and a
    repair window built from the same map move identically.

    Copies, never in place, and each end held at or after its start (docs/arch/04-alignment.md §7).
    """
    if not clock.applied:
        return tuple(segments)
    moved: list[Segment] = []
    for segment in segments:
        copy = dict(segment)
        start = segment.get("start")
        at: float | None = None
        if isinstance(start, (int, float)) and not isinstance(start, bool):
            at = clock.at(float(start))
            copy["start"] = at
        end = segment.get("end")
        if isinstance(end, (int, float)) and not isinstance(end, bool):
            mapped_end = clock.at(float(end))
            copy["end"] = mapped_end if at is None else max(mapped_end, at)
        moved.append(copy)
    return tuple(moved)


#: The most claimed starts `_in_claim_order` will hold before it leaves the sheet alone, as a share of its
#: timed lines and never fewer than one. Many of them is a sheet whose order nobody can reconstruct
#: (LOG.md, "A STRAY STAMP ONLY").
_MAX_HELD_SHARE = 0.05


def _in_claim_order(segments: Sequence[Segment]) -> tuple[tuple[Segment, ...], int, int]:
    """`segments` with a stray backwards claimed start held at the one before it: the segments, how many were
    held, and how many were left alone because holding them would have made things worse.

    HELD, NOT SORTED — a claim is evidence about ITS line. ONE STRAY STAMP ONLY, AND ONLY WHERE THE SHEET
    RECOVERS; otherwise `measure.out_of_order` reaches `decide` as before. IDEMPOTENT either way, and
    docs/arch/04-alignment.md §5.3 has why the end is held PAST the predecessor's.
    """
    starts: dict[int, float] = {}
    for position, segment in enumerate(segments):
        start = segment.get("start")
        if isinstance(start, (int, float)) and not isinstance(start, bool):
            starts[position] = float(start)

    order = list(starts)
    #: The claimed start of the line after each claimed line, by position: the ceiling a held line's stretch
    #: may not cross. A stray's successor is always a KEPT line, so this is the next line's own stamp.
    next_claimed = {position: starts[later] for position, later in zip(order, order[1:], strict=False)}
    inversions: list[int] = []
    strays: set[int] = set()
    previous: float | None = None
    for rank, position in enumerate(order):
        if previous is None or starts[position] >= previous:
            previous = starts[position]
            continue
        inversions.append(position)
        # The next claimed start decides WHICH stamp is the outlier: if the sheet comes back above the last
        # kept start, this one line is; if it stays below, the EARLIER stamp was, and nothing here can tell
        # where the lines after it belong. A trailing inversion has nothing left to drag.
        recovers = starts[order[rank + 1]] if rank + 1 < len(order) else previous
        if recovers >= previous:
            strays.add(position)
    if len(strays) != len(inversions) or len(inversions) > max(1, int(_MAX_HELD_SHARE * len(order))):
        return tuple(segments), 0, len(inversions)

    out: list[Segment] = []
    held = 0
    previous = None
    previous_end: float | None = None
    for position, segment in enumerate(segments):
        if position not in starts:
            out.append(segment)
            continue
        end = segment.get("end")
        numeric_end = float(end) if isinstance(end, (int, float)) and not isinstance(end, bool) else None
        if position in strays and previous is not None:
            copy = dict(segment)
            copy["start"] = previous
            floor = previous if previous_end is None else max(previous, previous_end)
            if numeric_end is not None and numeric_end <= floor:
                #: A STRETCH, not the floor itself: equalling it publishes a span byte-identical to the
                #: predecessor's, which core's `activeLineIndex` never returns.
                room = next_claimed.get(position)
                stretched = floor + _REPAIRED_MIN_SEC
                numeric_end = stretched if room is None else min(stretched, max(floor, room))
                copy["end"] = numeric_end
            out.append(copy)
            held += 1
        else:
            previous = starts[position]
            out.append(segment)
        previous_end = numeric_end if numeric_end is not None else previous
    return tuple(out), held, 0


async def _measured_lift(
    texts: Sequence[str],
    emissions: Any,
    rules: units.Rules | None = None,
    bundle_language: str = language.ENGLISH,
) -> tuple[lexical.Lift | None, lexical.Bands | None, str]:
    """`lexical.lift` of `texts` on `emissions`, off the event loop, THE ROW it must be judged against, and
    why it could not be measured.

    `bundle_language` is the language whose BUNDLE produced `emissions`, a row being one pair's (XA-21).
    Shared by both lexical gates so they read the same number the same way. THE ROW TRAVELS WITH THE LIFT, a
    second lookup being able to answer differently (XA-06, XA-17; docs/arch/04-alignment.md §5.1, §5.4).
    """
    from encore_worker.adapters.ml import forced_align_decoder  # noqa: PLC0415

    bands = lexical.calibration(emissions, bundle_language)
    if bands is None:
        return None, None, lexical.uncalibrated(str(getattr(emissions, "model", "") or ""), bundle_language)
    try:
        got = await asyncio.to_thread(
            partial(lexical.lift, decoder=forced_align_decoder, units=rules), texts, emissions
        )
    except InfraFault:
        raise  # the machinery, not this text: fails the job (XA-17)
    except Exception as exc:  # noqa: BLE001 - an unanswered question, not a verdict on the text
        return None, bands, f"it raised {type(exc).__name__}: {exc}"
    if got is None:
        return None, bands, f"under {lexical.MIN_LETTERS} alignable letters, or no word order to contrast"
    return got, bands, ""


#: Seconds a sheet line may claim to be sung when its END is only the next line's START. Uncapped, an LRC's
#: spans tile the whole song and the expected envelope degenerates to one block any text can match.
_SHEET_SPAN_CAP_SEC = 5.0


def _sheet_spans(segments: Sequence[Segment]) -> list[tuple[float, float]]:
    """A sheet's claimed singing, in time order, for the LINE_SYNC gate's envelope fit.

    An end that coincides with the next line's start is capped at `_SHEET_SPAN_CAP_SEC`, being an onset of
    the NEXT line rather than a measurement of this one; a span with an end of its own keeps it.
    """
    every = sorted(measure.line_spans(list(segments)))
    out: list[tuple[float, float]] = []
    for position, (start, end) in enumerate(every):
        if end <= start:
            continue
        following = every[position + 1][0] if position + 1 < len(every) else None
        if following is not None and abs(end - following) <= 1e-3:
            end = min(end, start + _SHEET_SPAN_CAP_SEC)
        out.append((start, end))
    return out


def _line_doc(segments: Sequence[Segment], language: str) -> dict[str, object]:
    """A line-synced document: each segment becomes a line with no per-word spans.

    One implementation for both the `LINE_SYNC` knob and any other line fallback, the ORDER of the starts
    included, so no caller can publish a stray backwards claim by forgetting to normalise. Idempotent, and a
    sheet `_in_claim_order` REFUSES to normalise keeps its inversions on purpose. Its readings are added at
    `AlignStepsImpl._write`, as every document's are (docs/arch/04-alignment.md §11.2).
    """
    ordered, _held, _unheld = _in_claim_order(segments)
    lines = [
        {"text": str(s.get("text") or ""), "start": s.get("start"), "end": s.get("end")} for s in ordered
    ]
    return {"language": language, "lines": lines}


def _with_readings(
    doc: dict[str, object], romanizer: romanize.Romanizer | None, language_code: str = ""
) -> dict[str, object]:
    """`doc` with a display-only `romanization` on each line that has a non-Latin letter and none yet, word
    documents included (#1555), and on a word line each word's slice of it (`readings`, proposal 49) where
    `language_code`'s backend maps its pieces to characters. In place, and returned. It never touches a word,
    a time or the alignment target (XA-19, XA-20; docs/arch/04-alignment.md §11.2, §11.4)."""
    lines = doc.get("lines")
    if romanizer is None or not isinstance(lines, list):
        return doc
    for line in lines:
        if isinstance(line, dict) and "romanization" not in line:
            text = str(line.get("text") or "")
            said = romanize.romanization_of(text, romanizer)
            if said is None:
                continue
            line["romanization"] = said
            words = line.get("words")
            if not isinstance(words, list) or not words:
                continue
            pieces = romanize.reading_units(text, language_code)
            said_words = [str(w.get("word") or "") if isinstance(w, dict) else "" for w in words]
            spans = readings.slices(text, said_words, said, pieces) if pieces is not None else None
            if spans is not None:
                line["readings"] = spans
    return doc


async def _add_extras(
    doc: dict[str, object],
    romanizers: Callable[[str, str], romanize.Romanizer | None] | None,
    translators: Callable[[str], Translator | None] | None,
    language_code: str,
    script: str,
) -> None:
    """The display-only extras every published document carries: each non-Latin line's reading (#1555) and
    its English (proposal 49). Both factories are asked per document, each caching what it builds; a box
    without one leaves its field absent, and the document is the one it always was (XA-19). `script` routes
    the scripts no language can be named for (docs/arch/04-alignment.md §11.2). OFF THE EVENT LOOP: a first
    build costs seconds (LOG.md, "W8 stage 0"), a translation fetches its model once and decodes for seconds,
    and either would stall every other job on this worker."""
    if romanizers is not None:
        romanizer = await asyncio.to_thread(romanizers, language_code, script)
        # Off the loop too: cutlet reads a line in 7-41 ms, and a song is dozens of lines.
        await asyncio.to_thread(_with_readings, doc, romanizer, language_code)
    if translators is not None:
        factory = translators

        def translate() -> None:
            _with_translations(doc, factory(language_code))

        await asyncio.to_thread(translate)


def _with_translations(doc: dict[str, object], translator: Translator | None) -> dict[str, object]:
    """`doc` with a display-only English `translation` on each line that has a non-Latin letter and none yet
    (proposal 49). In place, and returned. Like `_with_readings` it never touches a word, a time or the text
    (XA-19, XA-20), and a translator that fails costs the document its translations and nothing else."""
    lines = doc.get("lines")
    if translator is None or not isinstance(lines, list):
        return doc
    wanted = [
        (line, text)
        for line in lines
        if isinstance(line, dict) and "translation" not in line
        for text in [str(line.get("text") or "").strip()]
        if text and romanize.needs_romanization(text)
    ]
    if not wanted:
        return doc
    try:
        said = translator([text for _line, text in wanted])
    except Exception as exc:
        print(f"[worker] translation skipped ({type(exc).__name__}: {exc})", flush=True)
        return doc  # a display extra may not fail a publish
    for (line, _text), english in zip(wanted, said, strict=False):
        if english:
            line["translation"] = english
    return doc
