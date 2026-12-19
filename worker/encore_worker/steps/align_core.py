"""The align step's shared core: its adapters, its reporter, and the helpers every engine reads.

`StepCore` holds the step's state and the language, placement and write helpers; the text sources, the
engines and the repair steps are mixins over it, and the step's own class composes them
(docs/arch/05-worker.md §1.1).
"""

from __future__ import annotations

import asyncio
import json
import os
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Protocol

if TYPE_CHECKING:
    from encore_worker.domain.audio.activity import ShiftFit

from encore_worker.adapters import ports
from encore_worker.adapters.ports import InfraFault
from encore_worker.artifacts.ports import ArtifactStore
from encore_worker.artifacts.scratch import job_dir
from encore_worker.domain.document import Segment
from encore_worker.domain.lyrics import claimmap, language, measure, parts, place, romanize, units
from encore_worker.domain.lyrics.policy import Knob
from encore_worker.domain.lyrics.report import TimingReport
from encore_worker.host import log
from encore_worker.host.config import Config
from encore_worker.protocol.vocabulary import Stage
from encore_worker.steps.align_lines import _add_extras, _mapped, _nonlatin_script, _timed_spans
from encore_worker.steps.align_text import _written
from encore_worker.steps.api import attempt_ref
from encore_worker.steps.records import JobRef, TimedDoc, TimeRequest


@dataclass
class Adapters:
    """Every heavy seam this worker resolved at startup. Any may be absent on a given box."""

    fetcher: ports.AudioFetcher | None = None
    probe: ports.AudioProbe | None = None
    captions: ports.CaptionSource | None = None
    #: Lyrics providers IN PRIORITY ORDER: a multiplexer covers most songs, a direct provider covers the
    #: ones it does not, and a network that blocks one may reach the other. Every hit is a candidate — see
    #: `fetch_provider_lyrics`, which also says why a failure does not stop the chain.
    providers: tuple[ports.LyricsProvider, ...] = ()
    transcriber: ports.Transcriber | None = None
    #: Builds the transcriber for a job's `asrModel` when that is not the checkpoint `transcriber` was built
    #: with. Cheap: the adapter caches loaded weights per checkpoint. None on a box that builds only the one.
    transcriber_for: Callable[[str], ports.Transcriber | None] | None = None
    aligner: ports.Aligner | None = None
    diarizer: ports.Diarizer | None = None
    #: LATIN-SCRIPT language detection (lingua-py), built once at the composition root. None without the
    #: `text` extra, and the SCRIPT half needs no adapter at all (docs/arch/04-alignment.md §9).
    detector: language.Detector | None = None
    #: A (language, dominant non-Latin script) -> its DISPLAY-ONLY romaniser, or None where this box has no
    #: backend for it. None here romanises nothing, which is every document published before romanisation
    #: existed (XA-19).
    romanizer: Callable[[str, str], romanize.Romanizer | None] | None = None
    #: A language -> its DISPLAY-ONLY English translator (proposal 49); None translates nothing.
    translator: Callable[[str], ports.Translator | None] | None = None
    amll: Callable[[str, str], list[str]] | None = None


class Reporter(Protocol):
    """What a step uses to talk to the core, narrowed so a step cannot send arbitrary frames. A Protocol, so
    `transport.Client` satisfies it structurally without inverting the layer order."""

    async def progress(self, job_id: str, stage: Stage, pct: int) -> None: ...

    async def state(
        self, job_id: str, state: str, attempt: int, verdict: str, why: str, knob: str | None
    ) -> None: ...

    async def confirm_ownership(self, job_id: str, *, timeout_sec: float = 10.0) -> bool: ...

    def explain_ownership(self, job_id: str) -> str: ...


def progress_sink(reporter: Reporter, job_id: str, stage: Stage) -> ports.ProgressSink:
    """A port's synchronous 0..100, forwarded to the core from the loop that built it (WK-07).

    Called from the port's thread, so each report is handed back to that loop. Only a RISE is sent: a tool
    that prints the same figure many times a second would otherwise flood the room's `media:status`.
    """
    loop = asyncio.get_running_loop()
    sent = -1

    def sink(pct: int) -> None:
        nonlocal sent
        if pct <= sent:
            return
        sent = pct
        asyncio.run_coroutine_threadsafe(reporter.progress(job_id, stage, pct), loop)

    return sink


