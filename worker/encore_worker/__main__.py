"""The composition root: read config, probe the box, build the adapters, dial home.

    python -m encore_worker

The only module allowed to import every layer, because it wires the graph (`tests/test_layers.py` skips it by
name). It holds no decisions — anything with a judgement in it belongs in `domain/`.

See docs/arch/05-worker.md §1.
"""

from __future__ import annotations

import asyncio
import contextlib
import functools
import os
import time
from collections.abc import Callable, Coroutine, Mapping, Sequence
from dataclasses import replace
from typing import Any, TypeVar

from encore_worker.adapters import (
    amll,
    cli,
    lrclib,
    lrcmux,
    ml,
    musicbrainz,
    ports,
    separate,
    translate,
    zoo,
)
from encore_worker.adapters import catalogue as model_catalogue
from encore_worker.adapters.encode import FfmpegEncoder
from encore_worker.artifacts import scratch
from encore_worker.artifacts.local import LocalArtifactStore, Roots
from encore_worker.artifacts.object import ObjectArtifactStore, S3Like, s3_client
from encore_worker.artifacts.ports import ArtifactStore, ArtifactStoreError
from encore_worker.domain.lyrics import language, lexical, romanize, units
from encore_worker.host import ffmpeg, hardware, memory, overrides
from encore_worker.host.config import ASR_MODELS, Config, ConfigError, with_saved_worker_id
from encore_worker.protocol import frames as f
from encore_worker.protocol.vocabulary import Stage
from encore_worker.steps import readiness
from encore_worker.steps import video as video_step
from encore_worker.steps.align_steps import Adapters, AlignStepsImpl
from encore_worker.steps.completion import (
    _align_completion,
    _fetch_completion,
    _stems_completion,
    aligner_of,
    asr_off,
    serves_cohere,
)
from encore_worker.steps.records import JobRef
from encore_worker.steps.separate_steps import FetchStepsImpl, SeparateStepsImpl
from encore_worker.steps.shift import run_shift
from encore_worker.transport import client as transport_client
from encore_worker.transport.client import Client
from encore_worker.workflows import durable, stage_clock
from encore_worker.workflows.fetch import run_fetch

_T = TypeVar("_T")


def _transcriber(
    config: Config, device: str, checkpoint: str
) -> ml.WhisperTranscriber | ml.CohereTranscriber | None:
    """`checkpoint`'s transcriber; the default one is Cohere's on a box whose engine is (`serves_cohere`)."""
    if asr_off(config, checkpoint):
        return None
    whisper = ml.build_transcriber(
        device=device,
        checkpoint=checkpoint,
        compute=config.asr_compute,
        vad_threads=config.vad_threads or 0,
        # These fallbacks serve only a Config built directly (tests, the bench): `main` has resolved both.
        asr_threads=config.asr_threads or hardware.ASR_THREADS_CAP,
        batch_size=config.asr_batch or hardware.ASR_BATCH,
    )
    if not serves_cohere(config, checkpoint):
        return whisper
    return ml.build_cohere_transcriber(
        whisper,
        batch=config.cohere_batch or hardware.COHERE_BATCH,
        # The emission pass keeps torch's process count (the auto pick on CPU, or one that sets none).
        beside=_emission_threads(config) in (0, config.threads or 0),
        device=device,
    )


def _emission_threads(config: Config) -> int:
    """The emission pass's torch threads (`WhisperXAligner`); 0 sets none and runs at the process count."""
    return config.emission_threads or config.threads or 0


def build_adapters(config: Config, *, device: str) -> Adapters:
    """Everything this box can actually do. An absent adapter is None, never a stub that fails later.

    None is load-bearing: each step checks its adapter and degrades — no transcriber means the ASR tier
    yields nothing, which the search reads as "ASR had its turn and heard nothing". A stub that raised would
    turn a missing capability into a failed job.
    """
    cache = config.cache_dir
    default = _transcriber(config, device, config.asr_model)

    def transcriber_for(checkpoint: str) -> ml.WhisperTranscriber | ml.CohereTranscriber | None:
        """A job's own `asrModel`: built on demand, the weights cached per checkpoint in `ml`. Its voice
        detection runs at the default's count, which `_measure_vad` may have set since boot (#4617)."""
        built = _transcriber(config, device, checkpoint)
        if built is not None and default is not None:
            built.use_vad_threads(default.vad_threads)
        return built

    return Adapters(
        fetcher=cli.YtDlpAudio(config.ytdlp_bin) if hardware.binary_available(config.ytdlp_bin) else None,
        probe=cli.FfmpegProbe(config.ffmpeg_bin) if hardware.binary_available(config.ffmpeg_bin) else None,
        captions=cli.YtDlpCaptions(config.ytdlp_bin) if hardware.binary_available(config.ytdlp_bin) else None,
        providers=build_providers(config),
        transcriber=default,
        transcriber_for=transcriber_for,
        # `jobs` sizes the emission cache, which holds a matrix per LIVE job (`ml._emission_cache_size`).
        aligner=ml.build_aligner(
            device=device,
            jobs=config.concurrency,
            model=align_model_for(config, device),
            nonlatin_routes=nonlatin_routes_for(config),
            threads=_emission_threads(config),
            keep=config.align_models or 2,
        ),
        diarizer=ml.build_diarizer(device=device, vad_threads=config.vad_threads or 0),
        # Built ONCE per process: lingua holds n-gram models per language. None without the `text` extra,
        # which costs accuracy on non-English LATIN songs and nothing else, the script half of the decision
        # being stdlib `unicodedata`. See docs/arch/04-alignment.md §9.
        detector=language.lingua_detector(),
        # DISPLAY-ONLY, and the factory rather than one romaniser: the language AND the script are
        # per-document facts and each backend is built once on first use (`romanize.build_romanizer`). None
        # for every language without the `romanize` extra, which publishes what this worker always did
        # (XA-19).
        romanizer=romanize.build_romanizer,
        # DISPLAY-ONLY English (proposal 49). None offline: the first use of a language fetches its model.
        # shortcut: an offline box with the model already cached translates nothing; read the cache if asked.
        translator=None if config.offline else functools.partial(translate.build_translator, cache_dir=cache),
        amll=_amll(config),
    )


