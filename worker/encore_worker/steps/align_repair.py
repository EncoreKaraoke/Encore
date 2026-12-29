"""The global engine's repair and gate steps: the window re-decode, the mix fusion, the placement margins
and the lexical gate (docs/arch/04-alignment.md §4, §5.1, §6; docs/arch/05-worker.md §1.1).
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, Mapping, Sequence
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from encore_worker.domain.lyrics.generate import Line

from encore_worker.adapters import cli
from encore_worker.adapters.ports import InfraFault
from encore_worker.domain.lyrics import lexical
from encore_worker.domain.lyrics.policy import Tier
from encore_worker.domain.lyrics.report import Engine, TimingReport
from encore_worker.steps.align_claims import _Placement, _placement_margins
from encore_worker.steps.align_core import StepCore
from encore_worker.steps.align_lines import _LexicalVerdict, _measured_lift, _nonlatin_script
from encore_worker.steps.align_notes import _bundle_why
from encore_worker.steps.align_unsung import _NEVER_SUNG_ENV
from encore_worker.steps.api import pin_of
from encore_worker.steps.records import Refused, TimeRequest


class RepairSteps(StepCore):
    """What `_time_text_global` calls to gate its text and repair its decode."""

    async def _word_lift(
        self, req: TimeRequest, line_texts: Sequence[str], emissions: Any, bundle_language: str
    ) -> tuple[lexical.Lift | None, lexical.Bands | None, str]:
        """The global engine's lexical check: `line_texts`' lift on the matrix this attempt decoded, the
        calibration row it is judged against, or None for both and why it did not run.

        EXEMPT: the ASR tier, and a text too short or too repetitive for the contrast to mean anything, each
        keeping the envelope gate instead. Machine captions are NOT exempt. COST: four CTC decodes on the
        matrix already in hand (docs/arch/04-alignment.md §5.1).
        """
        if req.text.tier is Tier.ASR:
            return None, None, "a transcript of this recording (its words were heard on this audio)"
        rules = await self._unit_rules(req.language)
        return await _measured_lift(line_texts, emissions, rules, bundle_language)

    async def _redecode(
        self,
        req: TimeRequest,
        stage: str,
        runs: list[tuple[tuple[Line, ...], tuple[float, float]]],
        *,
        matrix: object,
        separate_lines: bool,
        units: Any,
        repairs: list[str],
    ) -> dict[int, Line]:
        """One repair stage's window re-decodes (`generate.regenerate`), with the global decode's separator
        and unit rules. A failure is noted on the trail and in `repairs`, and the originals are kept."""
        from encore_worker.adapters.ml import forced_align_decoder  # noqa: PLC0415
        from encore_worker.domain.lyrics.generate import regenerate  # noqa: PLC0415

        # A window decode that RAISES keeps its originals and SAYS SO on the trail
        # (docs/arch/04-alignment.md §4). `matrix` is KEYWORD-ONLY and undefaulted, so every stage names
        # the evidence it decodes — R4 alone decodes the MIX. An `InfraFault` there is the KERNEL's, and
        # `regenerate` is pure, so the decoder notes one and it is raised here (XA-17).
        faults: list[str] = []
        machinery: list[InfraFault] = []

        def decoder(
            log_probs: object, targets: Sequence[int], blank: int = 0
        ) -> tuple[list[int], list[float]]:
            # `blank` is FORWARDED, not defaulted away: `regenerate` reads it off the matrix it slices, so
            # a repair decode uses the same blank column the global decode did (invariant XA-10).
            try:
                return forced_align_decoder(log_probs, targets, blank)
            except InfraFault as fault:
                machinery.append(fault)
                raise

        repaired = await asyncio.to_thread(
            regenerate,
            runs,
            matrix,
            decoder=decoder,
            language=req.language,
            faults=faults,
            # The arm belongs to every decode that produces a PUBLISHED timing, repairs included: a window
            # re-decoded without the separator the global decode used would put a repaired line on a
            # different token stream from the lines around it. The unit rules are the same object for the
            # same reason, one text having one tokenisation per attempt.
            separate_lines=separate_lines,
            units=units,
        )
        if machinery:
            raise machinery[0]
        if faults:
            await self._out.state(
                req.job.job_id,
                "align-global",
                0,
                "repair-faults",
                f"{stage}: {len(faults)} of {len(runs)} window decodes raised, originals kept; "
                f"first: {faults[0]}",
                None,
            )
            repairs.append(f"{stage}: {len(faults)} window decodes raised")
        return repaired

    async def _fused_with_mix(
        self,
        req: TimeRequest,
        emissions: Any,
        env: Any,
        claim_windows: Mapping[int, tuple[float, float]],
        *,
        mix_target: str,
        stem_target: str,
        decode_note: list[str],
    ) -> Any:
        """`emissions` with the mix's frames where the TARGET's envelope hears nothing inside a claim
        window, or `emissions` itself when no second witness is owed or
        none can be had."""
        from encore_worker.adapters.ml import Emissions, log_probs_like  # noqa: PLC0415
        from encore_worker.domain.audio import activity  # noqa: PLC0415
        from encore_worker.domain.lyrics import prior  # noqa: PLC0415
        from encore_worker.domain.lyrics.generate import blank_of  # noqa: PLC0415

        aligner = self._a.aligner
        assert aligner is not None  # guarded by time_text; restated for the type checker
        if mix_target == stem_target:
            decode_note.append("no fusion: the target IS the mix")
            return emissions
        mask = prior.mute_in_window(
            env,
            list(claim_windows.values()),
            frames=int(emissions.frames),
            frame_sec=float(emissions.frame_sec),
            hop_sec=activity.HOP_SEC,
            floor=_NEVER_SUNG_ENV,
        )
        owed = int(mask.sum())
        if not owed:
            decode_note.append("no fusion: no claim window is silent on the target")
            return emissions
        try:
            heard = await asyncio.to_thread(
                cli.in_job,
                aligner.emissions,  # type: ignore[attr-defined]
                mix_target,
                await self._bundle_language(req, on_mix=True),
            )
            # ONE BUNDLE OR NO FUSION. `prior.fused` swaps whole ROWS, so a row of one has to be a row of
            # the other — and it can only compare WIDTHS. The mix is emitted under its own language
            # routing (`_bundle_language(on_mix=True)`), which `lang-route-mix` can resolve elsewhere, so
            # the dictionary and the blank are checked HERE, where both bundles are in hand.
            if dict(heard.dictionary) != dict(emissions.dictionary) or blank_of(heard) != blank_of(emissions):
                decode_note.append("no fusion: the mix was emitted by another bundle's vocabulary")
                return emissions
            merged = await asyncio.to_thread(prior.fused, emissions.log_probs, heard.log_probs, mask)
            # BACK AS THE KIND THE EMITTER PRODUCED. This arm changes the evidence and not the decoder,
            # so the fused matrix is decoded by torchaudio's kernel — which `prior.fused`' numpy answer
            # cannot be handed to.
            merged = log_probs_like(emissions.log_probs, merged)
        except InfraFault:
            raise  # the model, the kernel or the device: the JOB's fault, not this text's (XA-17)
        except Exception as exc:  # noqa: BLE001 - no second witness is a REASON, not a failed attempt
            decode_note.append(f"no fusion: the mix raised {type(exc).__name__}")
            return emissions
        decode_note.append(f"fused the mix into {owed} of {emissions.frames} frames")
        return Emissions(
            log_probs=merged,
            frame_sec=float(emissions.frame_sec),
            dictionary=dict(emissions.dictionary),
            model=str(getattr(emissions, "model", "") or ""),
            blank_id=blank_of(emissions),
            specials=dict(getattr(emissions, "specials", None) or {}),
        )

    async def _placement_of(
        self,
        decode_matrix: Any,
        line_texts: Sequence[str],
        *,
        margin_nats: float | None,
        star_b_arm: bool,
        already_low: bool,
        separate_lines: bool,
        stars: bool,
        units: Any,
    ) -> _Placement:
        """HOW AMBIGUOUS EACH PLACEMENT WAS (`domain/lyrics/margin.py`; docs/arch/04-alignment.md §6).

        Read on the BLIND decode's trellis and nowhere else (XA-02). OFF THE EVENT LOOP, being two Viterbi
        passes over the whole matrix. `margin_nats` comes off this bundle's calibration row (XA-06), so None
        ABSTAINS. NO MARGINS = NOT MEASURED, and `_Placement.silence` says WHICH reason.
        """
        if "conf-legacy" in self._cfg.align_experiments:
            return _Placement(silence="arm")
        if margin_nats is None:
            return _Placement(silence="uncalibrated")
        if star_b_arm:
            # `margin.placement_margins` KNOWS ONLY THE PLAIN TOPOLOGY, and under `star-b` the decode that
            # published ran with every star bypassable — so a margin read here would describe a trellis no
            # decode of this document used (XA-12). Abstaining says the rule was not read; it does not lie.
            return _Placement(silence="graph")
        if already_low:
            # NOT PAID FOR A GRADE THAT IS ALREADY FIXED: `line_confidence` is unconditionally `low` for an
            # unvouched pin and for the lexical doubt band. The trail still says the rule was not read.
            return _Placement(silence="already-low")
        return await asyncio.to_thread(
            _placement_margins,
            decode_matrix,
            line_texts,
            separate_lines=separate_lines,
            stars=stars,
            units=units,
        )

    async def _lexical_gate(
        self,
        req: TimeRequest,
        line_texts: Sequence[str],
        emissions: Any,
        bundle_language: str,
        *,
        target_name: str,
        decline: Callable[[str], Awaitable[None]],
    ) -> _LexicalVerdict | Refused | None:
        """The lexical gate: are THESE WORDS what the target sings? (docs/arch/04-alignment.md §5.1)

        `None` having declined and `Refused` on a wrong text, as `_time_text_global` returns them; otherwise
        what the rest of the step reads off the gate's verdict.
        """
        # FIRST, before this text's decode and before any audio is read: no repair makes unsung words sung.
        # The bands are the RESOLVED bundle's row, never `lexical.BANDS` by name (XA-06); `_word_lift` says
        # what is exempt.
        lifted, bands, unmeasured = await self._word_lift(req, line_texts, emissions, bundle_language)
        on_stem = target_name == "stem"
        # THE ROW THE LIFT WAS READ AGAINST, not a second lookup of the table: a matrix from a model with no
        # calibration row comes back with neither, so a `lifted` that is not None always brings its row and
        # every threshold below is read off THAT row. Invariant XA-06.
        floor, ok_from = (
            ((bands.refuse_below, bands.ok_from) if on_stem else (bands.mix_floor, bands.mix_ok_from))
            if bands is not None
            else (None, None)
        )
        lift_band = (
            lexical.band(lifted.value, on_stem=on_stem, bands=bands)
            if lifted is not None and bands is not None
            else None
        )
        # A SUB-FLOOR LIFT IS A VERDICT ON EITHER TARGET, the mix included, the envelope gate it replaced
        # there losing MORE right texts AND admitting wrong ones (LOG.md, "The stemless mode").
        # `h3-mix-floor` WINS WHEN BOTH ARM NAMES ARE SET, being the superset of `h3-mix-envelope`'s one
        # gate, so the pair measures what the stricter name promises.
        mix_both_gates = not on_stem and "h3-mix-floor" in self._cfg.align_experiments
        mix_envelope_only = (
            not on_stem and not mix_both_gates and "h3-mix-envelope" in self._cfg.align_experiments
        )
        mix_floor_gates = not on_stem and not mix_envelope_only
        # A sheet this audio's own transcript heard (`TextRef.witnessed`) is graded under the floor, not
        # refused: the doubt band below (docs/arch/04-alignment.md §3).
        refuses = lift_band is lexical.Band.REFUSE and (on_stem or mix_floor_gates) and not req.text.witnessed
        # Why nothing vouches for this pin's words: a wrong-text gate would have refused them, and a person
        # chose them.
        unvouched: str | None = None
        # ── AN UNCALIBRATED BUNDLE HAS NO WRONG-TEXT GATE, SO IT MAY NOT TIME WORDS ──────────────────
        # `bands is None` on a non-ASR text means THIS MATRIX's model has no calibration row, which a
        # non-Latin script reaches BY DEFAULT. DECLINED rather than `Refused`, which is the whole fix: nothing
        # here measured the text. A PIN publishes anyway, all-`low`; `h3-ungated-words` is the CONTROL.
        # Invariants XA-05, XA-06; docs/arch/04-alignment.md §5.4.
        ungated_words_arm = "h3-ungated-words" in self._cfg.align_experiments
        heard_on_this_audio = req.text.tier is Tier.ASR
        # AND A SCRIPT NO BUNDLE IS FOR REACHES A ROW THAT IS NOT ITS OWN: `language.SCRIPT_LANGUAGES` names
        # no language for it, so `detect` falls back to English and finds a CALIBRATED row fitted on text the
        # English vocabulary spells. The lane's rule is the TEXT's script.
        script = _nonlatin_script(req.text)
        if (
            not lexical.may_time_words(bands, heard_on_this_audio=heard_on_this_audio, nonlatin_script=script)
            and not ungated_words_arm
        ):
            ungated = lexical.words_ungated(
                lexical.unnamed_script(script, _bundle_why(emissions))
                if script and bands is not None
                else unmeasured
            )
            if pin_of(req.job) is None:
                await decline(ungated)
                return None
            unvouched = ungated
            await self._out.state(
                req.job.job_id,
                "align-global",
                0,
                "pin-unvouched",
                f"{ungated} — a person chose this text, so it publishes anyway: every line graded low",
                None,
            )
        if refuses:
            assert lifted is not None  # `refuses` reads a band, which only a measured lift has
            why = (
                f"{lexical.WRONG_WORDS}: {lifted.why()}, below {floor} on the {target_name}: the audio does "
                "not sing these words, in this order or any other"
            )
            if pin_of(req.job) is None:
                await decline(why)
                # A VERDICT on the text: `Refused` ends it (invariant XA-05).
                return Refused(
                    TimingReport(
                        duration_sec=max(0.0, req.audio.duration_sec), engine=Engine.GLOBAL, refused=why
                    )
                )
            unvouched = why
            await self._out.state(
                req.job.job_id,
                "align-global",
                0,
                "pin-unvouched",
                f"{why} — a person chose this text, so it is not judged a wrong text: publishing it with "
                "every line graded low",
                None,
            )
        # The DOUBT band GRADES: no line of it is `high` and the document is `medium`, on either target.
        # A sub-floor lift on the mix lands here too (see `refuses` above).
        doubted = lift_band is lexical.Band.DOUBT or (lift_band is lexical.Band.REFUSE and not refuses)
        # THE WORDS' AXIS IS NARROWER THAN THE GRADING ONE ON THE MIX, where `mix_ok_from` was fitted to how
        # AUDIBLE the words are and holds most correct sheets, so the FLOOR is the words' verdict there. An
        # UNMEASURED text is not vouched for either (XA-14; docs/arch/04-alignment.md §5.1; LOG.md, "The
        # stemless mode").
        words_doubted = lift_band is lexical.Band.REFUSE or (on_stem and lift_band is lexical.Band.DOUBT)
        words_measured = lifted is not None or req.text.tier is Tier.ASR
        if lifted is None:
            lexical_note = f"no lexical check: {unmeasured}"
        elif doubted:
            band_note = (
                f"in the doubt band [{floor}, {ok_from}) on the {target_name}"
                if lift_band is lexical.Band.DOUBT
                else f"below {floor} on the {target_name}, which the control arm does not refuse on"
            )
            lexical_note = f"{lifted.why()}, {band_note}: every line low"
            if not words_doubted:
                lexical_note += " (the band grades here; the words' verdict is the floor)"
        else:
            lexical_note = lifted.why()
        # ON EITHER TARGET the lift, where it measured the text, IS the wrong-text gate, so the envelope fit
        # is reported and not gated — but it still DECIDES wherever the lift could not measure the text, and
        # on the mix under either `h3-mix-*` arm.
        envelope_gates = lifted is None or mix_envelope_only or mix_both_gates
        return _LexicalVerdict(
            on_stem=on_stem,
            unvouched=unvouched,
            doubted=doubted,
            words_doubted=words_doubted,
            words_measured=words_measured,
            lexical_note=lexical_note,
            envelope_gates=envelope_gates,
        )
