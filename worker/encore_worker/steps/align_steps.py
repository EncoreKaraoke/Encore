"""The real `AlignSteps`: the layer that touches the world and returns checkpointable records.

Each method resolves an adapter, calls a pure domain function, and returns data; the judgement stays in
`domain/`. A class rather than module functions because the adapters, the transport and the config are not
serialisable and so cannot be step ARGUMENTS (docs/arch/05-worker.md §8).

THE GLOBAL ENGINE AND ITS REPAIR LADDER LIVE IN `_time_text_global`, here; the other methods are mixins in
`align_{core,sources,windowed,line_sync,repair,floor}`, the helpers in `align_{text,lines,unsung,claims,
notes,geometry}` (docs/arch/05-worker.md §1.1). The design and the thresholds' provenance are
docs/arch/04-alignment.md — §3 the engines, §4 repair, §5 the gates, §6 grading, §7 the claim clock, §12 the
invariants — with every number's reading in docs/benchmarks/forced-alignment/README.md.
"""

from __future__ import annotations

import asyncio
import json
import os
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import replace
from functools import partial
from statistics import median
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    import numpy as np

    from encore_worker.domain.lyrics.generate import Generated, Line

from encore_worker.adapters import cli
from encore_worker.adapters.ports import InfraFault
from encore_worker.artifacts.local import write_json_atomically
from encore_worker.domain.lyrics import (
    attribute,
    backing,
    claimmap,
    ends,
    lead,
    lexical,
    margin,
    measure,
    parts,
    tail,
    ttml,
    units,
)
from encore_worker.domain.lyrics.policy import Tier
from encore_worker.domain.lyrics.report import Engine, TimingReport
from encore_worker.host import log
from encore_worker.steps import align_envelope
from encore_worker.steps.align_claims import _bin_stacked, _claims_as_served, _without_past_end
from encore_worker.steps.align_core import Adapters, Reporter, progress_sink
from encore_worker.steps.align_floor import IntroFloor
from encore_worker.steps.align_geometry import _anchored_runs, _clamped, _Ladder, _with_lines
from encore_worker.steps.align_line_sync import LineSyncEngine
from encore_worker.steps.align_lines import _envelope_passes, _global_claim_clock, _LineGrades
from encore_worker.steps.align_notes import (
    _backwards_why,
    _built_why,
    _bundle_why,
    _ends_why,
    _graph_why,
    _ladder_why,
    _linesep_why,
    _margin_why,
    _pulls_why,
    _repeats_why,
    _sheet_why,
    _Source,
    _sources_why,
    _star_why,
    _units_why,
)
from encore_worker.steps.align_repair import RepairSteps
from encore_worker.steps.align_sources import TextSources
from encore_worker.steps.align_text import _Permanent, _place
from encore_worker.steps.align_unsung import (
    _NEVER_SUNG_ENV,
    _NEVER_SUNG_RATE,
    _NEVER_SUNG_SCORE_GAP,
    _held_span,
    _skipped_lines,
    _star_positions,
)
from encore_worker.steps.align_windowed import WindowedEngine
from encore_worker.steps.api import NotOurJob, pin_of, store_ref
from encore_worker.steps.records import (
    TIMING_WORD,
    AudioRef,
    JobRef,
    Refused,
    TimedDoc,
    TimeRequest,
)

__all__ = ["Adapters", "AlignStepsImpl", "Reporter", "now_ms", "progress_sink"]