def _amll(config: Config) -> Callable[[str, str], list[str]] | None:
    """The TTML lookup for backing vocals; None offline or at `ENCORE_AMLL=0` (docs/arch/05-worker.md §6)."""
    client = amll.build_client(
        enabled=config.amll and not config.offline, cache_dir=config.cache_dir, proxy=config.https_proxy
    )
    return client.lookup if client is not None else None


def build_providers(config: Config) -> tuple[ports.LyricsProvider, ...]:
    """The lyrics providers, IN PRIORITY ORDER; empty when offline.

    LRCmux first because it fans one lookup across many sources and can return WORD-level timings. LRCLIB
    second: a single source LRCmux already queries, so a genuine fallback only when LRCmux is unreachable.
    See docs/arch/05-worker.md §6.
    """
    if config.offline:
        return ()
    chain: list[ports.LyricsProvider] = []
    mux = lrcmux.build_provider(base_url=config.lrcmux_url, proxy=config.https_proxy)
    if mux is not None:
        chain.append(mux)
    direct = lrclib.build_provider(base_url=config.lrclib_url, proxy=config.https_proxy)
    if direct is not None:
        chain.append(direct)
    return tuple(chain)


#: The exit status that says "restart me to take a new setting" (EX_TEMPFAIL); the container restarts on any.
EXIT_RESTART = 75


def load_model(adapters: Adapters, config: Config, kind: str, model: str) -> str | None:
    """Load an `aligner` or `asr` model now and run it once (D-15 B7), or the one line saying why not: core
    rolls the admin's change back on it, so a model this box cannot load fails at save, not mid-song."""
    try:
        if kind == "aligner":
            if config.align_model and model != config.align_model:
                return f"this worker is set to {config.align_model} by hand (ENCORE_ALIGN_MODEL)"
            if not lexical.is_calibrated(model):
                return f"{model} has no calibration row, so its words could not be graded"
            with_english = getattr(adapters.aligner, "with_english", None)
            if with_english is None:
                return "this worker cannot align"
            with_english(model).warm()
        elif kind == "asr":
            if model not in ASR_MODELS:
                return f"{model} is not a whisper checkpoint this worker accepts"
            transcriber = (
                adapters.transcriber_for(model) if adapters.transcriber_for else adapters.transcriber
            )
            warm = getattr(transcriber, "warm", None)
            if warm is None:
                return "this worker cannot transcribe"
            warm()
        else:
            return f"no model kind {kind!r}"
    except Exception as failed:  # noqa: BLE001 - every load failure is the same one line for the admin
        return f"{type(failed).__name__}: {' '.join(str(failed).split())[:200]}"
    return None


def restart_with(updates: dict[str, str]) -> None:
    """Save a boot-time setting and end the process; its supervisor starts it again with the setting."""
    overrides.write(os.environ, updates)
    print(f"[worker] restarting to apply {', '.join(sorted(updates))}", flush=True)
    os._exit(EXIT_RESTART)


def saved_device_checked(config: Config, report: hardware.Report, env: Mapping[str, str]) -> Config:
    """`config` without a device the admin saved from core that this box does not have, dropped from the
    file so it is not reloaded on every boot; the box's own pick then stands. One set by hand that this box
    does not have stops the boot (#4745), as docs/deploy promises: every job would fail at its model load.
    So does an `ENCORE_ROFORMER_DEVICE` this box lacks: every roformer job would fail."""
    if config.roformer_device is not None and not hardware.has_device(config.roformer_device, report):
        raise ConfigError(
            f"ENCORE_ROFORMER_DEVICE={config.roformer_device!r} is not on this box: the probe found "
            f"{report.accelerator}. Unset it to use roformer's default device."
        )
    if config.device is not None and env.get("ENCORE_DEVICE", "").strip():
        if hardware.has_device(config.device, report):
            return config
        found = report.accelerator + (f", {report.device_count} of them" if report.device_count else "")
        raise ConfigError(
            f"ENCORE_DEVICE={config.device!r} is not on this box: the probe found {found}. "
            "Fix the GPU passthrough, or unset ENCORE_DEVICE to use what the box has."
        )
    saved = overrides.read(env).get("ENCORE_DEVICE")
    if config.device is None or config.device != saved:
        return config
    if hardware.has_device(config.device, report):
        return config
    try:
        overrides.drop(env, "ENCORE_DEVICE")
    except OSError as failed:
        print(f"[worker] WARNING: could not forget the saved device {saved!r}: {failed}", flush=True)
    print(f"[worker] WARNING: dropped the saved device {saved!r}, which this box does not have", flush=True)
    return replace(config, device=None)


def adapters_for(adapters: Adapters, job: JobRef, config: Config) -> Adapters:
    """`adapters` with the aligner on this job's English bundle (D-15 B5), or unchanged when the job names
    none this box takes (`steps.api.aligner_of`)."""
    bundle = aligner_of(job, config.align_model)
    with_english = getattr(adapters.aligner, "with_english", None)
    if bundle is None or with_english is None:
        return adapters
    return replace(adapters, aligner=with_english(bundle))


def align_model_for(config: Config, device: str) -> str:
    """The English alignment bundle this box will align on, REFUSED HERE if nothing calibrated it.

    An uncalibrated bundle makes every emission-scale gate stand down, which is wrong for a model an operator
    typed in. The only place the check can live, and with `host.config`'s manners: docs/arch/04-alignment.md
    §5.4 and docs/arch/05-worker.md §9 (XA-06).
    """
    named = config.align_model
    if named is not None and not lexical.is_calibrated(named):
        raise ConfigError(
            f"ENCORE_ALIGN_MODEL={named!r}: {lexical.uncalibrated(named)}. Expected one of "
            f"{', '.join(lexical.calibrated_pairs())}, or leave it unset for this device's default "
            f"({ml.default_align_model(device)})."
        )
    return named or ml.default_align_model(device)


