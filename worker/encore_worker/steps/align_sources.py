"""The align step's acquisition: the audio, and every text it can time — captions, provider sheets, the
pinned text and the ASR transcript (docs/arch/05-worker.md §1.1, §6; docs/arch/04-alignment.md §9).
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import Sequence

from encore_worker.adapters import cli, ports
from encore_worker.artifacts import keys
from encore_worker.domain.document import Segment
from encore_worker.domain.lyrics import language, presplit
from encore_worker.domain.lyrics.clean import clean_segments
from encore_worker.domain.lyrics.policy import Tier, normalised_words
from encore_worker.host import log
from encore_worker.host.config import ASR_MODELS
from encore_worker.protocol.vocabulary import Stage
from encore_worker.steps import lyrics_prefetch
from encore_worker.steps.align_core import StepCore, progress_sink
from encore_worker.steps.align_text import (
    _MANUAL_LABEL,
    _Permanent,
    _pinned_label,
    _provider_label,
    _stored_lines,
    _timing_of,
    seeded,
)
from encore_worker.steps.api import as_segments, asr_model_of, pin_of
from encore_worker.steps.records import (
    TIMING_LINE,
    TIMING_WORD,
    AudioRef,
    JobRef,
    TextRef,
    tier_of_label,
)


class TextSources(StepCore):
    """Acquisition: the bytes, and each text tier's candidates."""

    # ── acquisition ──────────────────────────────────────────────────────────────────────────────

    async def acquire_audio(
        self, job: JobRef, *, report_download: bool = False, with_captions: bool = False
    ) -> AudioRef:
        """The bytes and their duration. Raises when the source is unreachable — nothing substitutes.

        A LOCAL source is already on disk, decided from the DECLARED fetcher rather than by sniffing the URI.
        `report_download` and `with_captions` are the FETCH job's alone: inside a stems or align job a
        download percentage would drag that job's bar back to the download's.
        """
        local = job.param_str("fetcher") == "local"
        path = job.source_uri or ""
        remote = job.param_str("remoteUri")
        if local:
            found = self._local_source(job)
            if found is not None:
                path = found
            elif remote is None:
                # Named explicitly: "the volume is mounted elsewhere" and "the file is gone" look identical
                # several stages later inside ffmpeg.
                raise _Permanent(
                    f"local source {job.source_uri!r} resolves to {self._local_path(job)!r}, which is not "
                    f"a file — check this worker's media volume (currently {job.media_dir!r}) matches the "
                    "core's"
                )
            else:
                # The fetched original is on core's volume, not this one (a second machine): the watch URL.
                local, path = False, remote
        if not local:
            if self._a.fetcher is None:
                raise _Permanent("this worker has no audio fetcher, so it cannot acquire a remote source")
            sink = progress_sink(self._out, job.job_id, Stage.DOWNLOADING) if report_download else None
            path = await asyncio.to_thread(
                self._a.fetcher.fetch, path, self._work(job), on_progress=sink, with_captions=with_captions
            )

        duration = 0.0
        if self._a.probe is not None:
            duration = await asyncio.to_thread(self._a.probe.duration_sec, path)
        return AudioRef(path=path, duration_sec=duration, vocals_path=self._vocals_of(job))

    def _vocals_of(self, job: JobRef) -> str | None:
        """The stem a previous stems job published, if it is actually on disk.

        CHECKED rather than assumed — a refused publish leaves the ref recorded and the file absent. Core
        sends the song's `vocalsRef` (a re-separation's stems are tagged); a core from before that sends
        none, so it FALLS BACK TO THE CONVENTIONAL KEY, in each known extension (docs/arch/05-worker.md §4).
        """
        named = job.param_str("vocalsRef")
        candidates = (
            [named]
            if named is not None
            else [keys.vocals_key(job.media_id, ext) for ext in keys.KNOWN_STEM_EXTS]
        )
        for ref in candidates:
            path = os.path.join(job.media_dir, ref)
            if os.path.isfile(path):
                return path
        return None

    def _local_path(self, job: JobRef) -> str:
        """Where a LOCAL source_uri (a store ref, relative to this worker's media volume) points."""
        path = job.source_uri or ""
        return os.path.join(job.media_dir, path) if path and not os.path.isabs(path) else path

    def _local_source(self, job: JobRef) -> str | None:
        """A LOCAL source's file, or None. A kept original (with `remoteUri`) must be its fetched size too."""
        path = self._local_path(job)
        if not os.path.isfile(path):
            return None
        if job.param_str("remoteUri") is None:
            return path
        size = job.params.get("originalBytes")
        return path if isinstance(size, int) and size > 0 and os.path.getsize(path) == size else None

    async def fetch_captions(self, job: JobRef, *, automatic: bool) -> TextRef | None:
        """The upload's caption track. A miss is the common case and must not raise.

        A kept original's tracks come from the store, never yt-dlp (docs/SERVER.md, "downloaded once")."""
        kind = "auto-captions" if automatic else "captions"
        source = job.source_uri
        remote = job.param_str("remoteUri")
        # `remoteUri` marks a KEPT original; a library file (local, no URL) has no upload to ask (#1160).
        if job.param_str("fetcher") == "local":
            if remote is not None and self._local_source(job) is not None:
                cues = await asyncio.to_thread(self._kept_captions, job, kind)
                return self._caption_ref(job, cues, automatic=automatic)
            source = remote
        if self._a.captions is None or not source:
            return None
        try:
            cues = await asyncio.to_thread(
                self._a.captions.fetch, source, self._work(job, kind), automatic=automatic
            )
        except Exception as exc:  # noqa: BLE001 - no track / no yt-dlp / no network are all the same miss
            log.dropped(f"no {kind} captions for {job.job_id}", exc)
            return None
        return self._caption_ref(job, cues, automatic=automatic)

    def _kept_captions(self, job: JobRef, kind: str) -> Sequence[Segment]:
        """The track of `kind` the fetch job kept in the store, as cues; empty when it kept none."""
        for ext in keys.KNOWN_CAPTION_EXTS:
            path = os.path.join(job.media_dir, keys.raw_caption_key(job.media_id, kind, ext))
            if os.path.isfile(path):
                with open(path, encoding="utf-8", errors="replace") as handle:
                    return cli.parse_vtt(handle.read(), authored=kind == "captions")
        return ()

    def _caption_ref(self, job: JobRef, cues: Sequence[Segment], *, automatic: bool) -> TextRef | None:
        if not cues:
            return None
        return TextRef(
            # A machine track is evidence of what is audible, never a claim about the words, so it wears the
            # MACHINE tier and can only publish once every candidate and ASR is spent.
            tier=Tier.MACHINE if automatic else Tier.CANDIDATE,
            label=f"captions:{'machine' if automatic else 'authored'}",
            segments=as_segments(cues),
            # LINE-TIMED EVEN WHEN THE CUES CARRY WORD CLAIMS, which is a decision rather than an oversight
            # (docs/arch/05-worker.md §6.1, rule 4). The provider path derives its label from the payload.
            timing=TIMING_LINE,
            # DETECTED FROM THE CUES. A track's own `lang` attribute names the TRACK, and YouTube's
            # machine-translated tracks are published under the TARGET language while carrying the source's
            # words — so the label would say `en` of a track whose text is Japanese.
            language=self._detect(cues, job=job).language,
        )

    async def fetch_provider_lyrics(self, job: JobRef, audio: AudioRef) -> list[TextRef]:
        """A lyrics sheet by metadata from EVERY provider that has one.

        Requires BOTH artist and track, a lookup on a guessed title returning another song's words. EVERY
        PROVIDER IS A CANDIDATE because two independent sheets agreeing is the strongest text-side signal
        there is, THE SAME SHEET TWICE IS ONE candidate (deduplicated on the NORMALISED words), and A PROVIDER
        THAT RAISES DOES NOT STOP THE CHAIN. What the pool is worth: README, the pool gate.
        """
        artist, track = job.param_str("artist"), job.param_str("track")
        if artist is None or track is None:
            return []

        failures: list[str] = []
        found: list[TextRef] = []
        seen: set[str] = set()
        for provider in self._a.providers:
            try:
                cues, upstream = await self._provider_cues(job, provider, artist, track, audio.duration_sec)
            except Exception as failed:  # noqa: BLE001 - try the next provider, but say what happened
                failures.append(f"{provider.name}: {failed}")
                continue
            if not cues:
                continue
            words = normalised_words([str(cue.get("text") or "") for cue in cues])
            if words in seen:
                continue
            seen.add(words)
            found.append(
                TextRef(
                    tier=Tier.CANDIDATE,
                    label=_provider_label(provider, upstream),
                    segments=as_segments(cues),
                    timing=_timing_of(provider, cues),
                    # PER SHEET, not per job: two providers can answer one song with sheets in different
                    # languages (a translation is a common lrcmux upstream answer), and each must be timed by
                    # the bundle its OWN characters need.
                    language=self._detect(cues, job=job).language,
                )
            )

        if failures and len(failures) == len(self._a.providers):
            # A provider-side event rather than a fact about this song. Raising would fail the job and the
            # ASR tier can still serve it, so this is reported and the ladder continues.
            await self.note(job, "texts", 0, "providers-down", "; ".join(failures), None)
        return found

    def prefetch_provider_lyrics(self, job: JobRef, audio: AudioRef) -> None:
        """Start this song's provider lookups for its align job to take (#3928). A stems job calls it once it
        has the audio. It returns at once and never raises; align looks up anything not ready."""
        artist, track = job.param_str("artist"), job.param_str("track")
        if artist is None or track is None or not self._a.providers:
            return
        lyrics_prefetch.start(
            self._a.providers,
            media_id=job.media_id,
            artist=artist,
            track=track,
            duration_sec=audio.duration_sec,
        )

    async def _provider_cues(
        self, job: JobRef, provider: ports.LyricsProvider, artist: str, track: str, duration_sec: float
    ) -> lyrics_prefetch.Sourced:
        """The lookup a stems job started for these exact keys, else, or when it failed, the lookup itself."""
        started = lyrics_prefetch.take(
            provider, media_id=job.media_id, artist=artist, track=track, duration_sec=duration_sec
        )
        if started is not None:
            waiting = asyncio.wrap_future(started)
            try:
                try:
                    return await asyncio.wait_for(asyncio.shield(waiting), lyrics_prefetch.WAIT_SEC)
                except TimeoutError:
                    # Still running: a second lookup would only queue behind it on the same gate (#4719).
                    # One more wait, then its own lookup, so a stuck one still can't hold the job (#4525).
                    slow = f"{provider.name}: no answer in {lyrics_prefetch.WAIT_SEC:.0f} s; waiting on"
                    await self.note(job, "texts", 0, "prefetch-slow", slow, None)
                    return await asyncio.wait_for(waiting, lyrics_prefetch.WAIT_SEC)
            except Exception as failed:  # noqa: BLE001 - failed or stuck (#4525): look it up as before
                why = str(failed) or f"no answer in {2 * lyrics_prefetch.WAIT_SEC:.0f} s"
                await self.note(job, "texts", 0, "prefetch-failed", f"{provider.name}: {why}", None)
        return await asyncio.to_thread(
            lyrics_prefetch.look_up, provider, artist=artist, track=track, duration_sec=duration_sec
        )

    async def fetch_pinned_text(self, job: JobRef) -> TextRef | None:
        """The ONE text a pinned job re-times: the paste, verbatim, or the stored candidate's own words.

        UNTIMED EITHER WAY, so the attempt is a blind decode through the normal global path — the stored
        candidate's line timings are what the person just rejected. It keeps its PROVENANCE, read back off the
        ref, and its WHOLE text; a paste is `manual`. `None` with a reason on the trail when it is gone.
        """
        pin = pin_of(job)
        if pin is None or pin.refused is not None:
            return None  # the workflow never asks then; restated so no call reads outside the store
        if pin.pasted is not None:
            lines = [line.strip() for line in pin.pasted.splitlines() if line.strip()]
            # `stored_language`, not `language`, which would shadow the imported module for this method.
            label, stored_language = _MANUAL_LABEL, None
            why = "the paste carries no line with words"
        else:
            lines, stored_language, why = _stored_lines(os.path.join(job.media_dir, pin.ref))
            label = _pinned_label(pin.ref, job.media_id)
        # TEXT HYGIENE APPLIES TO A PASTE TOO, with R3 off because a transcript copied off a video trips its
        # whole-text precondition (docs/arch/04-alignment.md §8).
        segments = clean_segments([{"text": line} for line in lines], author_marking=False)
        if not segments:
            await self.note(
                job,
                "texts",
                0,
                "pin-unreadable",
                f"pinned lyrics {pin.ref}: {why} — publishing nothing, so the candidate the core holds is "
                "left exactly as it is rather than re-picked behind the person who chose it",
                None,
            )
            return None
        if len(segments) < len(lines):
            # THE ONE PATH WHERE THE HYGIENE'S LOSS IS OTHERWISE INVISIBLE: a sheet's raw form is a re-fetch
            # away, but a PASTE exists only in this job. One note, count and rules named.
            await self.note(
                job,
                "texts",
                0,
                "pin-cleaned",
                f"pinned lyrics: {len(lines) - len(segments)} of {len(lines)} pasted lines are not words to "
                "sing (a section header, an ASR marker, a line whose only content was caption format) and "
                "are not published; the words a person typed are never dropped by this",
                None,
            )
        segments, timing = seeded(job, segments) if pin.pasted is not None else (segments, None)
        return TextRef(
            tier=tier_of_label(label),
            label=label,
            segments=segments,
            timing=timing,
            # THE STORED DOCUMENT'S OWN `language` WINS over detection: an earlier job detected it, possibly
            # with a detector this box does not have, and a pin must re-time exactly what the person chose,
            # the language it was read in included. A PASTE has none stored, so it is detected.
            language=stored_language or self._detect(segments, job=job).language,
        )

    async def transcribe(
        self, job: JobRef, audio: AudioRef, *, on_vocals: bool, sheet_languages: Sequence[str] = ()
    ) -> TextRef | None:
        """The mandatory fallback tier. `None` means nothing intelligible was heard.

        `to_thread` is load-bearing: whisper is synchronous (docs/arch/05-worker.md §7). Transcribes with the
        JOB's `asrModel`, falling back to the default on the trail for a checkpoint this box may not load.
        `sheet_languages` are the untimed sheets' languages, which may name the transcript's
        (`_transcript_language`).
        """
        checkpoint = asr_model_of(job, self._cfg.asr_model)
        transcriber = self._transcriber(checkpoint)
        if transcriber is None:
            return None
        asked = job.param_str("asrModel")
        if asked is not None and asked != checkpoint:
            await self.note(
                job,
                "asr-fallback",
                0,
                "asr-model",
                f"asrModel {asked!r} is not a checkpoint this worker may load ({', '.join(ASR_MODELS)}); "
                f"transcribing with {checkpoint!r}",
                None,
            )
        target = audio.vocals_path if (on_vocals and audio.vocals_path) else audio.path
        # The stem's emission pass the timing reads, started beside whisper: it reads no text (#4433). In the
        # bundle's language, which is English for a Latin-script song and for one not yet detected.
        prefetch = getattr(self._a.aligner, "prefetch", None)
        if callable(prefetch):
            spoken = language.model_language(job.param_str("language") or "", on_mix=False)
            prefetch(audio.align_target(on_mix=False), spoken)
        spoken_as = await self._transcript_language(job, transcriber, target, sheet_languages)
        # `in_job`, as each in-process model call here: a stop holds the slot until it returns (WK-02, #4555).
        heard = await asyncio.to_thread(cli.in_job, transcriber.transcribe, target, language=spoken_as)
        segments = heard.segments
        if heard.model is not None and heard.model != "cohere":
            # Cohere handed the song to its whisper: a language it does not read (`ml.CohereTranscriber`).
            await self.note(
                job,
                "asr-fallback",
                0,
                "asr-model",
                f"Cohere does not read {heard.language!r}; whisper {heard.model} transcribed it",
                None,
            )
        if not segments:
            # NOTHING INTELLIGIBLE ENDS THE TIER, but whisper detects the language BEFORE it decodes a word
            # and that is this worker's only measurement of it — so with no text to carry it, it goes on the
            # TRAIL (docs/arch/04-alignment.md §9).
            if heard.language is not None:
                await self.note(
                    job,
                    "asr-language",
                    0,
                    "heard-nothing",
                    f"whisper transcribed no words but heard the audio as {heard.language!r} — no text to "
                    f"carry it, so the ASR tier ends here; declare that language on the job to route it",
                    None,
                )
            if heard.model is None:
                return None
            # A wordless text, so the completion's `asrModel` names the whisper that heard nothing (#5772).
            return TextRef(tier=Tier.ASR, label="asr:empty", segments=(), asr_model=heard.model)
        # WHISPER'S OWN DETECTION, handed to `detect` as ONE signal rather than as the answer. Before
        # `presplit`, which changes no character (docs/arch/04-alignment.md §9).
        detected = self._detect(segments, job=job, heard=heard.language)
        if heard.language is not None and heard.language != detected.language:
            await self.note(
                job,
                "asr-language",
                0,
                "language",
                f"whisper heard {heard.language!r}; aligning as {detected.language!r} — {detected.why()}",
                None,
            )
        return TextRef(
            tier=Tier.ASR,
            label=f"asr:{'vocals' if on_vocals and audio.vocals_path else 'mix'}",
            # RE-LINEATED here, and only here: whisper emits ~30 s VAD blobs, so one segment is several
            # lyric lines run together. Split BEFORE alignment, so the aligner measures the lines that will
            # be shown — splitting after leaves the second half of every line highlighting early.
            segments=presplit.presplit_text(as_segments(segments)),
            # Word-timed AND measured on this audio, so it can be neither the wrong song nor misplaced,
            # which is why `Knob.RESHIFT` is meaningless for it (`TextRef.has_own_timings`).
            timing=TIMING_WORD,
            language=detected.language,
            asr_model=heard.model,
        )

    async def _transcript_language(
        self, job: JobRef, transcriber: ports.Transcriber, target: str, sheet_languages: Sequence[str]
    ) -> str | None:
        """The language to transcribe `target` in: an untimed sheet's when whisper hears it there, else the
        job's declared one, None letting whisper detect it. A declared language that is not the sheet's makes
        Spanish come back as English gibberish no sheet line matches (#6288, docs/arch/04-alignment.md §9).

        No odds are read when every sheet language is the declared one, so that case transcribes as before.
        """
        declared = job.param_str("language")
        candidates = [code for code in dict.fromkeys(sheet_languages) if code]
        odds_of = getattr(transcriber, "voiced_odds", None)
        if not callable(odds_of) or all(code == declared for code in candidates):
            return declared
        odds: list[tuple[str, float]] = await asyncio.to_thread(cli.in_job, odds_of, target)
        picked = language.sheet_language(candidates, odds)
        if picked is None or picked[0] == declared:
            return declared
        top = f"{odds[0][0]!r} at {odds[0][1]:.2f}" if odds else "nothing"
        instead = f"the declared {declared!r}" if declared else "whisper's own detection"
        why = (
            f"transcribing in {picked[0]!r}, the sheet's language, at whisper odds {picked[1]:.2f} on the "
            f"first voiced 30 s (top {top}), instead of {instead}"
        )
        await self.note(job, "asr-language", 0, "sheet-language", why, None)
        return picked[0]

    def _transcriber(self, checkpoint: str) -> ports.Transcriber | None:
        """The transcriber for `checkpoint`: the startup one when it IS that checkpoint (or when this box
        builds no other), else the one `transcriber_for` builds."""
        if checkpoint == self._cfg.asr_model or self._a.transcriber_for is None:
            return self._a.transcriber
        return self._a.transcriber_for(checkpoint)