class AlignStepsImpl(TextSources, LineSyncEngine, WindowedEngine, RepairSteps, IntroFloor):
    """`AlignSteps`, for real: the sources, the engines and the repair steps over one `StepCore`, with the
    dispatch, the global engine and publication here (docs/arch/05-worker.md §1.1)."""

    # ── alignment ────────────────────────────────────────────────────────────────────────────────

    async def time_text(self, req: TimeRequest) -> TimedDoc | Refused | None:
        """One alignment attempt: generate, reconcile, repair, grade.

        `None` if nothing publishable resulted; `Refused` if a gate measured that the text does not describe
        this audio, which ends the text (XA-05). RAISES `InfraFault` and nothing else, the ADAPTER typing the
        fault and this step only letting it through (XA-17); an optional witness keeps its no-evidence answer,
        but not the LINE_SYNC gate, which under `syncMode=lines` is the only reader of the audio.
        THE GLOBAL DECODE IS THE PATH (docs/arch/04-alignment.md §3).
        """
        if self._a.aligner is None:
            # A box with no aligner never advertises `align`, so reaching here is a composition fault.
            raise _Permanent("this worker has no aligner, so it cannot time lyrics")

        if req.force_line_sync:
            # Terminal knob: publish the text's own line timings rather than word timings — gated.
            return await self._time_line_sync(req)

        asr, exps = req.text.tier is Tier.ASR, self._cfg.align_experiments
        if why := units.untimed_decline(req.language, exps, timed=req.text.has_own_timings, transcript=asr):
            await self._out.state(req.job.job_id, "align-global", 0, "declined", why, None)  # as with no row
            return None
        emitter = getattr(self._a.aligner, "emissions", None)
        doc = await (self._time_text_global(req) if callable(emitter) else self._time_text_windowed(req))
        timed = doc if isinstance(doc, TimedDoc) and req.text.has_own_timings else None
        if timed and (left := units.off_sheet(req.language, exps, req.text.segments, timed.line_starts)):
            await self._out.state(req.job.job_id, "align-global", 0, "declined", left, None)
            return Refused(replace(timed.report, refused=left))  # a verdict: LINE_SYNC shifted thangfun
        return doc

    async def _time_text_global(self, req: TimeRequest) -> TimedDoc | Refused | None:
        """Generate our own timings from TEXT ALONE, then reconcile every other measurement INTO them.

        `None` is one ATTEMPT failing and never a switch of engine; `Refused` ends the text (XA-05).
        Disagreements are repaired IN PLACE by four rungs whose provenance GATES grading (XA-02, XA-03;
        docs/arch/04-alignment.md §4, §5, §6).
        """
        from encore_worker.adapters.ml import (  # noqa: PLC0415
            STAR_PENALTY_NATS,
            forced_align_decoder,
            load_audio_mono_16k,
            starred,
        )
        from encore_worker.domain.audio import activity  # noqa: PLC0415
        from encore_worker.domain.lyrics import (  # noqa: PLC0415
            prior,
            viterbi,
        )
        from encore_worker.domain.lyrics import reconcile as rc  # noqa: PLC0415
        from encore_worker.domain.lyrics.generate import (  # noqa: PLC0415
            Decoder,
            char_targets,
            generate,
            separator_named,
            separator_of,
            star_of,
        )

        aligner = self._a.aligner
        assert aligner is not None  # guarded by time_text; restated for the type checker
        # THE DECODE ARMS, all default-off, read ONCE here: each belongs to every decode that produces THIS
        # document and to none of the GATE decodes (XA-12; docs/arch/04-alignment.md §14, §14.1).
        separate_lines = "linesep" in self._cfg.align_experiments
        # The non-Latin lane: `plain` unless an arm is on, and then the SAME object for every decode of
        # this attempt (docs/arch/04-alignment.md §9.1).
        unit_rules = await self._unit_rules(req.language)
        star_arm = "star" in self._cfg.align_experiments
        # The research track (docs/arch/04-alignment.md §3.2). `priors-decide` IS the other three: the
        # deciding arm is priors plus fusion plus optional lines with the ladder bypassed, and
        # measuring it under three separate names would be measuring three different arms.
        deciding_arm = "priors-decide" in self._cfg.align_experiments
        star_b_arm = "star-b" in self._cfg.align_experiments
        skip_arcs_arm = deciding_arm or "skip-arcs" in self._cfg.align_experiments
        priors_arm = deciding_arm or "claim-priors" in self._cfg.align_experiments
        fusion_arm = deciding_arm or "claim-fusion" in self._cfg.align_experiments
        # The vendored decoder is what the three arms above are expressed in, so any of them implies it; on
        # its own the name is the CONTROL, and a control that moved a byte would not be one (XA-18).
        vendored_arm = star_b_arm or skip_arcs_arm or priors_arm or "vendored" in self._cfg.align_experiments
        stars_wanted = star_arm or star_b_arm
        #: What the vendored graph DID on this attempt, in the order it happened — the trail's only account
        #: of a decode that is not the kernel's. Empty under the bare `vendored` control, which is the point.
        decode_note: list[str] = []

        async def decline(why: str) -> None:
            # EVERY refusal is a trail note: a silent one is indistinguishable from the step never running.
            await self._out.state(req.job.job_id, "align-global", 0, "declined", why, None)

        target = req.audio.align_target(on_mix=req.on_mix)
        # WHICH FILE THIS IS, read BEFORE the emission pass because the BUNDLE depends on it: `req.on_mix` is
        # the retry KNOB, so the bundle, its trail note and the lexical bands all key off the RESOLVED file.
        # The mix is also the second witness, which R4 decodes.
        mix_target = req.audio.align_target(on_mix=True)
        on_target_mix = req.audio.targets_mix(on_mix=req.on_mix)
        target_name = "mix" if on_target_mix else "stem"
        line_texts = [str(segment.get("text") or "") for segment in req.text.segments]
        # THE EMISSION PASS AND THE DECODE ARE GUARDED SEPARATELY so the lexical gate can sit between them:
        # everything after it is work a refused text used to pay for first.
        bundle_language = await self._bundle_language(req, on_mix=on_target_mix)
        try:
            emissions = await asyncio.to_thread(cli.in_job, aligner.emissions, target, bundle_language)  # type: ignore[attr-defined]
        except InfraFault:
            raise  # a model / kernel / device / audio fault fails the JOB, not this attempt (XA-17)
        except Exception as exc:  # noqa: BLE001 - the emission pass refused THIS file: one attempt failing
            await decline(f"decode failed: {type(exc).__name__}: {exc}")
            return None

        # ── AD-LIBS AND ECHO TAILS: the `adlibs` arm, default-off (docs/arch/04-alignment.md §8) ──
        # Taken ONCE on the served text, so every GLOBAL decode and the margin read get the same lead texts.
        # NOT the lexical gate's text and NOT a repair window's, and after the emission pass because R1's "a
        # lead is left to align" test has to be the DECODE's.
        adlibs = (
            parts.split(line_texts, emissions=emissions, units=unit_rules)
            if "adlibs" in self._cfg.align_experiments
            else parts.untouched(line_texts)
        )

        stem_target = target  # this attempt's own file, under the name the two witness reads below use

        # ── the lexical gate: are THESE WORDS what the target sings? (docs/arch/04-alignment.md §5.1) ──
        gate = await self._lexical_gate(
            req, line_texts, emissions, bundle_language, target_name=target_name, decline=decline
        )
        if gate is None or isinstance(gate, Refused):
            return gate
        on_stem = gate.on_stem
        unvouched = gate.unvouched
        doubted = gate.doubted
        words_doubted = gate.words_doubted
        words_measured = gate.words_measured
        lexical_note = gate.lexical_note
        envelope_gates = gate.envelope_gates

        # ── THE STAR COLUMN: the `star` and `star-b` arms, both default-off ──
        # ONE MATRIX, WIDENED ONCE, AFTER THE GATE, so each reader sees the matrix it was calibrated on
        # (XA-12; docs/arch/04-alignment.md §14.1).
        decode_matrix = await asyncio.to_thread(starred, emissions) if stars_wanted else emissions

        def global_decoder(
            texts: Sequence[str], matrix: Any, bonus: Mapping[int, Any] | None = None
        ) -> Decoder:
            """The decoder a GLOBAL decode of `texts` runs on: torchaudio's kernel, or the vendored graph.

            Rebuilt per text list because a graph's states are target POSITIONS and the never-sung rule
            changes the texts under it. A repair window is never given one: its targets are a different
            sequence over a slice (docs/arch/04-alignment.md §3.2).
            """
            if not vendored_arm:
                return forced_align_decoder
            stars: tuple[int, ...] = ()
            if star_b_arm:
                flat = char_targets(
                    texts, matrix, separate_lines=separate_lines, stars=True, units=unit_rules
                )
                stars = _star_positions(flat, matrix)
            if not stars and not bonus:
                return viterbi.decoder()
            graph = viterbi.Graph(stars=stars, star_penalty=STAR_PENALTY_NATS, bonus=dict(bonus or {}))
            # THE TRAIL'S ONLY ACCOUNT OF A NON-EMPTY GRAPH, and `_graph_why` reports the empty one as
            # torchaudio's own path, so without this an armed decode reads exactly like the control.
            # Said once per shape: two decodes of the same graph are one fact about this attempt.
            built = _built_why(graph)
            if built not in decode_note:
                decode_note.append(built)
            return viterbi.decoder(graph)

        try:
            generated = await self._floored(
                req,
                generate,
                adlibs.lead_texts,
                decode_matrix,
                decoder=global_decoder(adlibs.lead_texts, decode_matrix),
                language=req.language,
                separate_lines=separate_lines,
                stars=stars_wanted,
                units=unit_rules,
            )
        except InfraFault:
            raise  # a model / kernel / device / audio fault fails the JOB, not this attempt (XA-17)
        except Exception as exc:  # noqa: BLE001 - the decode refused THIS text: one attempt failing
            await decline(f"decode failed: {type(exc).__name__}: {exc}")
            return None
        # Identity unless the `adlibs` arm took something out, and then every published word goes back in its
        # own line. Here and not later, so everything after this point reads the FULL document.
        generated = parts.restored(generated, adlibs, until=req.audio.duration_sec)
        if not generated.lines:
            await decline("no line in this text carries an alignable character")
            return None

        # NOT caught: the emission pass has just decoded this same file and no text changes it, so a read that
        # fails here fails every attempt alike (invariant XA-17).
        signal = await asyncio.to_thread(load_audio_mono_16k, target)
        rate = 16000

        def fit_of(gen: Generated) -> activity.ShiftFit:
            return activity.fit_sheet_to_audio(signal, rate, [(ln.start, ln.end) for ln in gen.lines])

        env = activity.envelope(signal, rate)

        def overlap(envelope: np.ndarray | None, start: float, end: float) -> float:
            if envelope is None:
                return 0.0
            first = int(start / activity.HOP_SEC)
            last = max(int(end / activity.HOP_SEC), first + 1)
            window = envelope[max(0, first) : min(last, len(envelope))]
            return float(window.mean()) if len(window) else 0.0

        def env_overlap(start: float, end: float) -> float:
            return overlap(env, start, end)

        # ── claims as evidence ── (read before the never-sung rule, which tests a claimed line on them)
        served = _claims_as_served(req.text.segments if req.text.has_own_timings else ())
        claimed, claim_windows, claim_ends_given = served.starts, served.windows, served.ends_given

        # Read at most once, and only when a claimed line's window is silent on the target (under
        # `m6-mix-spare`): an ffmpeg decode of the whole mix is not free.
        mix_env: list[np.ndarray | None] = []

        async def audible_on_mix(window: tuple[float, float]) -> bool:
            if mix_target == stem_target:
                return False  # no second witness: the target IS the mix, and it was already silent
            if not mix_env:
                try:
                    heard = await asyncio.to_thread(load_audio_mono_16k, mix_target)
                    mix_env.append(activity.envelope(heard, rate))
                except Exception as exc:  # noqa: BLE001 - an unreadable mix cannot testify; the stem's verdict stands
                    log.dropped(f"mix unreadable for {req.job.job_id}; the stem's verdict stands", exc)
                    mix_env.append(None)
            return overlap(mix_env[0], *window) >= _NEVER_SUNG_ENV

        # ── never-sung drop + re-decode (docs/arch/04-alignment.md §4) ──
        # A line that is NOT in the audio does worse than fail: it consumes its neighbours' frames. Three
        # signals, ALL required. Two default-off arms SPARE a candidate instead of binning it, never at its
        # claim's own span, and an unclaimed line keeps the three-signal rule either way (LOG.md, "What
        # brings a SPARED line back").
        experiments = self._cfg.align_experiments
        # THE LEAD TEXTS, not the served ones (identity without the `adlibs` arm): the re-decode after a drop
        # and `_placement_margins` must both see the texts the decode above actually saw.
        line_texts_active = list(adlibs.lead_texts)
        dropped_never_sung: list[str] = []
        # index -> (the line as the target's decode placed it, the witness whose envelope hears its claim:
        # MIX for the mix's under `m6-mix-spare`, WINDOW for the target's own matrix under `m6-window-spare`).
        # Empty by default: every never-sung candidate is binned, as v2 binned it.
        spared: dict[int, tuple[Line, _Source]] = {}

        async def decode_active() -> Generated | None:
            """The global decode of `line_texts_active` as it now stands, or None having DECLINED."""
            try:
                out = await self._floored(
                    req,
                    generate,
                    line_texts_active,
                    decode_matrix,
                    decoder=global_decoder(line_texts_active, decode_matrix),
                    language=req.language,
                    separate_lines=separate_lines,
                    stars=stars_wanted,
                    units=unit_rules,
                )
            except InfraFault:
                raise  # the machinery, not this text (XA-17)
            except Exception as exc:  # noqa: BLE001 - the decode refused THIS text: one attempt failing
                await decline(f"re-decode after drop failed: {type(exc).__name__}: {exc}")
                return None
            out = parts.restored(out, adlibs, until=req.audio.duration_sec)
            if not out.lines:
                await decline("every line graded never-sung; nothing left to publish")
                return None
            return out

        #: What roadmap item 15's skip arcs left unsung, as the trail names them. A COMPLEMENT and never a
        #: replacement: the arcs run FIRST, on the blind decode, and the three-signal never-sung rule below
        #: then runs on what is left (docs/arch/04-alignment.md §3.2).
        dropped_skip_arcs: list[str] = []
        if skip_arcs_arm:
            said = [" ".join(text.lower().split()) for text in line_texts_active]
            # A REPEAT IS EXEMPT: the arc cannot tell which occurrence
            # is which, so bypassing one is as likely to drop the sung chorus as the unsung one.
            exempt = frozenset(at for at, text in enumerate(said) if text and said.count(text) > 1)
            unsung = await asyncio.to_thread(
                _skipped_lines,
                decode_matrix,
                line_texts_active,
                separate_lines=separate_lines,
                stars=stars_wanted,
                # THE PUBLISHER'S OWN GRAPH: under `star-b` the star states the publishing decode may
                # bypass for free are mandatory targets in any graph that does not price them, and a
                # detector on that trellis names lines about a decode nobody ran.
                star_penalty=STAR_PENALTY_NATS if star_b_arm else None,
                exempt=exempt,
                units=unit_rules,
            )
            for index in sorted(unsung or ()):
                dropped_skip_arcs.append(f"[{index}] {line_texts_active[index][:40]!r}")
                line_texts_active[index] = ""
            # A SEPARATE GRAPH FROM THE ONE THAT PUBLISHES, so the trail has to say the detector read one at
            # all — a run that found nothing is otherwise silent about having looked — and which topology it
            # read it on, the stars being the publisher's.
            decode_note.append(
                f"a detector graph offered a skip arc at "
                f"{viterbi.SKIP_LINE_NATS:g} + {viterbi.SKIP_CHAR_NATS:g} nats/char"
                f"{' over the stars the publisher bypasses' if star_b_arm else ''}, "
                f"{len(exempt)} repeat(s) exempt: {len(dropped_skip_arcs)} line(s) bypassed"
            )
        # Lines stacked under one stamp bin like never-sung lines (docs/arch/04-alignment.md §4).
        if _bin_stacked(claimed, line_texts_active, dropped_never_sung) or dropped_skip_arcs:
            after_arcs = await decode_active()
            if after_arcs is None:
                return None
            generated = after_arcs

        for _round in range(2):
            if len(generated.lines) < 4:
                break  # medians over a couple of lines grade nothing
            song_median_score = median(line.score for line in generated.lines)
            # A LINE THE DECODE NEVER PLACED IS NOT A CANDIDATE (empty without the `adlibs` arm): an ad-lib
            # restored into its host's gap has no placement of its own to ask about, and dropping it would not
            # stick, since `parts.restored` puts it back after the re-decode.
            interpolated = parts.unmeasured_lines(generated)
            never_sung = [
                line
                for line in generated.lines
                if line.index not in interpolated
                and line.score < song_median_score - _NEVER_SUNG_SCORE_GAP
                and env_overlap(*(span := _held_span(line))) < _NEVER_SUNG_ENV
                and len(line.text) / max(span[1] - span[0], 1e-6) < _NEVER_SUNG_RATE
            ]
            if not never_sung:
                break
            for line in never_sung:
                line_texts_active[line.index] = ""
                window = claim_windows.get(line.index)
                if window is not None and env_overlap(*window) >= _NEVER_SUNG_ENV:
                    if "m6-window-spare" in experiments:
                        spared[line.index] = (line, _Source.WINDOW)
                    else:
                        dropped_never_sung.append(f"[{line.index}] {line.text[:40]!r}")
                elif "m6-mix-spare" in experiments and window is not None and await audible_on_mix(window):
                    spared[line.index] = (line, _Source.MIX)
                else:
                    dropped_never_sung.append(f"[{line.index}] {line.text[:40]!r}")
            after_drop = await decode_active()
            if after_drop is None:
                return None
            generated = after_drop

        # Gate the BLIND series, once, before any repair: an unrelated sheet cannot be forced into the right
        # shape by the audio, so its blind envelope fit is what refuses. Re-gating the REPAIRED series
        # punished repairs that used MORE evidence, declining two songs whose timings were correct.
        blind_fit = fit = await asyncio.to_thread(fit_of, generated)
        # The blind decode itself, kept for `_clamped`: one monotone Viterbi over the whole song, so its lines
        # are in order between any two of their own neighbours — what a refused repair falls back to.
        blind_decode = generated
        #: Where the CLAIM-FREE decode put each line, and how long it took: the only span measured with no
        #: window around it, which is why the repair windows below are widened to hold it.
        blind_spans: dict[int, tuple[float, float]] = {
            line.index: (line.start, line.end) for line in blind_decode.lines
        }
        blind_spans.update({index: (line.start, line.end) for index, (line, _witness) in spared.items()})

        # ── HOW AMBIGUOUS EACH PLACEMENT WAS (`domain/lyrics/margin.py`; docs/arch/04-alignment.md §6) ──
        # Read on the BLIND decode's trellis and nowhere else (XA-02), here because the margins must describe
        # the decode whose texts `line_texts_active` are. OFF THE EVENT LOOP, being two Viterbi passes over
        # the whole matrix. THE FLOOR COMES OFF THIS BUNDLE'S CALIBRATION ROW (XA-06), so None ABSTAINS.
        margin_nats = lexical.margin_floor(lexical.calibration(emissions, bundle_language))
        placement = await self._placement_of(
            decode_matrix,
            line_texts_active,
            margin_nats=margin_nats,
            star_b_arm=star_b_arm,
            already_low=unvouched is not None or doubted,
            separate_lines=separate_lines,
            stars=stars_wanted,
            units=unit_rules,
        )

        # ── THE CLAIM CLOCK (docs/arch/04-alignment.md §7) ──
        # ONE rebinding of `claimed` / `claim_windows`, before the first `reconcile`, so every consumer after
        # it asks about the instant the AUDIO has (XA-04). AFTER the never-sung rule, because the
        # decode-median candidate is measured on the BLIND DECODE and a never-sung line drags its
        # neighbours by seconds.
        claim_clock, claim_lag = await _global_claim_clock(
            env, generated.lines, claimed, claim_windows, piecewise="claimmap-piecewise" in experiments
        )
        # THE RAW CLAIMS STAY, for the trail and for anything that must describe the SHEET rather than the
        # audio: the map's own offset is a fact about the claim, and it reaches the trail through
        # `claim_clock.why` in the verdict note below.
        claimed_as_given, windows_as_given = claimed, claim_windows
        if claim_clock.applied:
            claimed = claim_clock.starts(claimed_as_given)
            claim_windows = claim_clock.windows(windows_as_given)

        # THE BLIND VERDICT: our claim-free decode against the claims, before any repair, and the only one
        # GRADING reads (XA-03) — a line re-decoded inside its claim window lands on the claim by
        # construction, so a re-reconcile counts the claim agreeing with itself.
        blind_verdict = verdict = (
            rc.reconcile(generated.lines, claimed)
            if claimed
            else rc.Reconciliation(verdict=rc.NO_CLAIMS, why="text arrived untimed")
        )
        # `l1-blind-median` (default-off): the adoption test's reference is the BLIND decode's median rather
        # than the series as repaired so far (LOG.md, "The L1 arms").
        blind_median = median(line.score for line in blind_decode.lines)
        #: Seconds a DECODED end sits from its cue's own end, over the lines whose OPENINGS the blind decode
        #: agrees with (XA-03); None under `rc.MIN_FITTED_PAIRS` of them, which is what a displaced sheet has.
        #: The scale `skipped_opening` reads an end against: LOG.md, "W8a: the late half of the band".
        agreeing_end_gaps = [
            line.end - claim_windows[line.index][1]
            for line in blind_decode.lines
            if line.index in claim_ends_given
            and line.index in claim_windows
            and abs(line.start - claim_windows[line.index][0]) <= rc.AGREE_TOLERANCE_SEC
        ]
        end_bias = median(agreeing_end_gaps) if len(agreeing_end_gaps) >= rc.MIN_FITTED_PAIRS else None
        #: The envelope's lag for this sheet, or None when it could not READ the sheet at all (under
        #: `claimmap.MIN_ENVELOPE_CORRELATION`). `reconcile.off_sheet`'s second witness, read in the step.
        sheet_lag = (
            claim_lag.seconds
            if claim_lag is not None and claim_lag.correlation >= claimmap.MIN_ENVELOPE_CORRELATION
            else None
        )
        #: Does the AUDIO say this whole sheet is displaced, so none of its onsets is a measurement a repair
        #: may take? A CONVICTION, so abstention is not displacement and this is False under the floor.
        sheet_displaced = sheet_lag is not None and abs(sheet_lag) > rc.AGREE_TOLERANCE_SEC
        #: Does the audio ABSOLVE the sheet — the singing is where these cues put it? The two are not each
        #: other's negation, an unreadable envelope being neither, and that third state is why a GRADE and a
        #: REPAIR must read different ones of them: docs/arch/04-alignment.md §4 carries the truth table.
        sheet_settled = sheet_lag is not None and not sheet_displaced
        adoption_medians: list[str] = []
        #: Lines whose repair `adopt_where_unheard` dropped because the claim span could not hold them: the
        #: trail says so, since "no repair" and "no repair needed" read alike otherwise. Empty unless the
        #: default-off arm `m5-adopt-floor` is on.
        truncated: list[int] = []
        #: Lines `adopt_where_unheard` would have adopted, on a sheet the claim clock DECLINED to map and
        #: the blind decode relates nothing to. They keep the window re-decode's timing; the trail says so.
        unmapped: list[int] = []
        # Where each line's CURRENT timing came from; every stage below that replaces a line says so here.
        # Grading reads it (invariant XA-02), the `l1-mix-kept` arm reads it, and so does the trail.
        provenance: dict[int, _Source] = {line.index: _Source.BLIND for line in generated.lines}

        repairs: list[str] = []
        if dropped_skip_arcs:
            repairs.append(f"skip arcs left unsung: {', '.join(dropped_skip_arcs)}")
        if dropped_never_sung:
            repairs.append(f"dropped never-sung: {', '.join(dropped_never_sung)}")
        if spared:
            repairs.append(
                f"spared {len(spared)} never-sung candidates for the witness their claim windows sound on: "
                + ", ".join(
                    f"[{i}] {line.text[:40]!r} on the {'mix' if witness == _Source.MIX else target_name}"
                    for i, (line, witness) in sorted(spared.items())
                )
            )
        #: The spared lines a witness HEARD and put back. They never STEER the ladder (XA-02), so a spare
        #: moves only the lines it returns; letting them steer was measured and bought nothing.
        returned: set[int] = set()
        #: Re-openings refused for the SIZE of the move: a merged or mistimed cue whose onset is further back
        #: than the band this rule exists for. On the trail, "refused" and "never considered" reading alike.
        oversized: list[int] = []

        redecode = partial(
            self._redecode, req, separate_lines=separate_lines, units=unit_rules, repairs=repairs
        )

        repaired_all: set[int] = set()
        #: Lines whose re-decode opened past its claim over singing, so only the opening moved back.
        reopened_all: set[int] = set()

        # The ladder's reads of the claim windows (`align_geometry._Ladder`), over the containers above.
        ladder = _Ladder(
            claimed=claimed,
            claim_windows=claim_windows,
            claim_ends_given=claim_ends_given,
            blind_spans=blind_spans,
            blind_decode=blind_decode,
            blind_verdict=blind_verdict,
            blind_median=blind_median,
            claim_clock=claim_clock,
            claim_lag=claim_lag,
            end_bias=end_bias,
            sheet_settled=sheet_settled,
            emissions=emissions,
            units=unit_rules,
            experiments=experiments,
            provenance=provenance,
            returned=returned,
            oversized=oversized,
            repaired_all=repaired_all,
            adoption_medians=adoption_medians,
            truncated=truncated,
            unmapped=unmapped,
        )
        steer, claim_run, heard = ladder.steer, ladder.claim_run, ladder.heard
        record, mix_kept = ladder.record, ladder.mix_kept

        # REPAIR ORDER: evidence-first, then reconcile-driven (docs/arch/04-alignment.md §4). R3 and R4 need
        # no reconcile verdict, so running them first lets the verdict PROMOTE when they succeed.

        async def decode_primed(matrix: Any, bonus: Mapping[int, Any]) -> Generated | None:
            """The primed global decode, or None having KEPT what the ladder's input already was: a prior
            that cannot be decoded is a reason to drop the arm, never to decline a measured document."""
            try:
                out = await asyncio.to_thread(
                    generate,
                    line_texts_active,
                    matrix,
                    decoder=global_decoder(line_texts_active, matrix, bonus),
                    language=req.language,
                    separate_lines=separate_lines,
                    stars=stars_wanted,
                    units=unit_rules,
                )
            except InfraFault:
                raise  # the machinery, not this text (XA-17)
            except Exception as exc:  # noqa: BLE001 - see the docstring
                decode_note.append(f"the primed re-decode raised {type(exc).__name__} and was dropped")
                return None
            out = parts.restored(out, adlibs, until=req.audio.duration_sec)
            if not out.lines:
                decode_note.append("the primed re-decode placed no line and was dropped")
                return None
            return out

        # ── ROADMAP ITEM 14: THE PRIMED RE-DECODE (`claim-priors`, `claim-fusion`, `priors-decide`) ──
        # AFTER the clock, since a prior centred on a RAW claim is centred on the sheet's own offset (XA-04),
        # and after the BLIND verdict, which grading reads and which must stay claim-free (XA-03). This is the
        # only decode in the step a claim reaches, and under `priors-decide` it stands in for the ladder
        # (docs/arch/04-alignment.md §3.2).
        if (priors_arm or fusion_arm) and claimed:
            evidence: Any = emissions
            if fusion_arm:
                evidence = await self._fused_with_mix(
                    req,
                    emissions,
                    env,
                    claim_windows,
                    mix_target=mix_target,
                    stem_target=stem_target,
                    decode_note=decode_note,
                )
            primed_matrix = await asyncio.to_thread(starred, evidence) if stars_wanted else evidence
            primed_flat = char_targets(
                line_texts_active,
                primed_matrix,
                separate_lines=separate_lines,
                stars=stars_wanted,
                units=unit_rules,
            )
            bonus = (
                prior.onset_bonus(
                    primed_flat.first_char_target,
                    claimed,
                    frames=int(primed_matrix.frames),
                    frame_sec=float(primed_matrix.frame_sec),
                )
                if priors_arm
                else {}
            )
            primed = await decode_primed(primed_matrix, bonus)
            if primed is not None:
                record(_Source.PRIMED, {line.index: line for line in primed.lines})
                generated = primed
                verdict = steer(generated)
                fit = await asyncio.to_thread(fit_of, generated)
                decode_note.append(
                    f"re-decoded all {len(primed.lines)} lines with {len(bonus)} claim onset prior(s)"
                )
                repairs.append(f"primed re-decode replaced all {len(primed.lines)} lines")

        # ── R3: blind repeats, anchored between unique neighbours. With no claim to say WHICH chorus an
        # occurrence is, the unique lines around a repeated block are the best anchors available, so the block
        # is re-decoded jointly in the gap between them, constraining the misbinding to that gap.
        # THE BLIND VERDICT AND NOT `verdict` (XA-03), which the primed arms have re-read on a claim-primed
        # document: `line_confidence`'s ANCHORED branch grades R3's output on BLIND corroboration, so a
        # claim-contaminated input set would grade those lines against a precondition that no longer held.
        corroborated_now = {j.index for j in blind_verdict.lines if j.corroborated}
        normalized = [" ".join(text.lower().split()) for text in line_texts]
        repeats = {i for i, text in enumerate(normalized) if text and normalized.count(text) > 1}
        blind = {
            ln.index for ln in generated.lines if ln.index in repeats and ln.index not in corroborated_now
        }
        if blind and not deciding_arm:
            runs = _anchored_runs(generated.lines, blind, req.audio.duration_sec)
            repaired = await redecode("R3", runs, matrix=emissions)
            if repaired:
                record(_Source.ANCHORED, repaired)
                generated = _with_lines(generated, repaired)
                if claimed:
                    verdict = steer(generated)
                fit = await asyncio.to_thread(fit_of, generated)
                repairs.append(f"re-decoded {len(repaired)} repeated lines between unique anchors")

        # ── `m6-window-spare` (default OFF): a never-sung candidate whose claim window the TARGET sounds in
        # is re-decoded there and comes back only if that decode HEARD it, never as the claim's own span.
        heard_here = [spared[i][0] for i in sorted(spared) if spared[i][1] == _Source.WINDOW]
        if heard_here:
            decoded = await redecode("never-sung", [claim_run(line) for line in heard_here], matrix=emissions)
            placed = {i: line for i, line in decoded.items() if heard(emissions, line, claim_windows[i])}
            if placed:
                record(_Source.WINDOW, placed)
                returned.update(placed)
                generated = _with_lines(generated, placed)
                fit = await asyncio.to_thread(fit_of, generated)
                repairs.append(
                    f"re-decoded {len(placed)} of {len(heard_here)} spared never-sung lines inside their "
                    f"claim windows on the {target_name}, where it heard them"
                )

        # ── R4: MIX AS A SECOND WITNESS, and under `m6-mix-spare` the home of a claimed line the stem is
        # silent in. Put back only if the mix HEARD it, its envelope being the band as much as a voice.
        if claim_windows and mix_target != stem_target and not deciding_arm:
            stem_invisible = [
                line
                for line in generated.lines
                if line.index in claim_windows
                and env_overlap(claim_windows[line.index][0], claim_windows[line.index][1]) < _NEVER_SUNG_ENV
            ]
            stem_invisible += [line for line, witness in spared.values() if witness == _Source.MIX]
            stem_invisible.sort(key=lambda line: line.index)
            if stem_invisible:
                try:
                    runs = [claim_run(line) for line in stem_invisible]
                    # Only the passes R4's windows read, unless a spared line needs `heard`, whose reference
                    # is the whole song's speech mass: then the full matrix, as before.
                    needs_whole = any(line.index in spared for line in stem_invisible)
                    mix_emissions = await asyncio.to_thread(
                        cli.in_job,
                        partial(
                            aligner.emissions,  # type: ignore[attr-defined]
                            windows=None if needs_whole else [window for _lines, window in runs],
                        ),
                        mix_target,
                        # THE MIX's bundle, the one place `lang-route-mix` can differ from the target's: R4's
                        # witness is the mix by definition, and routing was measured winning only there. Under
                        # the default this resolves to the target's bundle and the matrix is shared.
                        await self._bundle_language(req, on_mix=True),
                    )
                    mix_repaired = await redecode("R4", runs, matrix=mix_emissions)
                except Exception as exc:  # noqa: BLE001 - opportunistic; one attempt fails alone
                    await self._out.state(
                        req.job.job_id,
                        "align-global",
                        0,
                        "mix-witness-declined",
                        f"{type(exc).__name__}: {exc}",
                        None,
                    )
                else:
                    back = {
                        i: line
                        for i, line in mix_repaired.items()
                        if i in spared and heard(mix_emissions, line, claim_windows[i])
                    }
                    mix_repaired = {
                        i: line for i, line in mix_repaired.items() if i not in spared or i in back
                    }
                    if mix_repaired:
                        record(_Source.MIX, mix_repaired)
                        returned.update(back)
                        generated = _with_lines(generated, mix_repaired)
                        if claimed:
                            verdict = steer(generated)
                        fit = await asyncio.to_thread(fit_of, generated)
                        repairs.append(
                            f"re-decoded {len(mix_repaired)} stem-invisible lines against the mix"
                            + (f" ({len(back)} of them spared never-sung lines it heard)" if back else "")
                        )

        # ── R1: the humility repair. UNRELATED only says the two series disagree, and WHICH is wrong is
        # answered by the AUDIO; when the claims win they become the anchors. ON UNRELATED ALONE, never on
        # `rc.TOO_FEW_PAIRS`: this is the widest repair in the step and three disagreeing pairs are not
        # evidence of anything.
        if verdict.verdict == rc.UNRELATED and len(claim_windows) >= rc.MIN_PAIRS and not deciding_arm:
            # OFF THE EVENT LOOP like every other fit in this step: bounded-lag correlation makes it tens of
            # milliseconds on an hour-long recording, and that still stalls the keepalive the reaper reads.
            claim_fit = await asyncio.to_thread(
                activity.fit_shift,
                env,
                activity.expected_envelope(list(claim_windows.values()), len(env)),
            )
            if claim_fit.correlation > fit.correlation + 0.05:
                runs = [
                    claim_run(line)
                    for line in generated.lines
                    if line.index in claim_windows and not mix_kept(line.index) and line.index not in returned
                ]
                repaired, adopted_here, reopened_here = ladder.adopt_where_unheard(
                    "R1", await redecode("R1", runs, matrix=emissions), generated
                )
                reopened_all |= reopened_here
                if repaired:
                    record(_Source.WINDOW, repaired, adopted_here)
                    generated = _with_lines(generated, repaired)
                    verdict = steer(generated)
                    fit = await asyncio.to_thread(fit_of, generated)
                    repairs.append(
                        f"claims fit the audio better (r={claim_fit.correlation:.2f}); "
                        f"re-decoded {len(repaired)} of {len(runs)} lines inside their claim windows"
                    )

        # ── R2: the lines the claims genuinely contradict, which is where a repeat may be bound to the wrong
        # occurrence, so each is re-decoded inside its claim window. Grading still asks the BLIND verdict
        # (XA-03). WHICH LINES is `Reconciliation.disputed`'s to say; a line R4 heard on the mix reads as
        # disputed, so R2's stem decode would adopt the claim over it unless `l1-mix-kept` keeps it.
        disputed_indexes = set(verdict.disputed)
        if disputed_indexes and not deciding_arm:
            disputed_lines = [
                line
                for line in generated.lines
                if line.index in disputed_indexes
                and line.index in claim_windows
                and not mix_kept(line.index)
                and line.index not in returned
            ]
            if disputed_lines:
                repaired, adopted_here, reopened_here = ladder.adopt_where_unheard(
                    "R2",
                    await redecode("R2", [claim_run(line) for line in disputed_lines], matrix=emissions),
                    generated,
                )
                reopened_all |= reopened_here
                if repaired:
                    record(_Source.WINDOW, repaired, adopted_here)
                    generated = _with_lines(generated, repaired)
                    verdict = steer(generated)
                    fit = await asyncio.to_thread(fit_of, generated)
                    repairs.append(
                        f"re-decoded {len(repaired)} of {len(disputed_lines)} disputed lines "
                        "inside their claim windows"
                    )

        # A repair may not introduce what the policy punishes: spans clipped to neighbours. Under the
        # `m2-order-clamp` arm a repair that cannot be fitted between its trusted neighbours IN ORDER is
        # refused instead, its run back on the blind decode. Invariant XA-07.
        reverted: frozenset[int] = frozenset()
        #: Which TRUSTED lines' ends the clamp pulled back onto a repair, and by how much: the one published
        #: timing this worker changes on a line no stage repaired, so it goes on the trail (`_pulls_why`).
        pulled_ends: dict[int, float] = {}
        ordered = "m2-order-clamp" in experiments
        clamp = partial(_clamped, repaired=repaired_all, blind=blind_decode, frame_sec=emissions.frame_sec)
        if ladder.untimed:  # order as `decide` would read it, lost lines in: the same clamp, on trial
            ladder.keep_ordered(clamp(generated, ordered=ordered)[0])
        generated = self._unheard(req, ladder.without_untimed(generated, repairs), repairs, provenance)
        generated = _without_past_end(generated, claimed, req.audio.duration_sec, repairs)
        if repaired_all:
            generated, reverted, pulled_ends = clamp(generated, ordered=ordered)
        if pulled_ends:
            repairs.append(_pulls_why(pulled_ends))
        published_now = {line.index for line in generated.lines}
        if reverted:
            for index in reverted:
                if index in published_now:
                    provenance[index] = _Source.BLIND  # the blind decode's timing is back
                else:
                    provenance.pop(index, None)  # a spared never-sung line: no blind timing to go back to
            fit = await asyncio.to_thread(fit_of, generated)
            repairs.append(
                f"kept the blind decode for {len(reverted)} repaired lines that would not fit in order "
                f"between their trusted neighbours: {', '.join(f'[{i}]' for i in sorted(reverted))}"
            )

        repairs.extend(
            _ladder_why(
                lines=generated.lines,
                spared=spared,
                published_now=published_now,
                claim_windows=claim_windows,
                reopened_all=reopened_all,
                reverted=reverted,
                oversized=oversized,
                provenance=provenance,
                adoption_medians=adoption_medians,
                truncated=truncated,
                unmapped=unmapped,
                claim_lag=claim_lag,
            )
        )

        # ── the ENVELOPE gate, on the REPAIRED series: do these timings describe the actual singing? ──
        # THREE TIERS, timings measured ON this audio having to fit at zero lag, and EITHER FIT PASSES. ON A
        # STEM THE LEXICAL LIFT REPLACES IT wherever it measured the text; NOT FOR A PIN, which a person
        # already answered for — such a pin PUBLISHES, every line `low` (docs/arch/04-alignment.md §5.2;
        # LOG.md, "The envelope gate's three tiers").
        if (
            envelope_gates
            and unvouched is None
            and not (_envelope_passes(blind_fit) or _envelope_passes(fit))
        ):
            why = (
                f"envelope gate refused: blind r={blind_fit.correlation:.2f} @ "
                f"{blind_fit.seconds:+.2f}s, repaired r={fit.correlation:.2f} @ {fit.seconds:+.2f}s"
                + (f"; repairs tried: {'; '.join(repairs)}" if repairs else "")
                # Why the envelope decided: the lift did not measure the text, or this is the mix.
                + f"; {lexical_note}"
            )
            if pin_of(req.job) is None:
                await decline(why)
                # A VERDICT on the text, not a failed attempt: `Refused` ends it, where None would send it on
                # to LINE_SYNC — the wrong-text hole invariant XA-05 exists for.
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

        # ── grading, on the BLIND verdict (XA-02, XA-03; docs/arch/04-alignment.md §6).
        # Only the blind decode is independent of the claims, so a line whose timing a stage replaced is
        # `high` only where the blind decode corroborated its claim AND the repair kept that position.
        corroborated = {j.index for j in blind_verdict.lines if j.corroborated and not claim_clock.compound}
        disputed = {j.index for j in blind_verdict.lines if not j.corroborated}
        published = {line.index: line for line in generated.lines}

        # UNRELATED means the claims disagree with our decode line-for-line and WHICH side is right is
        # unresolved, so no line here can honestly claim `high`; nor under a compound claim clock, whose
        # agreement is a fit to this decode (docs/arch/04-alignment.md §7). `rc.DISAGREE`: grading is where
        # it belongs, never R1.
        claims_disagree = bool(claimed) and (blind_verdict.verdict in rc.DISAGREE or claim_clock.compound)

        # THE COHERENCE CHECK, on the document ABOUT TO PUBLISH against the claims AS SERVED and the activity
        # envelope — its own two witnesses, no truth (docs/arch/04-alignment.md §6.1). `reconcile` fits the
        # claims' common offset out before judging a line, so a uniformly shifted document corroborates line
        # for line and grades `high`; this is the one reading that removes nothing. A DEMOTION only.
        sheet_reading = rc.as_claimed(generated.lines, claimed_as_given, tolerance_sec=rc.AGREE_TOLERANCE_SEC)
        sheet_coherent = rc.off_sheet(
            sheet_reading,
            # THE MAP'S OWN DISPLACEMENT, so the rule can say whether the claims witness anything or merely
            # restate it: a document that published on the MAPPED sheet sits exactly this far from the sheet
            # as served, whatever the audio says (docs/arch/04-alignment.md §6.1).
            clock_lag_sec=(
                median(claim_clock.at(start) - start for start in claimed_as_given.values())
                if claim_clock.applied and claimed_as_given
                else 0.0
            ),
            # The envelope's own floor, spelled as `claimmap.consensus` spells it: under it the fit buys no
            # vote anywhere, and here it abstains rather than demoting on a reading nobody trusts.
            envelope_lag_sec=(
                claim_lag.seconds
                if claim_lag is not None and claim_lag.correlation >= claimmap.MIN_ENVELOPE_CORRELATION
                else None
            ),
        )
        # READ ALWAYS, DEMOTES ONLY BEHIND `band-off-sheet` (default off): the corpus sweep measured one FALSE
        # POSITIVE this conjunction cannot tell from its true one, so the reading goes on the trail and the
        # grade does not move. Which song, which mode and the price of flipping it on: LOG.md, "W8a: what the
        # corpus said about the two band components"; docs/arch/04-alignment.md §14.
        off_sheet = sheet_coherent if "band-off-sheet" in experiments else None

        # THE PLACEMENT-AMBIGUITY DEMOTION (`margin.low_lines`), a DEMOTION only, with THE WHOLE RULE as its
        # control — which is why "no margins" is the one spelling of "do not read the rule". THE NEAR-REPEAT
        # HALF IS NOT GATED ON THE MARGIN'S ABSTENTION, having no emission scale; what stands it down is the
        # control and an already-`low` document, both on the trail.
        repeats_arm = "conf-fuzzy-repeats" in experiments and placement.silence not in (
            "arm",
            "already-low",
        )
        #: NOT `repeats` — that name is R3's EXACT-repeat set above, which `line_confidence` reads for a
        #: different grade entirely. These are the near-but-not-exact ones the arm adds.
        near_repeats = (
            margin.fuzzy_repeats(dict(enumerate(line_texts_active))) if repeats_arm else frozenset()
        )
        ambiguous = (
            frozenset()
            if placement.margins is None or margin_nats is None
            else margin.low_lines(
                placement.margins,
                {line.index: line.score for line in blind_decode.lines},
                min_margin_nats=margin_nats,
            )
        ) | near_repeats

        #: Lines NO word of which any decode placed: an `adlibs` echo tail no repair re-decoded, and every
        #: claim-ADOPTED line. Read off the FINAL document, so a line the ladder re-timed is not in it.
        interpolated_lines = parts.unmeasured_lines(generated)

        line_confidence = _LineGrades(
            unvouched=unvouched,
            doubted=doubted,
            off_sheet=off_sheet,
            interpolated_lines=interpolated_lines,
            provenance=provenance,
            reverted=reverted,
            claimed=claimed,
            blind_verdict=blind_verdict,
            published=published,
            corroborated=corroborated,
            disputed=disputed,
            claims_disagree=claims_disagree,
            ambiguous=ambiguous,
            repeats=repeats,
        ).line_confidence

        # ── LEAD WORDS, kept inside their lines (`domain/lyrics/lead.py`; docs/arch/04-alignment.md §10.1) ──
        # A CLAIM-LESS decode only, where no claim window bounds a line and the global decode strands a first
        # word in the silence before its line (#6014). ON A STEM ONLY, the voiced spans being a stem's
        # silence. Before the end post-pass, so a moved word's end is then held from where it now sits.
        # `lead-raw` is the CONTROL. Any other verdict leaves the document untouched and the trail unchanged.
        lead_note = ""
        raw_starts: list[float] = []
        if blind_verdict.verdict == rc.NO_CLAIMS:
            if "lead-raw" in experiments:
                lead_note = "lead words: the raw decode's (lead-raw)"
            elif not on_stem:
                lead_note = "lead words: the raw decode's (no vocals stem)"
            else:
                voiced = activity.voiced_spans(signal, rate)
                kept = lead.keep_leads(generated, voiced, env.tolist(), activity.HOP_SEC)
                moved = lead.moved_leads(generated, kept)
                lead_note = (
                    f"lead words: moved {len(moved)} of {len(generated.lines)} into their lines, median "
                    f"+{moved[len(moved) // 2]:.2f}s, worst +{moved[-1]:.2f}s"
                    if moved
                    else f"lead words: none of {len(generated.lines)} stranded"
                )
                generated = kept
            # Then a start on a borrowed tail (`tail.py`, #6069), off the same stem envelope, so the moved
            # words' ends are held below. `onset-tail-off` is the CONTROL.
            raw_starts = [line.start for line in generated.lines]
            if on_stem and "onset-tail-off" not in experiments:
                tails = tail.keep_tails(generated, env.tolist(), activity.HOP_SEC)
                shifts = tail.moved_tails(generated, tails)
                worst = f", worst +{shifts[-1]:.2f}s" if shifts else ""
                lead_note += f"; tails: moved {len(shifts)}{worst}"
                generated = tails

        # ── word ENDS, held through the singing (`domain/lyrics/ends.py`; docs/arch/04-alignment.md §10) ──
        # Walked forward while the target's envelope still calls it singing, and STARTS NEVER MOVE (XA-01).
        # ON A STEM ONLY, `ends.ACTIVE_LEVEL` being no test at all on a mix. HERE AND NOT INSIDE `generate`,
        # which is why it is a post-pass: the gate above, the never-sung rule, the blind envelope fit and R4
        # all read `Line.end`. `ends-raw` is the CONTROL.
        held = (
            generated
            if "ends-raw" in experiments or not on_stem
            else ends.extend_ends(
                generated,
                # numpy stays on this side of the seam (`domain/` is pure): frame levels cross as a list.
                env.tolist(),
                activity.HOP_SEC,
                tile="ends-tile" in experiments,
            )
        )
        ends_note = _ends_why(generated, held, experiments, on_stem=on_stem)
        generated = held

        # All-vocalise blocks (#6096, #6100), then quiet leads (#6101): claim-less decodes on a stem only.
        if blind_verdict.verdict == rc.NO_CLAIMS and on_stem:
            generated, after_note = align_envelope.after_ends(
                generated, env.tolist(), activity.HOP_SEC, experiments, raw_starts
            )
            lead_note += after_note

        doc = generated.as_doc()
        amll_note = ""
        lines_json = doc.get("lines")
        if isinstance(lines_json, list):
            for line, rendered in zip(generated.lines, lines_json, strict=True):
                rendered["confidence"] = line_confidence(line.index)
                # Each bracketed group as its own entry, the line itself untouched (`backing`;
                # docs/arch/04-alignment.md §11.3). Off the final words: a re-timed group has its new times.
                if found := backing.entries(line):
                    rendered["backing"] = found
                # The sheet's own singer tag (`clean.py`'s `M:` / `F:` / `D:` or `<v Name>`), as it wrote it.
                if isinstance(voice := req.text.segments[line.index].get("voice"), str):
                    rendered["voice"] = voice
            # A word-timed TTML's backing, on the lines it matches and the lead never touched; any miss keeps
            # the entries above (docs/arch/04-alignment.md §11.3).
            source = await _source_backing(self._a.amll, req.job, generated.lines)
            for position, found in source.backing.items():
                lines_json[position]["backing"] = found
            for position, voice in source.voice.items():
                lines_json[position].setdefault("voice", voice)
            amll_note = source.note

        # NO residual is fed to `measure`: reconcile's fitted offset describes THE CLAIM, so a residual would
        # let `decide` offer RESHIFT, a knob this engine never used. `claims_related` IS fed, and off THE LAST
        # RECONCILE, NOT THE BLIND ONE — the opposite choice from grading's, this asking whether the document
        # ABOUT TO PUBLISH tells the sheet's story. UNRELATED alone (LOG.md, "`claims_related`").
        report = measure.measure(
            doc,
            duration_sec=req.audio.duration_sec,
            engine=Engine.GLOBAL,
            claims_related=(
                None
                if verdict.verdict in (rc.NO_CLAIMS, rc.TOO_FEW_PAIRS)
                else verdict.verdict != rc.UNRELATED
            ),
        )
        if report.words == 0:
            await decline("generated document measured zero timed words")
            return None
        if report.out_of_order:
            # EXPECTED on the default clamp, which still publishes backwards word starts on the shapes
            # `test_repair_order` pins; the `m2-order-clamp` arm refuses any repair it cannot order. It goes
            # on the trail WITH its lines, a count alone not saying which (XA-07, XA-08).
            await self._out.state(
                req.job.job_id,
                "align-global",
                0,
                "out-of-order",
                _backwards_why(
                    doc, index_of=[line.index for line in generated.lines], repaired=repaired_all - reverted
                ),
                None,
            )

        graded_high = sum(1 for line in generated.lines if line_confidence(line.index) == "high")
        confidence = (
            "low"
            # A document whose every line is off its sheet by one coherent lag is a TIMING failure, which is
            # this axis (XA-14) — not a doubt about the words, which is `vouched`'s.
            if unvouched is not None or off_sheet is not None
            else "medium"
            if doubted
            else "high"
            if graded_high >= 0.7 * len(generated.lines)
            else "medium"
        )
        # `vouched` is the WORDS' axis and `confidence` the TIMINGS' (XA-14), so core can rank a doubt-band
        # document under a text a wrong-text gate passed — which `confidence` alone cannot say.
        timed = await self._write(
            req,
            doc,
            TIMING_WORD,
            confidence,
            report=report,
            vouched=words_measured and not (words_doubted or unvouched is not None),
        )
        # The EVIDENCE on the trail, not just the verdict: this is what makes a wrong-lyrics report debuggable
        # from the audit page. Awaited, since fire-and-forget would drop it on a closed socket.
        await self._out.state(
            req.job.job_id,
            "align-global",
            0,
            # The BLIND verdict: the one grading read. The ladder's last re-reconcile follows it, labelled as
            # what it is, so a verdict the repairs MOVED stays legible.
            blind_verdict.verdict,
            # FIRST, because every threshold in this note is read off THIS bundle's calibration row and a
            # reader comparing two jobs needs to know they are the same bundle before comparing anything else.
            f"{_bundle_why(emissions)}; "
            f"envelope r={blind_fit.correlation:.2f} (blind), r={fit.correlation:.2f} (repaired)"
            f"{'' if envelope_gates else ', not gating: the lift is'}; {lexical_note}; "
            f"{blind_verdict.why}; "
            # THE CLAIM CLOCK BESIDE THE VERDICT IT DECIDED, the verdict's own offset now being the RESIDUAL
            # left after the map. Printed whether or not it applied, "the map lost the vote" being an answer
            # a wrong-sync report needs just as much.
            + (f"{claim_clock.why}; " if claimed else "")
            # THE DISTANCE FROM THE SHEET THE VIEWER HOLDS, printed whether or not it demoted: every other
            # clause reads a residual with the claims' common offset already fitted out, so without this one
            # nothing on the trail of a coherently shifted document names how far it moved.
            + (
                f"{_sheet_why(sheet_reading, sheet_coherent, demoted=off_sheet is not None)}; "
                if claimed
                else ""
            )
            + (
                f"after repairs {verdict.verdict}, {verdict.agreement:.0%} of {verdict.pairs} lines agree "
                "(steers the repairs, never the grade); "
                if verdict is not blind_verdict
                else ""
            )
            + (f"{'; '.join(repairs)}; " if repairs else "")
            + f"{_sources_why(provenance, [line.index for line in generated.lines])}; "
            # WHY THE LINES ARE GRADED AS THEY ARE, beside the provenance: an "out of sync" report on a
            # document whose lines are all `low` is answered by the margins, and a document that publishes
            # `high` lines is only defensible with them printed.
            + f"{_margin_why(placement, ambiguous, len(generated.lines), floor=margin_nats)}; "
            # ONLY UNDER THE ARM, like the three clauses below: a clause saying "no near-repeat demotion" on
            # every production note would be noise. Under the arm it is MANDATORY — an arm that acted and an
            # arm that was stood down must not read alike.
            + (
                f"{_repeats_why(near_repeats, applied=repeats_arm, silence=placement.silence)}; "
                if "conf-fuzzy-repeats" in experiments
                else ""
            )
            # ONLY UNDER THE ARM: the default's token stream is what every other clause already describes.
            + (
                f"{_linesep_why(separator_of(emissions), named=separator_named(emissions))}; "
                if separate_lines
                else ""
            )
            # ONLY UNDER A UNIT ARM, and then ALWAYS: a run whose words are per-hanzi and one whose words are
            # whole lines publish different documents off the same text (docs/arch/04-alignment.md §9.1).
            + (
                f"{_units_why(unit_rules, req.language, experiments)}; "
                if unit_rules.name != "plain" or units.unhonoured(req.language, experiments)
                else ""
            )
            # ONLY UNDER THE ARM — and under it ALWAYS, so an arm that acted and an arm that went inert on a
            # matrix with no star column cannot read alike.
            + (f"{_star_why(star_of(decode_matrix))}; " if stars_wanted else "")
            # `claim-fusion` changes the EVIDENCE and not the decoder, so it owns no graph — and still has
            # to report, or a run that fused the mix into a third of the song reads like one that did not.
            + (f"{_graph_why(decode_note, vendored=vendored_arm)}; " if vendored_arm or fusion_arm else "")
            # ONLY UNDER THE ARM — and under it ALWAYS, including when neither rule fired: an arm that found
            # no ad-lib and an arm that was never set must not read alike.
            + (f"{adlibs.why()}; " if "adlibs" in experiments else "")
            # LAST of the evidence clauses because it is the last thing that touched a timing, and it is about
            # ENDS where every clause before it is about a line's placement.
            + (f"{lead_note}; " if lead_note else "")
            + f"{ends_note}; "
            # Whenever a lookup ran: which TTML gave the backing, at what offset, and which were refused.
            + (f"{amll_note}; " if amll_note else "")
            + f"{graded_high}/{len(generated.lines)} lines high",
            None,
        )
        return timed

    async def diarize(self, job: JobRef, audio: AudioRef, doc: TimedDoc) -> TimedDoc:
        """Attach a duet `part` to each line (`attribute`), REWRITING the published document on disk, which
        is the file the TV reads. Optional throughout (docs/arch/04-alignment.md §11.1)."""
        if self._a.diarizer is None:
            return doc
        # The stem when there is one: diarization on a full mix attributes the band as a speaker.
        target = audio.vocals_path or audio.path
        try:
            turns = await asyncio.to_thread(cli.in_job, self._a.diarizer.diarize, target)
        except Exception as failed:  # noqa: BLE001 - a diarizer that cannot answer must not fail a job
            # Said, so "no duet parts" is never mistaken for "one voice" (#4618).
            print(f"[worker] WARNING: diarization skipped for {job.job_id}: {failed!r}", flush=True)
            return doc
        heard = replace(doc, voices=attribute.speaker_count(turns), parts=0)
        if not turns:
            return heard
        absolute = os.path.join(job.media_dir, doc.ref)
        try:
            with open(absolute, encoding="utf-8") as handle:
                loaded = json.load(handle)
            annotated = attribute.attribute(loaded, list(turns))
            if annotated is loaded:
                return heard  # nothing trustworthy to add: one voice, or not a confident duet (`attribute`)
            write_json_atomically(absolute, annotated)
        except (OSError, ValueError):
            return heard  # the document on disk is already correct without parts
        return replace(heard, parts=attribute.part_count(annotated))

    # ── publication ──────────────────────────────────────────────────────────────────────────────

    async def publish(self, job: JobRef, doc: TimedDoc | None, *, placing: Sequence[TimedDoc] = ()) -> str:
        """THE GUARDED STEP. Re-asserts ownership before making anything visible — here and not only at
        reconnect (docs/arch/05-worker.md §7.1).

        The attempts are PLACED after the check, through a replace. An ordinary job places every document it
        wrote; a PINNED job only its accepted attempt, at the pinned ref (XA-13).
        """
        if not await self._out.confirm_ownership(job.job_id):
            raise NotOurJob(self._out.explain_ownership(job.job_id))
        # Nothing before this point was externally visible, so there is nothing to undo.
        pin = pin_of(job)
        if pin is not None and pin.refused is not None:
            return ""  # a refused pin times nothing and places nothing (`_acquire_pinned`)
        staged = [doc] if pin is not None and doc is not None else list(placing)
        if doc is not None and pin is None and all(d.ref != doc.ref for d in staged):
            staged.append(doc)  # the published document is placed whether or not the caller listed it
        for attempt in staged:
            # A PINNED re-time becomes visible HERE and only here: the accepted attempt moves from job
            # scratch to the ref core pinned, which its merge then overwrites in place.
            target = store_ref(job, attempt.ref)
            await asyncio.to_thread(_place, job.media_dir, attempt.ref, target)
            if self._store is not None:
                await self._store.placed(target)
        return store_ref(job, doc.ref) if doc is not None else ""


async def _source_backing(
    lookup: Callable[[str, str], list[str]] | None, job: JobRef, lines: Sequence[Line]
) -> backing.Attached:
    """The song's TTML backing (`backing.from_source`); nothing on any miss or fault, keeping phase 1's."""
    artist, track = job.param_str("artist"), job.param_str("track")
    if lookup is None or not artist or not track:
        return backing.Attached()
    try:
        documents = await asyncio.to_thread(lookup, artist, track)
        return backing.from_source(lines, [ttml.parse(document) for document in documents])
    except Exception as exc:  # noqa: BLE001 - backing is an add-on: a fault in it must not fail the lead
        log.dropped("amll backing", exc)
        return backing.Attached(note=f"amll: dropped ({type(exc).__name__})")


def now_ms() -> int:
    """Wall clock, isolated in a step layer. A workflow body must never call this — DBOS replays it."""
    return int(time.time() * 1000)