def nonlatin_routes_for(config: Config) -> dict[str, str]:
    """`{language: the bundle it aligns on}` for every non-Latin language `units.ROUTED` routes off
    whisperx's own table — the startup reading of the per-language stage-2 table (XA-21).

    A box with no transliterator for that language is NOT routed (`units.stage2_bundle`) and keeps the
    script-unit rule; only an operator who NAMED `mms-roman` with no transliterator at all is refused
    outright. MMS_FA's weights are CC-BY-NC (docs/arch/04-alignment.md §9.2, §14.2).
    """
    if "mms-roman" in config.align_experiments and not any(
        romanize.build_transliterator(code) is not None for code in romanize.BACKENDS
    ):
        raise ConfigError(
            "ENCORE_ALIGN_EXPERIMENTS=mms-roman pairs MMS_FA's 26-letter Latin vocabulary with a romanised "
            "target sequence, and this box can build no transliterator for any language: install the "
            "`romanize` extra (pypinyin, cutlet, uroman) or drop the arm."
        )
    routes = {code: units.stage2_bundle(code, config.align_experiments) for code in sorted(units.ROUTED)}
    return {code: bundle for code, bundle in routes.items() if bundle != units.OWN_BUNDLE}


def _routes_described(config: Config) -> str:
    """The per-language stage-2 table as this box resolved it, for the startup line: which arms each routed
    language gets, on which bundle, and which arms this box could not honour for want of a backend."""
    routes = nonlatin_routes_for(config)
    out = []
    for code in sorted(units.ROUTED):
        arms = ",".join(sorted(units.arms_for(code, config.align_experiments))) or "none"
        bundle = ml.align_model_name(code, None, routes)
        missing = sorted(units.unhonoured(code, config.align_experiments))
        absent = f" [no backend for {','.join(missing)}]" if missing else ""
        words = "words may publish" if lexical.is_calibrated(bundle, code) else "LINES ONLY"
        out.append(f"{code}={arms} on {bundle} ({words}){absent}")
    return "; ".join(out)


#: One S3 client per bucket core has named, built on first use.
_clients: dict[f.MediaBucket, S3Like] = {}


def _store_for(job: JobRef, client: Client) -> ArtifactStore:
    """Where this job publishes: the job's media volume, and the bucket too when core keeps media in one.
    Roots come from the JOB's media_dir, so a box serving two cores is not forced onto one layout."""
    local = LocalArtifactStore(Roots.under(job.media_dir))
    # Read loosely: a test's stand-in client (or none) is a core that named no bucket.
    where: f.MediaBucket | None = getattr(client, "media_bucket", None)
    if where is None:
        return local
    if where not in _clients:
        _clients[where] = s3_client(where)
    return ObjectArtifactStore(local, _clients[where], where)


#: The store `_dispatch` built (and hydrated through) for each job it is running, by job id.
_job_stores: dict[str, ArtifactStore] = {}


def _store_of(job: JobRef, client: Client) -> ArtifactStore:
    """The store `_dispatch` built for this job. A run DBOS resumes at boot has no `_dispatch` and may start
    before core's first welcome names the bucket, so it gets one that waits for it (`_AfterWelcome`)."""
    return _job_stores.get(job.job_id) or _AfterWelcome(job, client)


#: How long a resumed run's publish waits for core's first welcome before failing, retryably.
_WELCOME_WAIT_SEC = 300.0


class _AfterWelcome:
    """An `ArtifactStore` that picks volume or bucket at each call, once core has said which. Built before
    the welcome, `_store_for` would read "no bucket" and publish only to this box, where core never looks."""

    def __init__(self, job: JobRef, client: Client, wait_sec: float = _WELCOME_WAIT_SEC) -> None:
        self._job, self._client, self._wait_sec = job, client, wait_sec

    async def _store(self) -> ArtifactStore:
        heard: Any = getattr(self._client, "heard_core", None)
        # A thread, not the client's loop: DBOS runs a resumed workflow on a loop of its own.
        if heard is not None and not await asyncio.to_thread(heard.wait, self._wait_sec):
            raise ArtifactStoreError(f"core has not said where media goes after {self._wait_sec:.0f} s")
        return _store_for(self._job, self._client)

    async def put(self, ref: str, source: str) -> None:
        await (await self._store()).put(ref, source)

    async def placed(self, ref: str) -> None:
        await (await self._store()).placed(ref)

    async def exists(self, ref: str) -> bool:
        return await (await self._store()).exists(ref)


def _reclaim_scratch(media_dir: str, job_id: str, resumable: bool) -> None:
    """Reclaim a finished job's scratch — unless a retry could RESUME it.

    Every checkpointed step returns paths INTO scratch, so a requeue replays into those files and deleting
    them would break the one case durability exists for. `artifacts/scratch.py` has the outcome table.
    """
    if resumable:
        return
    # In a thread: the walk is hundreds of MB, and on the loop it would stall the other jobs' keepalives.
    asyncio.get_running_loop().run_in_executor(None, _release, media_dir, job_id)


def _release(media_dir: str, job_id: str) -> None:
    """Reclaim a settled job's scratch (`scratch.release` never raises, so nothing need await this)."""
    freed = scratch.release(media_dir, job_id)
    if freed > 0:
        print(f"[worker] reclaimed {freed // (1024 * 1024)} MB of scratch for {job_id}", flush=True)


def _least_free_gb(*paths: str) -> float | None:
    """The least free space across the model directories, or None when no path says."""
    free = [gb for gb in (hardware.free_disk_gb(p) for p in paths if p) if gb is not None]
    return min(free, default=None)


