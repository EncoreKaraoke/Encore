"""The real `SeparateSteps`, and the fetch flow's steps. Thin shells, same as `align_steps`.

Shares `acquire_audio` with the align implementation by DELEGATION rather than inheritance: a stems job
and an align job acquire audio identically, and a subclass would make that identity a structural claim
that a later divergence would silently break.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
from collections.abc import Mapping
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from encore_worker.adapters import cli
from encore_worker.adapters import separate as sep
from encore_worker.adapters.encode import EncodeFailed, FfmpegEncoder
from encore_worker.adapters.ports import AudioProbe, SeparationResult, Separator
from encore_worker.artifacts import keys
from encore_worker.artifacts.ports import ArtifactStore
from encore_worker.artifacts.scratch import job_dir
from encore_worker.domain.audio import dropout, visual, wav
from encore_worker.domain.audio import profile as audio_profile
from encore_worker.domain.identity import Identified, identify_from_title
from encore_worker.host.config import ENCODED_STEM_EXTS, Config
from encore_worker.host.mlrt import accelerator_lock
from encore_worker.protocol.vocabulary import Stage
from encore_worker.steps import video as video_step
from encore_worker.steps.align_steps import AlignStepsImpl, Reporter, progress_sink
from encore_worker.steps.api import NotOurJob
from encore_worker.steps.records import AudioRef, JobRef, PublishedStems


def _song_profile(
    job: JobRef, audio: AudioRef, decoded: tuple[np.ndarray, int] | None
) -> Mapping[str, object]:
    """`build_song_profile` on threads of the step's own, for this song only. Runs in a thread."""
    with ThreadPoolExecutor(audio_profile.PROFILE_THREADS) as pool:
        return audio_profile.build_song_profile(
            audio.path,
            audio.vocals_path,
            job.media_id,
            log=lambda *a, **k: None,  # the decision trail is the operator surface, not stdout
            instrumental=decoded,
            pool=pool,
        )


#: The most ready waits on song colours once the stems are placed (#1683). Measured, the work takes 0.5-2 s
#: and starts with the profile, so this is only ever reached by a stalled thumbnail fetch.
VISUAL_WAIT_SEC = 2.0
#: The thumbnail fetch's own bound, so a stalled host also frees its thread soon after.
THUMBNAIL_TIMEOUT_SEC = 3.0

#: What `_encode` leaves in job scratch: instrumental, vocals, guide mix, and why there is no guide mix.
_Staged = tuple[str, str | None, str | None, str | None]


