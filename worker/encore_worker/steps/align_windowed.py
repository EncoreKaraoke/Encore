"""The windowed engine, for aligners with no emission matrix to decode over (docs/arch/04-alignment.md §3;
docs/arch/05-worker.md §1.1).
"""

from __future__ import annotations

import asyncio

from encore_worker.adapters import cli
from encore_worker.adapters.ports import InfraFault
from encore_worker.domain.lyrics import language, lexical, measure, place
from encore_worker.domain.lyrics.policy import Tier
from encore_worker.domain.lyrics.report import Engine
from encore_worker.host import log
from encore_worker.steps.align_core import StepCore
from encore_worker.steps.align_lines import _grade_every_line_low, _nonlatin_script, _word_doc
from encore_worker.steps.align_notes import _backwards_why
from encore_worker.steps.api import pin_of
from encore_worker.steps.records import TIMING_WORD, TimedDoc, TimeRequest


class WindowedEngine(StepCore):
    """The engine `time_text` takes when the aligner has no `emissions`."""

    async def _time_text_windowed(self, req: TimeRequest) -> TimedDoc | None:
        """The windowed engine, for aligners with no emission matrix to decode over."""
        assert self._a.aligner is not None  # guarded by time_text; restated for the type checker
        segments = self._placed(req)
        target = req.audio.align_target(on_mix=req.on_mix)
        spans = self._placed_spans(req, segments)
        bundle_language = await self._bundle_language(req, on_mix=req.audio.targets_mix(on_mix=req.on_mix))
        # A ROUTED BUNDLE MAY NOT TIME WORDS HERE EITHER, and this engine has no witness to offer: it reads
        # no emission matrix, so NO lift can be measured on any bundle, calibrated or not — which is why
        # `may_time_words` is asked with no row rather than with this language's. English keeps the behaviour
        # this engine was measured with; a routed language publishes LINES at most (XA-06;
        # docs/arch/04-alignment.md §5.4).
        routed = bundle_language != language.ENGLISH
        # AND SO MAY A NON-LATIN SCRIPT ON THE ENGLISH BUNDLE, which is not a routed bundle at all: a script
        # `language.SCRIPT_LANGUAGES` can name no language for falls back to `ENGLISH`, so the lane's rule
        # has to read the TEXT's script and not the language the fallback picked.
        script = _nonlatin_script(req.text)
        gateless = not lexical.may_time_words(
            None, heard_on_this_audio=req.text.tier is Tier.ASR, nonlatin_script=script
        )
        unvouched = False
        if (routed or script) and gateless and "h3-ungated-words" not in self._cfg.align_experiments:
            ungated = lexical.words_ungated(
                f"this aligner reads no emission matrix, so no lexical lift can be measured on the "
                f"{bundle_language!r} bundle it aligns on, whatever "
                f"({', '.join(lexical.calibrated_pairs())}) are calibrated for the global engine"
                if routed
                else lexical.unnamed_script(script, f"the {bundle_language!r} bundle")
            )
            if pin_of(req.job) is None:
                await self._out.state(req.job.job_id, "align-windowed", 0, "declined", ungated, None)
                return None
            # THE SECOND EXEMPTION, as in `_time_text_global`: a person chose this text, so it publishes
            # anyway — all-`low` and unvouched, nothing here having read the words.
            unvouched = True
            await self._out.state(
                req.job.job_id,
                "align-windowed",
                0,
                "pin-unvouched",
                f"{ungated} — a person chose this text, so it publishes anyway: every line graded low",
                None,
            )
        try:
            aligned = await asyncio.to_thread(
                cli.in_job, self._a.aligner.align, spans, target, bundle_language
            )
        except InfraFault:
            raise  # the machinery, not this text: fails the job (XA-17)
        except Exception as exc:  # noqa: BLE001 - an aligner that could not place this text is one attempt failing
            log.dropped(f"aligner could not place the text for {req.job.job_id}", exc)
            return None
        doc = _word_doc(aligned, req.language)
        if unvouched:
            # THE GRADE GOES ON THE LINES AND NOT ONLY ON THE RECORD: core's `wipesWords` keeps the
            # bouncing-ball wipe for a line with no grade, so an unvouched pin would sweep word by word over
            # timings nothing vouched for (XA-14).
            _grade_every_line_low(doc)

        residual = place.residual_against(doc, segments) if req.text.has_own_timings else None
        report = measure.measure(
            doc, duration_sec=req.audio.duration_sec, residual_sec=residual, engine=Engine.WINDOWED
        )
        if report.words == 0:
            return None
        if report.out_of_order:
            # whisperx aligns each segment inside its own crop, so nothing orders one segment's words against
            # the next's. Naming the lines is what makes the line-sync fallback debuggable from the trail.
            await self._out.state(
                req.job.job_id, "align-windowed", 0, "out-of-order", _backwards_why(doc), None
            )
        return await self._write(
            req,
            doc,
            TIMING_WORD,
            "low" if unvouched else "high",
            report=report,
            vouched=not unvouched,
        )