async def main() -> None:
    config = with_saved_worker_id(Config.from_env())
    # Before any job thread starts: glibc's arena per thread grew the worker ~100 MB a song (#5643).
    arenas = memory.cap_arenas(os.environ)
    if arenas is not None:
        print(f"[worker] MALLOC_ARENA_MAX={arenas} (set it to choose another)", flush=True)
    # Before the probe imports torch: an op mps lacks then runs on the CPU instead of failing the job.
    if hardware.enable_mps_fallback(os.environ, apple_silicon=hardware.is_apple_silicon()):
        print("[worker] PYTORCH_ENABLE_MPS_FALLBACK=1 (set it to 0 to turn off)", flush=True)
    report = hardware.probe()
    config = saved_device_checked(config, report, os.environ)
    backend = hardware.resolve_backend(config.backend, report=report, mlx_bin=config.mlx_bin)
    device = hardware.device_for(config.device, report)
    report = hardware.card_report(device, report)
    ram_gb, free_ram_gb = hardware.memory_gb()
    profile = hardware.resolve_profile(
        concurrency=None if config.auto_concurrency else config.concurrency,
        threads=config.threads,
        demucs_jobs=config.demucs_jobs,
        asr_compute=config.asr_compute,
        warmup=config.warmup,
        device=device,
        ram_gb=ram_gb,
        free_ram_gb=free_ram_gb,
        # The zoo and the other models' cache, the fuller of the two (they are one volume in the image).
        disk_gb=_least_free_gb(config.zoo_model_dir, config.cache_dir),
        warm_separator=config.warm_separator,
        vad_threads=config.vad_threads,
        emission_threads=config.emission_threads,
        asr_threads=config.asr_threads,
        asr_batch=config.asr_batch,
        cohere_batch=config.cohere_batch,
        vram_bytes=report.vram_bytes,
        backend=backend.name,
        asr_engine=config.asr_engine,
        asr_model=config.asr_model,
        asr_model_by_hand=config.asr_model_by_hand,
        cohere_available=hardware.module_available(hardware.COHERE_MODULE),
        cohere_cached=not (config.offline and ml.cohere_offline_gap()),
        offline=config.offline,
    )
    warm = bool(profile.warm_separator.count)
    # BEFORE any model loads, so torch and every demucs child run the picked thread count.
    # The probe's count stands where nothing was pinned and torch could not be asked again.
    threads = hardware.apply_threads(profile.threads.count) or report.threads
    hand_set = config.hand_set()
    # The RESOLVED values from here on, so the slots, the emission cache and the warm-up use what this box
    # picked rather than an unset env var.
    config = replace(
        config,
        concurrency=profile.concurrency.count,
        threads=threads,
        vad_threads=profile.vad_threads.count or None,
        emission_threads=profile.emission_threads.count or None,
        demucs_jobs=profile.demucs_jobs.count,
        asr_compute=profile.asr_compute,
        asr_threads=profile.asr_threads.count,
        asr_batch=profile.asr_batch.count,
        cohere_batch=profile.cohere_batch.count,
        asr_engine=profile.asr_engine.name,
        warmup=bool(profile.warmup.count),
        warm_separator=warm,
    )
    kept = hardware.resolve_align_models(config.align_models, ram_gb=ram_gb)
    config = replace(config, align_models=kept.count)
    caps = hardware.capabilities(
        backend=backend.name,
        ytdlp=config.ytdlp_bin,
        ffmpeg=config.ffmpeg_bin,
        mlx_bin=config.mlx_bin,
    )
    # Checked ONCE here rather than failed once per align job (`ml.diarizer_blocked`).
    diarize_off = ml.diarizer_blocked() if "diarize" in caps else None
    if diarize_off:
        caps = caps - {"diarize"}
    mlx_off = hardware.mlx_blocked(caps, backend=backend.name)
    caps = hardware.offered(caps, mlx_off)

    print(
        f"[worker] {config.worker_id} on {report.platform} ({report.machine}); "
        f"accelerator={report.accelerator} device={device} backend={backend.name} ({backend.why}); "
        f"capabilities={','.join(sorted(caps)) or 'NONE'}",
        flush=True,
    )
    for cap, why in mlx_off.items():
        print(f"[worker] WARNING: {cap} not offered, its engine won't start here: {why}", flush=True)
    for line in profile.lines():
        print(f"[worker] {line}", flush=True)
    # WHICH ffmpeg and WHICH align bundle, stated once at startup because nothing in `job_attempts` records
    # either, and both are properties of every artifact this box publishes. `align_model_for` is pure, so this
    # line says what `build_adapters` resolves below — and refuses an uncalibrated name before any work.
    print(f"[worker] ffmpeg {ffmpeg.describe(config.ffmpeg_bin)}", flush=True)
    print(f"[worker] align bundle {align_model_for(config, device)} (en; ENCORE_ALIGN_MODEL)", flush=True)
    print(f"[worker] align bundles kept loaded {kept.count} ({kept.why})", flush=True)
    lyrics_off = asr_off(config, config.asr_model) if "align" in caps else None
    gap = hardware.youtube_gap(config.ytdlp_config_paths) if "fetch:ytdlp" in caps else None
    # Printed as before AND sent to core in `Hello.warnings`, for the host's Ready for tonight page. Not
    # fatal: a box with no capabilities still connects and is visible, which beats a process that exits.
    faster = hardware.faster_setup(
        report, backend, device_set=config.device is not None, backend_set=config.backend is not None
    )
    notes = readiness.boot_notes(
        capabilities=caps,
        diarize_off=diarize_off,
        lyrics_off=lyrics_off,
        youtube_gap=gap,
        faster_setup=faster,
    )
    for note in notes:
        loud = note.code in ("youtube-gap", "no-capabilities", "faster-setup")
        print(f"[worker] {'WARNING: ' if loud else ''}{note.text}", flush=True)
    if gap and "yt-dlp config" in gap:
        # The paths stay on this box's console: the note core shows the host names none.
        print(f"[worker] yt-dlp configs read: {', '.join(config.ytdlp_config_paths)}", flush=True)

    dbos = _launch_dbos(config)
    adapters = build_adapters(config, device=device)
    if diarize_off:
        adapters.diarizer = None
    # The STARTUP fallback, used only when a job names no engine of its own. No `model` here on purpose:
    # there is no job to read one from, so each engine takes its own default.
    separator = separate.build_separator(
        backend.name,
        device=device,
        roformer_device=config.roformer_device,
        mlx_bin=config.mlx_bin,
        ffmpeg_bin=config.ffmpeg_bin,
        zoo_model_dir=config.zoo_model_dir,
        demucs_jobs=profile.demucs_jobs.count,
        threads=profile.separator_threads.count,
        warm=warm,
    )

    client = Client(
        config=config,
        connect=functools.partial(_connect, config=config),
        run_job=lambda assign: _run(assign, config, adapters, separator, client, dbos),
        capabilities=caps,
        backend=backend.name,
        device=device,
        # What `apply_threads` pinned, not the probe's count from before it.
        threads=threads,
        vad_threads=profile.vad_threads.count or None,
        demucs_jobs=profile.demucs_jobs.count,
        hand_set=hand_set,
        profile=hardware.profile_label(report, device, hand_set),
        host=report.to_wire(),
        warnings=notes,
        # The same providers every song asks, so a green row means songs will get their sheets.
        lyrics_check=lambda: readiness.lyrics_check(adapters.providers),
        on_settled=functools.partial(_reclaim_scratch, config.media_dir),
        stop_job=_stop,
        # Enumerated OFF the event loop after registration — 4.8 s cold, and a picker's contents must not
        # delay the handshake. None on a box without the `audiosep` extra, which skips the frame entirely.
        catalogue=zoo.announcement if hardware.module_available("audio_separator") else None,
        # D-15 B4's per-kind lists, sent by every worker.
        models=lambda capabilities: model_catalogue.model_lists(
            capabilities=capabilities,
            zoo_model_dir=config.zoo_model_dir,
            can_align=adapters.aligner is not None,
            can_transcribe=adapters.transcriber is not None,
            pinned_aligner=config.align_model,
        ),
        # D-15 B7: `worker:config` asks for a model to be loaded now, and a device or threads change restarts.
        load_model=lambda kind, model: load_model(adapters, config, kind, model),
        restart_with=restart_with,
        has_device=lambda device: hardware.has_device(device, report),
        # Cohere picked on RAM at boot keeps that bar for a slot count core sets later; set by hand, it runs.
        jobs_refusal=(
            (lambda jobs: hardware.cohere_jobs_refusal(jobs, ram_gb))
            if config.asr_engine == "cohere" and "asrEngine" not in hand_set
            else None
        ),
    )

    # ONE registration, before any job: `DBOS.workflow` mutates a global registry. The steps are supplied as
    # PROVIDERS rather than as workflow arguments because DBOS serialises its arguments into the system
    # database and a steps object holds loaded models, a socket and subprocess handles, so passing it raises
    # `PicklingError`. Only `JobRef` crosses the boundary. See docs/arch/05-worker.md §8.
    #: The loop the client serves on. A workflow DBOS resumes runs on DBOS's own loop (`_ReporterFor`), and
    #: these providers are called from inside the workflow, so the loop is captured HERE, not there.
    loop = asyncio.get_running_loop()

    def align_steps_for(job: JobRef) -> Any:
        from encore_worker.workflows.dbos_align import DbosAlignSteps  # noqa: PLC0415

        impl = AlignStepsImpl(
            config=config,
            adapters=adapters_for(adapters, job, config),
            reporter=_ReporterFor(client, loop),
            store=_store_of(job, client),
        )
        return DbosAlignSteps(impl, dbos, job_id=job.job_id)

    def stems_steps_for(job: JobRef) -> Any:
        from encore_worker.workflows.dbos_stems import DbosStemsSteps  # noqa: PLC0415

        # Built PER JOB from the job's OWN `engine` and `model` params, not once at startup from the box's
        # backend: a `stems-upgrade` job names the engine it wants, and honouring the startup backend instead
        # would publish a demucs separation as the upgrade with nothing downstream able to contradict it.
        # See docs/arch/05-worker.md §2.4. For the same reason a job that NAMES an engine or model this box
        # can't build fails, permanently, rather than taking the startup separator (#3830).
        engine, model = job.param_str("engine"), job.param_str("model")
        built = separate.build_separator(
            backend.name,
            device=device,
            roformer_device=config.roformer_device,
            mlx_bin=config.mlx_bin,
            ffmpeg_bin=config.ffmpeg_bin,
            engine=engine,
            model=model,
            zoo_model_dir=config.zoo_model_dir,
            # This job is already counted, so a song alone gets every core and the `-j` they hold.
            demucs_jobs=profile.demucs_share(len(client.running_jobs())),
            threads=profile.separator_share(len(client.running_jobs())),
            warm=warm,
        )
        if built is None and (engine or model):
            named = " ".join(f"{k} {v!r}" for k, v in (("engine", engine), ("model", model)) if v)
            raise separate.EngineUnavailable(f"this worker can't build the separator the job names ({named})")
        chosen = built or separator
        impl = SeparateStepsImpl(
            config=config,
            audio=AlignStepsImpl(config=config, adapters=adapters, reporter=_ReporterFor(client, loop)),
            reporter=_ReporterFor(client, loop),
            store=_store_of(job, client),
            separator=chosen,
            probe=adapters.probe,
            # What the CORE asked for at handshake, not what this box's env says.
            publish_stem_format=client.publish_stem_format,
            device=device,
        )
        return DbosStemsSteps(impl, dbos, job_id=job.job_id)

    durable.register(
        dbos,
        align_steps_for=align_steps_for,
        stems_steps_for=stems_steps_for,
        scratch_kept=lambda job: scratch.holds_files(job.media_dir, job.job_id),
    )

    # The SECOND reclaim mechanism, not redundant with `settled` above: it reaches the two leaks a run-end
    # hook cannot (a crash, and retries exhausting unseen). See docs/arch/05-worker.md §4.
    sweeper = asyncio.create_task(_sweep_scratch(config))
    # Off the loop and AFTER the dial starts: describing the routes imports torch, transformers and whisperx
    # (5.5 s on a warm CPU box), and nothing the handshake needs waits on a log line.
    routes = asyncio.create_task(asyncio.to_thread(_print_routes, config))
    # Off the loop and after the dial too, and NOT a gate: a job that arrives first loads what it needs
    # itself, as every job did before, the loads all taking `ML_LOCK`.
    background = [sweeper, routes]
    if profile.warmup.count:
        steps = warm_steps(config, adapters, separator, device=device)
        if profile.measure_vad and isinstance(adapters.transcriber, ml.LISTENERS):
            # After the whisper step, which loads the VAD this times.
            def measure_vad() -> None:
                # The next heartbeat tells core, so later attempts say the count that runs (#5208).
                client.vad_threads = _measure_vad(adapters, profile)

            steps.append(("voice detection threads", measure_vad))
        if warm and isinstance(separator, separate.TorchDemucs):
            # Last, so its CPU skews no timing above. Sized for a song ALONE, the first pick of an evening;
            # the 2-at-once pool is added to the same child when it is first asked for (#1753).
            lone = separate.TorchDemucs(
                model=separator.model,
                device=device,
                jobs=profile.demucs_share(1),
                threads=profile.separator_share(1),
                warm=True,
            )
            steps.append(("warm separator", lone.start_warm))
        background.append(asyncio.create_task(_warm_then_offer(steps, client)))
    try:
        await client.serve_forever()
    finally:
        for task in background:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task


