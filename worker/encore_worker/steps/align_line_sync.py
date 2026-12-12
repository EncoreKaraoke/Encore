"""The LINE_SYNC rung: a text's own line timings, published when they describe this recording
(docs/arch/04-alignment.md §5.3, §7; docs/arch/05-worker.md §1.1). Its helpers are in `align_lines`.
"""

from __future__ import annotations

import asyncio
from functools import partial
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from encore_worker.domain.lyrics.generate import Generated

from encore_worker.adapters import cli
from encore_worker.adapters.ports import InfraFault
from encore_worker.domain.lyrics import lexical, measure
from encore_worker.domain.lyrics.policy import Tier
from encore_worker.domain.lyrics.report import Engine, TimingReport
from encore_worker.steps.align_core import StepCore
from encore_worker.steps.align_lines import (
    _agreement_of,
    _claimed_starts,
    _in_claim_order,
    _line_doc,
    _line_sync_clock,
    _line_sync_decode,
    _LineEvidence,
    _measured_lift,
    _sheet_passes,
    _sheet_spans,
)
from encore_worker.steps.align_notes import _bundle_why
from encore_worker.steps.records import TIMING_LINE, Refused, TimedDoc, TimeRequest


class LineSyncEngine(StepCore):
    """The rung `time_text` takes under `force_line_sync`."""

    async def _time_line_sync(self, req: TimeRequest) -> TimedDoc | Refused | None:
        """The LINE_SYNC rung: the text's own line timings, placed on this clock — IF they describe it.

        A SHEET on a stem passes two gates: the WORDS, then — after the claim-clock vote — the TIMINGS, so a
        sheet refused for its words pays for neither decode nor vote. Two exits publish on less: the ASR tier
        on its own spans with no gate at all, and a sheet whose decode cannot be read on the sheet-span
        envelope alone, unvouched where the words went unlifted (XA-14). `None` rather than `Refused` when no
        gate could be MEASURED (XA-05; docs/arch/04-alignment.md §5.3, §5.1, §7, §5.4).
        """
        claimed = _sheet_spans(req.text.segments)
        if not claimed:
            await self._out.state(
                req.job.job_id, "align-line-sync", 0, "declined", "no line carries a timing to sync", None
            )
            return None
        if req.text.tier is Tier.ASR:
            # A TRANSCRIPT is not a sheet: its spans were measured on THIS recording, so neither thing this
            # gate detects can be true of it — and read as a sheet it FAILS (README, the rung's four
            # candidate rules).
            doc = _line_doc(self._placed_by(req, None), req.language)
            report = measure.measure(doc, duration_sec=req.audio.duration_sec, engine=Engine.LINE_SYNC)
            timed = await self._write(req, doc, TIMING_LINE, "low", report=report)
            why = f"a transcript of this recording, on its own spans (no sheet gate); {report.summary()}"
            await self._out.state(req.job.job_id, "align-line-sync", 0, "line-sync", why, None)
            return timed
        if req.audio.vocals_path is None:
            await self._out.state(
                req.job.job_id,
                "align-line-sync",
                0,
                "declined",
                "no vocals stem: the sheet-span gate cannot tell a right text from a wrong one on the mix "
                "(39/416 right, 3/320 wrong, measured), so this text's own line timings are not published",
                None,
            )
            return None
        fit = await asyncio.to_thread(partial(self._activity_fit, gate=True), req, claimed)
        evidence = await self._line_sync_evidence(req)
        # THE BUNDLE FIRST on every branch that reports one (`_bundle_why`): this rung's two thresholds are
        # read off the matrix's own calibration row and no other clause names the model. Only where there IS a
        # matrix: an aligner with none read nothing off a bundle.
        verdict = ("" if evidence.emissions is None else f"{_bundle_why(evidence.emissions)}; ") + (
            f"sheet-span envelope r={fit.correlation:.2f} @ {fit.seconds:+.2f}s, {len(claimed)} lines"
            if fit is not None
            else f"sheet-span envelope unreadable, {len(claimed)} lines left where the text put them"
        )

        async def refuse(why: str) -> Refused:
            await self._out.state(req.job.job_id, "align-line-sync", 0, "refused", why, None)
            return Refused(
                TimingReport(
                    duration_sec=max(0.0, req.audio.duration_sec),
                    engine=Engine.LINE_SYNC,
                    lines=len(claimed),
                    refused=why,
                )
            )

        heard = evidence.lift
        # THE LEXICAL FLOOR OFF THE MATRIX'S OWN ROW: `evidence.bands` is None exactly when that model has no
        # row, in which case nothing in nats per letter may be read off it. The decode-agreement share below
        # is the one exception, being a count of lines (`lexical.line_sync_share`). Invariant XA-06.
        heard_band = (
            lexical.band(heard.value, on_stem=True, bands=evidence.bands)
            if heard is not None and evidence.bands is not None
            else None
        )
        if heard is not None and evidence.bands is not None and heard_band is lexical.Band.REFUSE:
            return await refuse(
                f"{verdict}; {heard.why()}, below the lexical gate ({evidence.bands.refuse_below}): these "
                "are not the words the stem sings, whatever their timings (a translated or machine-"
                "translated caption track of this very video reads exactly so)"
            )
        lexical_note = heard.why() if heard is not None else f"no lexical check: {evidence.unlifted}"
        if heard_band is lexical.Band.DOUBT:
            lexical_note += ", in the doubt band: nothing vouches for these words"
        # The TIMING check, only now: its `generate` decode is another CTC pass over the whole text, and a
        # text the words' gate just refused must not pay for it.
        decoded: Generated | None = None
        undecoded = evidence.unlifted  # no matrix: the same reason nothing lifted
        if evidence.emissions is not None:
            texts = [str(segment.get("text") or "") for segment in req.text.segments]
            decoded, undecoded = await _line_sync_decode(
                texts, evidence.emissions, req.language, evidence.units
            )
        # THE CLAIM CLOCK, ON THE RUNG THAT PUBLISHES THE CLAIMS: the gate reads the decode against THE
        # MAPPED CLAIMS, a sheet 1.5 s off being one to move rather than to refuse. With no decode to vote
        # with, both fall back to the activity shift and the sheet-span envelope.
        clock = _line_sync_clock(fit, _claimed_starts(req.text.segments), decoded)
        placed, reordered, unheld = _in_claim_order(self._placed_by(req, fit, clock=clock))
        clock_note = "" if clock is None else f"; {clock.why}"
        if reordered:
            # A jittered or hand-typed sheet can stamp one line before the one ahead of it, and a line
            # document IS its claims, so `_in_claim_order` holds such a start at its predecessor's rather
            # than publish a highlight that jumps backwards.
            clock_note += f"; {reordered} claimed start(s) held at the line before them"
        if unheld:
            # ...but only a STRAY stamp. More than the cap, or a run of them, and the sheet's order cannot be
            # reconstructed: it goes on as it came, so `decide` drops it rather than the room being shown one
            # line's text over several lines' singing.
            clock_note += (
                f"; {unheld} claimed start(s) sit before a start already kept and were left alone: this "
                "sheet's order is not one stray stamp"
            )
        if decoded is None:
            agreed, unchecked = None, undecoded
        else:
            agreed, unchecked = _agreement_of(decoded, placed)
        # THE SHARE IS THIS MODEL'S, OR THE ONE EVERY CALIBRATED MODEL FITS: alone among calibration numbers
        # it is a fraction of lines within a tolerance in SECONDS, so a matrix with NO row is still gated on
        # it (docs/arch/04-alignment.md §5.3).
        share = lexical.line_sync_share(evidence.bands)
        if agreed is not None:
            if agreed.near < share:
                return await refuse(
                    f"{verdict} (not gating: the decode is){clock_note}; {lexical_note}; {agreed.why()}, "
                    f"below {share:.0%}: these line timings are not where the stem sings "
                    "the lines (another master's clock no map could reach, or a decode too scattered to map "
                    "onto)"
                )
            gate_note = f"{verdict} (not gating: the decode is){clock_note}; {lexical_note}; {agreed.why()}"
        elif fit is None:
            await self._out.state(
                req.job.job_id,
                "align-line-sync",
                0,
                "declined",
                "audio unreadable for the sheet-span envelope gate, and no decode check: " + unchecked,
                None,
            )
            return None
        elif not _sheet_passes(fit):
            return await refuse(
                f"{verdict}, below the sheet gate (r >= 0.40 within ±0.5 s, or r >= 0.60); {lexical_note}; "
                f"no decode check: {unchecked}"
            )
        else:
            gate_note = f"{verdict}{clock_note}; {lexical_note}; no decode check: {unchecked}"
        doc = _line_doc(placed, req.language)
        report = measure.measure(doc, duration_sec=req.audio.duration_sec, engine=Engine.LINE_SYNC)
        # VOUCHED ONLY WHERE THE WORDS WERE READ. `heard is None` is not a pass: several reasons reach here
        # having checked the TIMINGS alone, and this rung's own hazard is a text whose timings are perfect and
        # whose words are someone else's. Invariant XA-14.
        timed = await self._write(
            req,
            doc,
            TIMING_LINE,
            "low",
            report=report,
            vouched=heard is not None and heard_band is not lexical.Band.DOUBT,
        )
        await self._out.state(
            req.job.job_id, "align-line-sync", 0, "line-sync", f"{gate_note}; {report.summary()}", None
        )
        return timed

    async def _line_sync_evidence(self, req: TimeRequest) -> _LineEvidence:
        """What the STEM's emission matrix says about a line-sync text's WORDS: its `lexical.lift`, or None
        with why it could not be read — plus the matrix itself, for the caller's timing check.

        A machinery fault raises; anything else is an unanswered question and the caller falls back to the
        sheet gate. COST: one emission pass plus four CTC decodes, and in forced mode the same matrix was
        computed a step earlier — a step cannot hand a tensor to the next one (docs/arch/04-alignment.md §15).
        """
        emitter = getattr(self._a.aligner, "emissions", None)
        if not callable(emitter):
            return _LineEvidence(None, "this aligner produces no emission matrix", None, None, None)
        texts = [str(segment.get("text") or "") for segment in req.text.segments]
        # ALWAYS THE DEFAULT BUNDLE (`on_mix=False`), every reading of this rung being the stem's, so the
        # calibrated share is the one its sweep fitted. THE LITERAL IS DELIBERATE and is NOT the
        # `targets_mix` question `_time_text_global` asks: this rung refuses to route at all.
        bundle_language = await self._bundle_language(req, on_mix=False)
        try:
            emissions = await asyncio.to_thread(
                cli.in_job, emitter, req.audio.align_target(on_mix=False), bundle_language
            )
        except InfraFault:
            raise  # the machinery, not this text: fails the job (XA-17)
        except Exception as exc:  # noqa: BLE001 - an unanswered question, not a verdict on the text
            return _LineEvidence(None, f"it raised {type(exc).__name__}: {exc}", None, None, None)
        rules = await self._unit_rules(req.language)
        lifted, bands, unlifted = await _measured_lift(texts, emissions, rules, bundle_language)
        return _LineEvidence(lifted, unlifted, bands, emissions, rules)