class SeparateStepsImpl:
    """`SeparateSteps`, for real."""

    def __init__(
        self,
        *,
        config: Config,
        audio: AlignStepsImpl,
        reporter: Reporter,
        store: ArtifactStore,
        separator: Separator | None = None,
        probe: AudioProbe | None = None,
        encoder: FfmpegEncoder | None = None,
        publish_stem_format: str | None = None,
        device: str = "cpu",
    ) -> None:
        self._cfg = config
        self._device = device
        self._audio = audio
        self._out = reporter
        self._sep = separator
        self._probe = probe
        self._store = store
        # Required, not optional: `host.capabilities` already refuses to advertise `stems` without ffmpeg.
        self._encoder = encoder or FfmpegEncoder(config.ffmpeg_bin, config.flac_level)
        # The LIVE value the transport learned from `worker:welcome`; config is only the fallback, because
        # core owns the storage layout (`Config.publish_stem_format`).
        asked = publish_stem_format or config.publish_stem_format
        # A core that announces `wav` or `m4a` gets FLAC under FLAC's own name, never FLAC bytes under
        # another (#4738).
        self._publish_ext = asked if asked in ENCODED_STEM_EXTS else keys.INSTRUMENTAL_EXT
        #: Song colours' measurement for this job, once started (`_start_visual`).
        self._visual: asyncio.Task[str] | None = None
        #: The publish encodes for this job, once started (`_start_encodes`).
        self._encoding: asyncio.Task[_Staged] | None = None

    async def acquire_audio(self, job: JobRef) -> AudioRef:
        """Identical to align's, by delegation. See the module docstring for why not inheritance.

        Also starts the song's provider lyrics lookups, so its align job finds them done (#3928)."""
        audio = await self._audio.acquire_audio(job)
        self._audio.prefetch_provider_lyrics(job, audio)
        return audio

    async def decode_to_wav(self, job: JobRef, audio: AudioRef) -> str:
        """Normalise to the one format both separators expect.

        Done here rather than inside each engine so a variable-bitrate mp3 or an opus stream cannot
        produce a subtly different stem layout depending on which engine ran.
        """
        out = os.path.join(self._work(job), "input.wav")
        await asyncio.to_thread(sep.run, sep.decode_argv(audio.path, out, self._cfg.ffmpeg_bin))
        return out

    async def separate(self, job: JobRef, input_wav: str) -> AudioRef:
        """Run the engine. The long one — tens of minutes on a real song.

        `to_thread` because `run` is a blocking subprocess drain: awaiting it inline would freeze the
        event loop, stop the socket keepalive, and let the core's lease expire on a healthy job.
        """
        if self._sep is None:
            raise _Permanent("this worker has no separator engine, so it cannot serve a stems job")
        _output_tag(job)  # before the long run, not after it
        # The subprocess engines forward what their own bar prints (WK-07). The in-process zoo gets no sink:
        # its heartbeat is a CLOCK, not a measurement (`audiosep._heartbeat`); the phone shows the ETA alone.
        sink = None
        if not str(getattr(self._sep, "name", "")).startswith("audiosep:"):
            sink = progress_sink(self._out, job.job_id, Stage.SEPARATING)
        # `in_job` counts the call on the job's token IN its thread, so a stop holds the slot until the
        # separation returns, an in-process one included, which has no child to kill (WK-02).
        separator, work = self._sep, self._work(job)

        def run() -> SeparationResult:
            # Taken in the worker thread, so an in-process separator's own `ML_LOCK` re-enters, not deadlocks.
            # On the separator's OWN device: a Mac's roformer runs on CPU and must not hold MPS jobs (#5660).
            with accelerator_lock(getattr(separator, "device", None) or self._device):
                return separator.separate(input_wav, work, on_progress=sink)

        stems = await asyncio.to_thread(cli.in_job, run)
        return AudioRef(
            path=stems.instrumental_path,
            duration_sec=0.0,  # measured after publication; the separator does not report it
            vocals_path=stems.vocals_path,
            demucs_jobs=getattr(separator, "jobs", None),
        )

    async def probe_silence(self, job: JobRef, audio: AudioRef) -> float | None:
        """Peak dBFS of the instrumental, or None when it could not be measured.

        None reaches the workflow, which REFUSES: "unmeasured" and "definitely fine" must not be one value
        (docs/arch/05-worker.md §2.4). An audible one is then checked for what its peak hides — NaN, a dropped
        span, silent vocals (`dropout`) — and RAISES `SeparationRefused` on any of them.
        """
        if self._probe is None:
            return None
        peak = await asyncio.to_thread(self._probe.peak_dbfs, audio.path)
        # A silent or unmeasured instrumental is the workflow's refusal, with its own message.
        if peak is not None and peak > dropout.FLOOR_DBFS:
            why = await asyncio.to_thread(self._dropout, job, audio)
            if why is not None:
                jobs = audio.demucs_jobs
                hint = f" (demucs -j {jobs}; try ENCORE_DEMUCS_JOBS=1)" if jobs and jobs > 1 else ""
                raise sep.SeparationRefused(f"refusing to publish this separation: {why}{hint}")
        return peak

    def _dropout(self, job: JobRef, audio: AudioRef) -> str | None:
        """`dropout.fault` over the scratch stems and the decoded input. Runs in a thread."""
        try:
            instrumental, rate = wav.read_wav_mono(audio.path)
            vocals = wav.read_wav_mono(audio.vocals_path)[0] if audio.vocals_path else None
            mix_path = os.path.join(self._work(job), "input.wav")
            mix = wav.read_wav_mono(mix_path) if os.path.isfile(mix_path) else None
        except Exception:  # noqa: BLE001 - an unreadable stem is the encode's to fail on, loudly
            return None
        # A mix at another rate can't be laid against the stems window by window.
        return dropout.fault(instrumental, vocals, mix[0] if mix and mix[1] == rate else None, rate)

    async def measure_profile(self, job: JobRef, audio: AudioRef) -> Mapping[str, object]:
        """The `songProfile` artifact: key from the instrumental, vocal range from the vocals.

        ALWAYS returns the full wire shape and NEVER raises (docs/arch/05-worker.md §3). Measured on the
        SCRATCH stems. The publish encodes start first and run beside it (#1756): they read the same WAVs and
        write only new files, so neither waits on the other. The instrumental is decoded once, for both the
        profile and song colours.
        """
        self._start_encodes(job, audio)
        try:
            decoded: tuple[np.ndarray, int] | None = await asyncio.to_thread(wav.read_wav_mono, audio.path)
        except Exception:  # noqa: BLE001 - each reader below degrades on its own, as before
            decoded = None
        self._start_visual(job, audio, decoded)  # beside the profile and the encodes, so ready never waits
        return await asyncio.to_thread(_song_profile, job, audio, decoded)

    async def publish_stems(self, job: JobRef, audio: AudioRef) -> PublishedStems:
        """Encode the scratch stems to the published format and place them at core's keys.

        ORDER MATTERS: ownership is confirmed before anything is PLACED, so a failure halfway leaves the store
        untouched. The encodes themselves write only job scratch, so `measure_profile` starts them early.
        """
        encoding = self._start_encodes(job, audio)  # started by `measure_profile`, or here on a resumed job
        if not await self._out.confirm_ownership(job.job_id):
            raise NotOurJob(self._out.explain_ownership(job.job_id))

        ext = self._publish_ext
        # Song colours, started by `measure_profile` (or here, when a resumed job skipped it).
        visual = self._start_visual(job, audio)
        # Taken, then forgotten: placing MOVES these files, so a retried publish must encode afresh.
        self._encoding = None
        staged_instrumental, staged_vocals, staged_guide, guide_failed = await encoding
        if guide_failed is not None:
            # On the same decision trail align uses, so "why is there no guide mix" is answerable from
            # the job row rather than only from a process log.
            await self._out.state(
                job.job_id,
                "publish",
                1,
                "degraded",
                f"guide mix unavailable, publishing stems only: {guide_failed}",
                None,
            )

        # A re-separation publishes under its own names: the stems it replaces play until core swaps.
        tag = _output_tag(job)
        instrumental_ref = keys.instrumental_key(job.media_id, ext, tag)
        await self._store.put(instrumental_ref, staged_instrumental)

        vocals_ref: str | None = None
        if staged_vocals is not None:
            vocals_ref = keys.vocals_key(job.media_id, ext, tag)
            await self._store.put(vocals_ref, staged_vocals)

        guide_ref: str | None = None
        if staged_guide is not None:
            # Always at `GUIDE_MIX_EXT`: core's retention and delete look for it there.
            guide_ref = keys.guide_mix_key(job.media_id, keys.GUIDE_MIX_EXT, tag)
            await self._store.put(guide_ref, staged_guide)

        await self._keep_visual(job, visual)

        return PublishedStems(
            instrumental=instrumental_ref,
            vocals=vocals_ref,
            guide_mix=guide_ref,
            engine=getattr(self._sep, "name", None),
            model=getattr(self._sep, "model", None),
            demucs_jobs=getattr(self._sep, "jobs", None),
            threads=getattr(self._sep, "threads", None) or None,
            backend=getattr(self._sep, "backend", None),
            device=getattr(self._sep, "device", None),
        )

    def _start_encodes(self, job: JobRef, audio: AudioRef) -> asyncio.Task[_Staged]:
        """The publish encodes, started once per job and awaited by `publish_stems`."""
        if self._encoding is None:
            self._encoding = asyncio.create_task(self._encode(job, audio))
            # Read even when a lost lease means publish never awaits it, so no error goes unretrieved.
            self._encoding.add_done_callback(lambda done: done.cancelled() or done.exception())
        return self._encoding

    async def _encode(self, job: JobRef, audio: AudioRef) -> _Staged:
        """Both stems, and the guide mix, into job scratch: `(instrumental, vocals, guide, why no guide)`.

        All at once: each is one single-threaded ffmpeg. The guide mix is built from the scratch WAVs beside
        the stems when they are 16-bit stereo at one rate, where their samples are exactly what the FLACs
        decode to; otherwise (bs-roformer's float32) from the encoded stems once they exist, as it always was.
        docs/arch/05-worker.md §4.
        """
        work = self._work(job)
        ext = self._publish_ext
        guide_out = os.path.join(work, f"publish-guidemix.{ext}")
        inst_out = os.path.join(work, f"publish-instrumental.{ext}")
        encodes = [asyncio.to_thread(self._encoder.stem, audio.path, inst_out)]
        if audio.vocals_path is None:
            return (await asyncio.gather(*encodes))[0], None, None, None
        encodes.append(
            asyncio.to_thread(
                self._encoder.stem, audio.vocals_path, os.path.join(work, f"publish-vocals.{ext}")
            )
        )
        rate = wav.pcm16_stereo_rate(audio.path)
        if rate is not None and rate == wav.pcm16_stereo_rate(audio.vocals_path):
            staged, (guide, why) = await asyncio.gather(
                asyncio.gather(*encodes),
                asyncio.to_thread(self._guide, audio.path, audio.vocals_path, guide_out),
            )
            return staged[0], staged[1], guide, why
        instrumental, vocals = await asyncio.gather(*encodes)
        guide, why = await asyncio.to_thread(self._guide, instrumental, vocals, guide_out)
        return instrumental, vocals, guide, why

    def _guide(self, instrumental: str, vocals: str, out_path: str) -> tuple[str | None, str | None]:
        """The guide mix, or why not. Best-effort: refusing the whole publication over an optional artifact
        would throw away a completed separation (`PublishedStems.guide_mix`)."""
        try:
            return self._encoder.guide_mix(instrumental, vocals, out_path), None
        except EncodeFailed as exc:
            return None, str(exc)

    def _start_visual(
        self, job: JobRef, audio: AudioRef, decoded: tuple[np.ndarray, int] | None = None
    ) -> asyncio.Task[str]:
        """Song colours' measurement, started once per job and read by `publish_stems`.

        Started with the profile: the profile and the encodes together outlast it, so ready never waits.
        `decoded` is the instrumental `measure_profile` already read, so the file is decoded once.
        """
        if self._visual is None:
            work = self._work(job)
            self._visual = asyncio.create_task(
                asyncio.to_thread(self._measure_visual, job, audio.path, work, decoded)
            )
            # Read even when a failed publish never awaits it, so no error goes unretrieved.
            self._visual.add_done_callback(lambda done: done.cancelled() or done.exception())
        return self._visual

    def _measure_visual(
        self, job: JobRef, instrumental: str, work: str, decoded: tuple[np.ndarray, int] | None = None
    ) -> str:
        """`derived/visual`'s record for this song, written into scratch; its path. Runs in a thread.

        The palette comes from the song's YouTube thumbnail; offline, or for a library file, there is none.
        """
        samples, rate = decoded if decoded is not None else wav.read_wav_mono(instrumental)
        url = None if self._cfg.offline else cli.thumbnail_url(video_step.watch_url(job) or "")
        thumb = None
        if url:
            proxy, bound = self._cfg.https_proxy, THUMBNAIL_TIMEOUT_SEC
            thumb = cli.thumbnail_rgb(url, self._cfg.ffmpeg_bin, proxy=proxy, timeout_sec=bound)
        record = visual.build(samples, rate, thumb, cli.THUMB_W, cli.THUMB_H)
        path = os.path.join(work, "visual.json")
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(record, handle, separators=(",", ":"))
        return path

    async def _keep_visual(self, job: JobRef, measuring: asyncio.Task[str]) -> None:
        """Place song colours at `visual_key`. NEVER RAISES: a song is ready without its backdrop's data.

        Waits at most `VISUAL_WAIT_SEC` past the stems (#1683): a stalled thumbnail host costs the song its
        colours, never its turn. The measurement thread finishes on its own and is discarded; the callback in
        `_start_visual` retrieves its result, so a late failure is never logged as unretrieved.
        """
        measured: str | None = None
        try:
            measured = await asyncio.wait_for(asyncio.shield(measuring), timeout=VISUAL_WAIT_SEC)
            await self._store.put(keys.visual_key(job.media_id), measured)
        except Exception as exc:  # noqa: BLE001 - an unreadable stem, a full disk, a store error: never the song's
            why = f"{type(exc).__name__}: {exc}"[:300]
            if isinstance(exc, TimeoutError):
                why = "store timed out" if measured is not None else "not measured in time"
            with contextlib.suppress(Exception):
                await self._out.state(job.job_id, "visual", 0, "failed", why, None)

    def _work(self, job: JobRef) -> str:
        path = job_dir(job.media_dir, job.job_id)
        os.makedirs(path, exist_ok=True)
        return path