def warm_steps(
    config: Config, adapters: Adapters, separator: Any, *, device: str
) -> list[tuple[str, Callable[[], object]]]:
    """What the warm-up loads, in order, each with its log name: the demucs checkpoint (a child process per
    job, so only the download can be saved), the English align bundle, and the ASR fallback's checkpoint."""
    steps: list[tuple[str, Callable[[], object]]] = []
    if isinstance(separator, separate.TorchDemucs):
        steps.append((f"demucs {separator.model} checkpoint", separator.prefetch))
    if (warm := getattr(adapters.aligner, "warm", None)) is not None:
        steps.append((align_model_for(config, device), warm))
    if (warm := getattr(adapters.transcriber, "warm", None)) is not None:
        whisper = f"whisper {config.asr_model} {config.asr_compute or ''}".strip()
        steps.append((f"cohere, {whisper}" if serves_cohere(config, config.asr_model) else whisper, warm))
    return steps


def _measure_vad(adapters: Adapters, profile: hardware.Profile) -> int:
    """Time whisperx's VAD at a quarter, half and all of the cores, each at most `VAD_THREADS_CAP`, and run
    every pyannote model at the fastest from here on (proposal 40). A job that starts before this finishes
    keeps the fallback pick. Returns the count picked."""
    transcriber = adapters.transcriber
    assert isinstance(transcriber, ml.LISTENERS)  # `main` adds this step only for one
    # The cores the profile was sized for, not its threads, which are 0 (torch's own) on an accelerator.
    counts = hardware.vad_thread_candidates(profile.cores)
    timings = transcriber.time_vad(counts, stop=hardware.vad_timing_turned)
    picked = hardware.measured_vad_threads(timings)
    transcriber.use_vad_threads(picked.count)
    if isinstance(adapters.diarizer, ml.PyannoteDiarizer):
        adapters.diarizer.use_vad_threads(picked.count)
    line = f"threads {profile.threads.count} (alignment), {picked.count} (voice detection): {picked.why}"
    print(f"[worker] {line}", flush=True)
    return picked.count