class StepCore:
    """The step's state and the helpers its sources, engines and repair steps share."""

    def __init__(
        self, *, config: Config, adapters: Adapters, reporter: Reporter, store: ArtifactStore | None = None
    ) -> None:
        self._cfg = config
        self._a = adapters
        self._out = reporter
        # Told of each document `publish` places. None is a shared volume, where placing it is publishing it.
        self._store = store

    # ── the language (docs/arch/04-alignment.md §9) ──────────────────────────────────────────────

    def _detect(
        self, segments: Sequence[Segment], *, job: JobRef, heard: str | None = None
    ) -> language.Detected:
        """What language this acquired text is in — the value that goes on `TextRef.language`.

        In the ACQUIRING step rather than in the workflow or at alignment time, and checkpointed, so a resumed
        job aligns in the language it started in. `heard` is whisper's measurement and is passed only by
        `transcribe`, a sheet having no acoustic signal of its own (docs/arch/04-alignment.md §9).
        """
        texts = [str(segment.get("text") or "") for segment in segments]
        return language.detect(
            texts, declared=job.param_str("language"), heard=heard, detector=self._a.detector
        )

    async def _unit_rules(self, language_code: str) -> units.Rules:
        """How THIS text becomes words, syllables and vocabulary lookups, under the three unit arms.

        One object per attempt, read by the decode, the repair, the lift and the margin alike, so no two of
        them can group one text differently (docs/arch/04-alignment.md §9.1, §14). OFF THE EVENT LOOP for
        `_add_extras`'s reason: under `mms-roman` this builds uroman or cutlet, which costs seconds on first
        use (LOG.md, "W8 stages 1-2").
        """
        return await asyncio.to_thread(units.rules_for, language_code, self._cfg.align_experiments)

    async def _bundle_language(self, req: TimeRequest, *, on_mix: bool) -> str:
        """The language whose BUNDLE must produce these frames, noted when it is not the text's own.

        THE ONE READER OF THE ROUTING POLICY here, so no call site can forget `on_mix` — which must be a fact
        about the RESOLVED target, not about the knob. Everything else taking a language keeps the TEXT's.
        Async only because it NOTES (docs/arch/04-alignment.md §9).
        """
        route_latin = "lang-route-mix" in self._cfg.align_experiments
        bundle = language.model_language(req.language, on_mix=on_mix, route_latin=route_latin)
        note = language.routing_note(req.language, bundle, on_mix=on_mix)
        if note is not None:
            await self._out.state(req.job.job_id, "align-language", 0, "bundle", note, None)
        return bundle

    # ── placement and the written document ───────────────────────────────────────────────────────

    def _placed(self, req: TimeRequest) -> tuple[Segment, ...]:
        """The text's segments, re-placed onto THIS recording's clock before the aligner ever sees them.

        TWO REFERENCES, in order: the audio's own VOCAL ACTIVITY, independent of any alignment and so usable
        on a FIRST attempt, and the PREVIOUS ALIGNMENT's line starts on a reshift, which catches a per-line
        drift one global offset cannot (LOG.md, "The fix, and what it measured").
        """
        fit = None
        if req.text.has_own_timings:
            spans = _timed_spans(req.text.segments)
            if len(spans) >= place.MIN_PAIRS:
                fit = self._activity_fit(req, spans)
        return self._placed_by(req, fit)

    def _placed_by(
        self, req: TimeRequest, fit: ShiftFit | None, *, clock: claimmap.ClaimMap | None = None
    ) -> tuple[Segment, ...]:
        """`_placed` with the vocal-activity fit already measured (the LINE_SYNC gate measures it anyway).

        The fit MOVES the sheet only when trustworthy over at least `place.MIN_PAIRS` timed lines. A `clock`
        REPLACES it: where a caller has VOTED on the claims' clock the vote is the whole decision, so a map
        the vote did not apply leaves the sheet where the text put it (docs/arch/04-alignment.md §7).
        """
        segments = list(req.text.segments)
        pairs = len(_timed_spans(segments))
        if clock is not None:
            segments = list(_mapped(segments, clock))
        elif fit is not None and fit.usable and req.text.has_own_timings and pairs >= place.MIN_PAIRS:
            shift = place.Shift(
                offset_sec=fit.seconds,
                scale=1.0,
                pairs=pairs,
                applied=True,
                why=f"vocal-activity fit r={fit.correlation:.2f}",
            )
            segments = list(place.apply_shift(segments, shift))
        if not req.reshift or not req.reference_starts:
            return tuple(segments)
        paired = place.paired_by_line(segments, req.reference_starts)
        shift = place.estimate_shift_from_starts([own for own, _r in paired], [ref for _o, ref in paired])
        return place.apply_shift(segments, shift)

    def _activity_fit(
        self, req: TimeRequest, spans: Sequence[tuple[float, float]], *, gate: bool = False
    ) -> ShiftFit | None:
        """The claimed `spans` fitted onto the audio's own vocal activity, or None when unmeasurable.

        PREFERS THE VOCALS STEM, where the measured residual is an order of magnitude smaller; `on_mix` is
        honoured. NEVER RAISES for PLACEMENT, where None reads as "leave the sheet where it was" — except as a
        GATE, the only reader of the audio under `syncMode=lines`, which lets an `InfraFault` through (XA-17).
        """
        try:
            from encore_worker.adapters.ml import load_audio_mono_16k  # noqa: PLC0415
            from encore_worker.domain.audio import activity  # noqa: PLC0415

            # ffmpeg-backed, so a MIX target fits too, where `read_wav_mono` reads only WAV/FLAC. As a GATE,
            # the stem whatever the attempt aligned on: the sheet gate is calibrated there.
            signal = load_audio_mono_16k(req.audio.align_target(on_mix=req.on_mix and not gate))
            return activity.fit_sheet_to_audio(signal, 16000, list(spans))
        except InfraFault:
            if gate:
                raise  # the machinery, not this text: fails the job (XA-17)
            return None
        except Exception as exc:  # noqa: BLE001 - see the docstring: a failed fit is an unanswered question
            log.dropped(f"no activity fit for {req.job.job_id}", exc)
            return None

    def _placed_spans(self, req: TimeRequest, placed: Sequence[Segment]) -> tuple[Segment, ...]:
        """What the aligner may search within; `DROP_WINDOWS` widens this to the whole segment.

        An UNTIMED text gets provisional spans first, whisperx cropping the audio per segment.
        """
        spans = tuple(req.text.windows) if (req.text.windows and not req.drop_windows) else tuple(placed)
        if place.needs_spans(spans):
            return place.spread_over(spans, req.audio.duration_sec)
        return spans

    async def _write(
        self,
        req: TimeRequest,
        doc: dict[str, object],
        timing: str,
        confidence: str,
        report: object | None = None,
        vouched: bool = True,
    ) -> TimedDoc:
        """Write the document under a ref the core can merge on, and build the record.

        THE KNOBS ARE IN THE REF, so a retry never overwrites the attempt it retried, and every attempt is
        staged in JOB SCRATCH for `publish` to place after its ownership check (XA-13). A document that lost
        lines carries the whole text, so a re-pick re-times them. `vouched=False` is a wrong-text gate's doubt
        about the WORDS (XA-14; docs/arch/04-alignment.md §11). Every non-Latin line gets its display-only
        reading HERE, whatever engine timed it, so a word document is read like a line one (#1555).
        """
        await _add_extras(
            doc, self._a.romanizer, self._a.translator, req.language, _nonlatin_script(req.text)
        )
        measured = (
            report
            if isinstance(report, TimingReport)
            else measure.measure(doc, duration_sec=req.audio.duration_sec)
        )
        knobs = "".join(f"-{knob.value}" for knob in Knob if knob in req.knobs)
        ref = attempt_ref(req.job, f"{req.text.label.replace(':', '-')}{knobs}-{timing}.json")
        absolute = os.path.join(req.job.media_dir, ref)
        os.makedirs(os.path.dirname(absolute), exist_ok=True)
        with open(absolute, "w", encoding="utf-8") as handle:
            json.dump(parts.labelled(_written(doc, req.text.segments)), handle, ensure_ascii=False)
        return TimedDoc(
            ref=ref,
            timing=timing,
            confidence=confidence,
            report=measured,
            tier=req.text.tier,
            vouched=vouched,
            language=req.language,
            label=req.text.label,
            line_starts=tuple(place.aligned_line_starts(doc)),
        )

    async def note(
        self, job: JobRef, state: str, attempt: int, verdict: str, why: str, knob: str | None
    ) -> None:
        """Emit `job:state`. Fire-and-forget: a lost note must never fail a job."""
        try:
            await self._out.state(job.job_id, state, attempt, verdict, why, knob)
        except Exception as exc:  # noqa: BLE001 - diagnostics must not be able to fail work
            log.dropped(f"lost the {state} note for {job.job_id}", exc)

    # ── internals ────────────────────────────────────────────────────────────────────────────────

    def _work(self, job: JobRef, *parts: str) -> str:
        """Per-job scratch, under the media volume so a remote worker's temp lives with its outputs, keyed by
        the job id core keeps STABLE across requeues (docs/arch/05-worker.md §4)."""
        path = os.path.join(job_dir(job.media_dir, job.job_id), *parts)
        os.makedirs(path, exist_ok=True)
        return path