class _Permanent(RuntimeError):
    """A capability this box does not have. No retry can supply it."""

    retryable = False


def _output_tag(job: JobRef) -> str | None:
    return keys.checked_output_tag(job.params.get("outputTag"))


class FetchStepsImpl:
    """`FetchSteps`, for real. The shortest implementation, and the only one producing METADATA.

    How the song was named is recorded in `Identified.source`, so a later wrong-lyrics report is traceable to
    it. See docs/arch/05-worker.md §6.
    """

    def __init__(
        self,
        *,
        config: Config,
        audio: AlignStepsImpl,
        reporter: Reporter,
        store: ArtifactStore,
        annotator: object | None = None,
    ) -> None:
        self._cfg = config
        self._audio = audio
        self._out = reporter
        self._store = store
        #: A MusicBrainz client, or None when annotation is off or the box has no network. None degrades to
        #: the title parse, which is the behaviour before this existed.
        self._annotator = annotator

    async def acquire_audio(self, job: JobRef) -> AudioRef:
        # The one job whose bar IS the download, and the song's only download: the captions come in the same
        # call and are kept for align.
        return await self._audio.acquire_audio(job, report_download=True, with_captions=True)

    async def annotate(self, job: JobRef, audio: AudioRef) -> Identified:
        """Identify the song. Never raises — not knowing is a real answer, not a failure.

        These become a later align job's LYRICS LOOKUP KEYS, so a title parse standing alone is a provider
        miss. MusicBrainz REFINES the parse rather than replacing it (docs/arch/05-worker.md §6).
        """
        artist, track = job.param_str("artist"), job.param_str("track")
        if artist and track:
            # Core already has names, but they are ITS OWN TITLE PARSE and not a citation, so they are
            # refined like any other guess. Returning them as final made the MusicBrainz lookup unreachable,
            # core sending them on every job.
            supplied = Identified(artist=artist, track=track, source="job-params")
            return await self._refine(job, supplied, audio)
        title = job.param_str("title")
        if not title:
            return Identified(source="none")
        return await self._refine(job, identify_from_title(title), audio)

    async def _refine(self, job: JobRef, parsed: Identified, audio: AudioRef) -> Identified:
        """Upgrade a title parse to a MusicBrainz match, or return the parse untouched.

        `to_thread` because the lookup is a blocking HTTP call behind a one-request-per-second gate, and
        awaiting it inline would stop the progress keepalive and let the lease expire on a healthy job.
        """
        if self._annotator is None or not parsed.confident:
            return parsed
        from encore_worker.adapters.musicbrainz import annotate_or_reason  # noqa: PLC0415

        found, why = await asyncio.to_thread(
            annotate_or_reason, self._annotator, parsed.artist, parsed.track, audio.duration_sec
        )
        if found is None:
            # On the trail rather than swallowed: a throttled box and a per-song miss look identical from
            # the outside, and only one is worth an operator's attention.
            await self._out.state(job.job_id, "annotate", 1, "declined", why or "no match", None)
            return parsed
        return Identified(
            artist=found.artist,
            track=found.title,
            source="musicbrainz",
            mbid=found.mbid,
            confidence=found.confidence,
        )

    async def publish_original(self, job: JobRef, audio: AudioRef, found: Identified) -> str:
        """Keep the download at `audio/<id>.<ext>` and its caption tracks in the store, captions first, so
        later stages read them instead of downloading again. Guarded, like every other publish."""
        if not await self._out.confirm_ownership(job.job_id):
            raise NotOurJob(self._out.explain_ownership(job.job_id))
        ext = os.path.splitext(audio.path)[1].lstrip(".").lower()
        if ext not in keys.KNOWN_AUDIO_EXTS:
            # Core's delete names the known exts only, so this stays in scratch and later stages download.
            return os.path.relpath(audio.path, job.media_dir)
        # shortcut: a re-fetch that finds fewer tracks or another ext leaves the earlier files (the store has
        # no delete); fine while a re-fetch is of the same video, revisit if one can change source.
        for kind, path in cli.fetched_captions(os.path.dirname(audio.path)).items():
            track_ext = os.path.splitext(path)[1].lstrip(".")
            kept = "captions" if kind == "authored" else "auto-captions"
            await self._store.put(keys.raw_caption_key(job.media_id, kept, track_ext), path)
        ref = keys.audio_key(job.media_id, ext)
        await self._store.put(ref, audio.path)
        return ref

    async def note(
        self, job: JobRef, state: str, attempt: int, verdict: str, why: str, knob: str | None
    ) -> None:
        await self._audio.note(job, state, attempt, verdict, why, knob)