async def _warm_then_offer(steps: Sequence[tuple[str, Callable[[], object]]], client: Client) -> None:
    """Warm up off the loop, then offer the models it downloaded (#5198)."""
    await asyncio.to_thread(_warm_up, steps)
    await client.refresh_catalogue()


def _warm_up(steps: Sequence[tuple[str, Callable[[], object]]]) -> None:
    """Run each warm-up step, one line each. A failure is a log line, never a crash: the job that needs
    the model loads it again and reports its own error. A step that returns False did nothing (a job had the
    warm separator first), so its line says skipped."""
    started = time.monotonic()
    for name, step in steps:
        began = time.monotonic()
        try:
            ran = step()
        except Exception as exc:  # noqa: BLE001 - a warm-up must not take the worker down
            why = f"{type(exc).__name__}: {exc}"
            print(f"[worker] warm: {name} failed ({why}); the first job loads it", flush=True)
            continue
        if ran is False:
            print(f"[worker] warm: {name} skipped", flush=True)
            continue
        print(f"[worker] warm: {name} {time.monotonic() - began:.1f} s", flush=True)
    if steps:
        print(f"[worker] warm-up done in {time.monotonic() - started:.1f} s", flush=True)


def _print_routes(config: Config) -> None:
    """The startup line for the per-language stage-2 table. `nonlatin_routes_for` already refused a bad arm
    in `build_adapters`, before the dial, so a failure here is only a log line's."""
    try:
        print(f"[worker] non-Latin routes {_routes_described(config)}", flush=True)
    except Exception as exc:  # noqa: BLE001 - a log line must not take the worker down
        print(f"[worker] non-Latin routes not described ({type(exc).__name__}: {exc})", flush=True)


def _launch_dbos(config: Config) -> Any:
    """Start DBOS, or return None and run without durability.

    Degrading rather than exiting: durable resumption is an optimisation over restarting a job, not a
    correctness requirement, since the core already requeues. A worker that refused to start because a SQLite
    file was unwritable would take the box out of service for a feature it can work without.
    """
    try:
        from dbos import DBOS, DBOSConfig  # noqa: PLC0415 - optional at runtime
    except ImportError:
        print("[worker] dbos not installed; running without durable resumption", flush=True)
        return None
    try:
        dbos = DBOS(
            config=DBOSConfig(name="encore-worker", system_database_url=f"sqlite:///{config.dbos_db}")
        )
        durable.declare(dbos)  # before launch, which recovers in-flight runs (docs/arch/05-worker.md §8.1)
        DBOS.launch()
    except Exception as exc:  # noqa: BLE001 - see the docstring; this must not take the box down
        print(f"[worker] DBOS failed to start ({exc}); running without durable resumption", flush=True)
        return None
    print(f"[worker] durable state in {config.dbos_db}", flush=True)
    return dbos


#: The largest frame the worker reads. Nothing core sends comes near it; a larger one ends the connection.
MAX_FRAME_BYTES = 16 * 1024 * 1024


async def _connect(url: str, *, config: Config) -> Any:
    """Open the websocket, the worker token in its upgrade's header. Isolated so `Client` never imports a
    transport library."""
    import websockets  # noqa: PLC0415

    return await websockets.connect(
        url, max_size=MAX_FRAME_BYTES, additional_headers=transport_client.auth_headers(config)
    )


def _video_alongside(
    job: JobRef, config: Config, adapters: Adapters, client: Client, store: ArtifactStore
) -> tuple[asyncio.Task[str], cli.CancelToken] | None:
    """The music video's download, started beside separation, with the token that stops it (`_settled`)."""
    if adapters.fetcher is None or not video_step.wanted(job, config):
        return None
    token = cli.CancelToken()
    keep = video_step.keep_video(
        job,
        config=config,
        fetcher=cli.YtDlpVideo(config.ytdlp_bin, config.ffmpeg_bin, cancel=token),
        reporter=_ReporterFor(client),
        store=store,
        cancel=token,
    )
    return asyncio.create_task(keep), token


async def _settled(video: tuple[asyncio.Task[str], cli.CancelToken] | None) -> str:
    """The kept video's ref. Still downloading when separation ends, it is stopped: ready never waits."""
    if video is None:
        return ""
    task, token = video
    if not task.done():
        token.cancel()
    return await task


async def _sweep_scratch(config: Config, *, every_sec: float = 900.0) -> None:
    """Reclaim quiet job scratch on a timer, forever.

    Safe on a volume shared with another worker, and never lets a sweep failure stop the worker.
    See docs/arch/05-worker.md §4. Old durable runs go on the same timer, and once at boot (§8).
    """
    await _prune_durable()
    while True:
        await asyncio.sleep(every_sec)
        await _prune_durable()
        try:
            keep = await _kept_scratch()
            got = await asyncio.to_thread(scratch.sweep, config.media_dir, keep=keep)
        except Exception as exc:  # noqa: BLE001 - maintenance must never take the worker down
            print(f"[worker] scratch sweep failed ({type(exc).__name__}: {exc})", flush=True)
            continue
        if got.any_removed:
            print(
                f"[worker] swept {len(got.removed)} orphaned scratch dir(s), "
                f"{got.bytes_freed // (1024 * 1024)} MB freed; {got.kept_live} still live",
                flush=True,
            )


async def _kept_scratch(*, timeout_sec: float = 120.0) -> frozenset[str]:
    """The jobs whose scratch no sweep takes, however quiet: the ones this process runs (#3850), and the
    ones DBOS recovered at launch that core has not sent again yet. Bounded as `_prune_durable` is: past it
    the sweep skips a pass rather than sweep without knowing what is live."""
    return frozenset(cli.tokens) | await asyncio.wait_for(durable.live_jobs(), timeout_sec)


async def _prune_durable(*, timeout_sec: float = 120.0) -> None:
    """`durable.prune`, never letting a failure past it, and bounded so a hung system database cannot hold
    up the scratch sweep after it."""
    try:
        pruned = await asyncio.wait_for(durable.prune(), timeout_sec)
    except Exception as exc:  # noqa: BLE001 - maintenance must never take the worker down
        print(f"[worker] durable prune failed ({type(exc).__name__}: {exc})", flush=True)
        return
    if pruned:
        print(
            f"[worker] pruned {pruned} finished run(s) older than a week from the durable state", flush=True
        )


async def _run(
    assign: f.Assign,
    config: Config,
    adapters: Adapters,
    separator: Any,
    client: Client,
    dbos: Any,
) -> f.Complete | f.Failed:
    """Run one assigned job and build its terminal frame, wrapped in a progress keepalive.

    The keepalive is a correctness requirement, not a nicety: `job:progress` doubles as the core's lease
    refresh, so without it a long step is revoked mid-job. See docs/arch/05-worker.md §7.
    """
    job = JobRef(
        job_id=assign.job_id,
        media_id=assign.media_id,
        # The volume is a property of THIS host, so this box's config is the authority.
        media_dir=config.media_dir,
        source_uri=assign.source_uri,
        params=assign.params or {},
    )
    # Set BEFORE the keepalive task exists, so every task and thread this job starts carries it.
    token = cli.token_for(job.job_id)
    cli.runners.add(job.job_id)
    bound = cli.current_token.set(token)
    # One task per job, cancelled in `finally` below.
    keeper = asyncio.create_task(
        transport_client.keepalive(
            client,
            job.job_id,
            _STAGE_FOR.get(assign.action, Stage.SEPARATING),
            every_sec=config.keepalive_sec,
            ceiling_sec=config.job_ceiling_sec,
        )
    )
    started = time.monotonic()
    try:
        frame = await _dispatch(assign, job, config, adapters, separator, client, dbos)
    finally:
        # Taken whatever happened, so a failed job's seconds never wait for an id that will not complete.
        stages = stage_clock.take(job.job_id)
        cli.current_token.reset(bound)
        keeper.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await keeper
        # A cancelled run leaves its token for `_stop`, which runs after this unwinds.
        task = asyncio.current_task()
        if task is None or not task.cancelling():
            cli.tokens.pop(job.job_id, None)
            cli.runners.discard(job.job_id)
    if not isinstance(frame, f.Complete) or frame.stages is not None:
        return frame
    # A fetch runs no durable steps: its one stage is the whole job.
    spent = stages or ({"stage": assign.action, "ms": round((time.monotonic() - started) * 1000)},)
    return replace(frame, stages=spent)


#: How long a stop waits before it says the job's work is still running. It goes on waiting: a SIGKILLed
#: child is reaped in milliseconds, so what outlives this is in-process work (the zoo), which holds the box.
_STOP_WAIT_SEC = 10.0

#: How long a stop waits on the system database to cancel the workflow before killing the children anyway,
#: as `_prune_durable` bounds its own call: a hung database must not leave a taken-back job running.
_CANCEL_WAIT_SEC = 30.0


async def _stop(job_id: str) -> None:
    """Stop a job the core took back: its workflow first, so DBOS starts no further step, then its children.

    Returns once the job's work has ended (its `run` children and any in-process call counted by
    `cli.in_job`), which is what keeps the slot counted until then (WK-02).
    """
    token = cli.tokens.pop(job_id, None)
    cli.runners.discard(job_id)
    try:
        await asyncio.wait_for(durable.cancel(job_id), _CANCEL_WAIT_SEC)
    except Exception as exc:  # noqa: BLE001 - the children must still be killed (TimeoutError included)
        print(
            f"[worker] job {job_id}: could not cancel its workflow ({type(exc).__name__}: {exc})", flush=True
        )
    if token is None:
        return
    token.cancel()
    if await asyncio.to_thread(token.wait_idle, _STOP_WAIT_SEC):
        return
    print(
        f"[worker] job {job_id}: still running {_STOP_WAIT_SEC:.0f}s after its stop; holding its slot",
        flush=True,
    )
    await asyncio.to_thread(token.wait_idle, None)


#: The stage a keepalive reports for each action, so the phone shows the right word while a long step runs.
_STAGE_FOR = {
    "fetch": Stage.DOWNLOADING,
    "stems": Stage.SEPARATING,
    "stems-upgrade": Stage.SEPARATING,
    "stems-remake": Stage.SEPARATING,
    "align": Stage.ALIGNING,
    "align-remake": Stage.ALIGNING,
    "shift": Stage.SEPARATING,
}


async def _dispatch(
    assign: f.Assign,
    job: JobRef,
    config: Config,
    adapters: Adapters,
    separator: Any,
    client: Client,
    dbos: Any,
) -> f.Complete | f.Failed:
    """The action-to-workflow mapping, split from `_run` so the keepalive wraps every branch.

    An unknown action fails NON-retryably: the core should not have routed it, and three attempts cannot
    teach this worker a new verb.
    """
    try:
        store = _store_for(job, client)
        # A fetch reads nothing of the song's; every other job reads what earlier ones made.
        if isinstance(store, ObjectArtifactStore) and assign.action != "fetch":
            await store.hydrate(job.media_id, job.source_uri)
    except ArtifactStoreError as exc:
        return f.Failed(config.worker_id, job.job_id, str(exc), retryable=True)
    # The steps providers (`align_steps_for`, `stems_steps_for`) take only the job: they find this store here.
    _job_stores[job.job_id] = store
    try:
        return await _dispatch_with(store, assign, job, config, adapters, separator, client)
    finally:
        _job_stores.pop(job.job_id, None)
        await asyncio.to_thread(memory.release_after_job)
        print(f"[worker] job {job.job_id} {assign.action} done; memory {memory.usage()}", flush=True)


async def _dispatch_with(
    store: ArtifactStore,
    assign: f.Assign,
    job: JobRef,
    config: Config,
    adapters: Adapters,
    separator: Any,
    client: Client,
) -> f.Complete | f.Failed:
    if assign.action in ("align", "align-remake"):
        aligned = await durable.align(job)
        if aligned.abandoned:
            # As for stems: a refusal is not a completion. Sent as one, core settled the lyrics gate as
            # "align ran and found no lyrics" for a job nobody finished.
            return f.Failed(config.worker_id, job.job_id, aligned.why, retryable=True)
        listener = getattr(adapters, "transcriber", None)
        vad = listener.vad_threads if isinstance(listener, ml.LISTENERS) else 0
        return _align_completion(job, config, aligned, device=client.device, vad_threads=vad)

    if assign.action in ("stems", "stems-upgrade", "stems-remake"):
        # A first separation also keeps the music video when asked, ALONGSIDE it, so it never delays ready.
        video = _video_alongside(job, config, adapters, client, store) if assign.action == "stems" else None
        try:
            separated = await durable.stems(job)
        finally:
            kept = await _settled(video)
        return _stems_completion(job, config, separated, separator, video=kept)

    if assign.action == "fetch":
        # Fetch is deliberately NOT durable: one download, whose retry is cheaper than its bookkeeping.
        fetched = await run_fetch(
            job,
            FetchStepsImpl(
                config=config,
                audio=AlignStepsImpl(config=config, adapters=adapters, reporter=_ReporterFor(client)),
                reporter=_ReporterFor(client),
                store=store,
                # Built per fetch: it holds no models and no socket, so there is nothing to amortise.
                annotator=musicbrainz.build_client() if config.annotate else None,
            ),
        )
        return _fetch_completion(job, config, fetched)

    if assign.action == "shift":
        shifter = FfmpegEncoder(config.ffmpeg_bin)
        shifts = await run_shift(job, store=store, shifter=shifter, owner=_ReporterFor(client))
        made_from = job.param_str("instrumentalRef") or ""
        return f.Complete(config.worker_id, job.job_id, media_uri=made_from, artifacts=shifts)

    return f.Failed(
        worker_id=config.worker_id,
        job_id=job.job_id,
        error=f"this worker has no workflow for action {assign.action!r}",
        retryable=False,
    )


class _ReporterFor:
    """Adapts `Client` to the narrow `Reporter` a step is allowed to use, on the CLIENT's loop.

    A step must not be able to send arbitrary frames — `job:accept` from inside an alignment would corrupt the
    conversation — so this exposes exactly four methods. DBOS runs a workflow IT resumes on its own background
    loop in another thread, while the socket and the ownership event belong to the loop `serve_forever` runs:
    awaited from the other loop, a send is swallowed and `confirm_ownership` raises on an event bound to the
    wrong loop, failing the publish. So a call from another loop is handed to the client's.
    """

    def __init__(self, client: Client, loop: asyncio.AbstractEventLoop | None = None) -> None:
        self._client = client
        #: The loop the client serves on: given by the composition root, else the one constructing this
        #: (`_run`, which the client itself calls from that loop).
        self._loop = loop if loop is not None else asyncio.get_running_loop()

    async def _on_client_loop(self, call: Coroutine[Any, Any, _T]) -> _T:
        if asyncio.get_running_loop() is self._loop:
            return await call
        return await asyncio.wrap_future(asyncio.run_coroutine_threadsafe(call, self._loop))

    async def progress(self, job_id: str, stage: Any, pct: int) -> None:
        await self._on_client_loop(self._client.progress(job_id, stage, pct))

    async def state(
        self, job_id: str, state: str, attempt: int, verdict: str, why: str, knob: str | None
    ) -> None:
        await self._on_client_loop(self._client.state(job_id, state, attempt, verdict, why, knob))

    async def confirm_ownership(self, job_id: str, *, timeout_sec: float = 10.0) -> bool:
        return await self._on_client_loop(self._client.confirm_ownership(job_id, timeout_sec=timeout_sec))

    def explain_ownership(self, job_id: str) -> str:
        return self._client.ownership.explain(job_id)


if __name__ == "__main__":
    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(main())
