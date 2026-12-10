"""The muted music video a first separation can keep for the TV's backdrop (proposal 31, PR 3).

Run ALONGSIDE separation, never before it: the fetch completes as it always did, and the video has the whole
separation to arrive, so it costs pick-to-ready nothing. Best effort: every failure is recorded and keeps
nothing, and the song becomes ready as it would have. docs/SERVER.md, "A music video is kept only when asked".
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os

from encore_worker.adapters.cli import CancelToken
from encore_worker.adapters.ports import VideoFetcher
from encore_worker.artifacts import keys
from encore_worker.artifacts.ports import ArtifactStore
from encore_worker.artifacts.scratch import job_dir
from encore_worker.host.config import Config
from encore_worker.steps.align_steps import Reporter
from encore_worker.steps.records import JobRef

STATE = "video"
#: Why nothing was kept when the song has no music video: an album-cover still doesn't count (#1629).
NO_VIDEO = "no H.264 music video at 480p or less"


def wanted(job: JobRef, config: Config) -> bool:
    """Asked for by the job (`video: true`, a boolean only) or set on this box by hand."""
    return job.params.get("video") is True or config.save_music_videos


def watch_url(job: JobRef) -> str | None:
    """Where the video comes from: the watch URL, never a library file, which has none."""
    if job.param_str("fetcher") == "local":
        return job.param_str("remoteUri")
    return job.source_uri or None


async def keep_video(
    job: JobRef,
    *,
    config: Config,
    fetcher: VideoFetcher,
    reporter: Reporter,
    store: ArtifactStore,
    cancel: CancelToken | None = None,
) -> str:
    """The video's ref once kept at `video_key`, its brightness at `video_luma_key`; else "". NEVER RAISES.

    `cancel` stops the download when separation finishes first, so a stop reads as one (#1622).
    """
    source = watch_url(job)
    if not wanted(job, config) or not source:
        return ""
    ref = keys.video_key(job.media_id)
    try:
        # A requeued job: kept by its earlier attempt (asked of the store: hydrate skips videos).
        if await store.exists(ref):
            return ref
        scratch = os.path.join(job_dir(job.media_dir, job.job_id), "video")
        os.makedirs(scratch, exist_ok=True)
        found = await asyncio.to_thread(fetcher.fetch, source, scratch)
        if found is None:
            if cancel is not None and cancel.cancelled:
                await reporter.state(job.job_id, STATE, 0, "stopped", "separation finished first", None)
            else:
                await reporter.state(job.job_id, STATE, 0, "none", NO_VIDEO, None)
            return ""
        path, luma = found
        if not await reporter.confirm_ownership(job.job_id):
            # Dropped is dropped: a note that fails to send must not land as "failed" by the handler below.
            with contextlib.suppress(Exception):
                await reporter.state(
                    job.job_id, STATE, 0, "dropped", reporter.explain_ownership(job.job_id), None
                )
            return ""
        # The brightness first: a video in the store then always has its own, so a requeue that finds the
        # video (above) never keeps one without it, and a brightness that fails to land keeps no video.
        if luma is not None:
            measured = os.path.join(scratch, "luma.json")
            with open(measured, "w", encoding="utf-8") as handle:
                json.dump({"lumaMean": luma.mean, "lumaPeak": luma.peak}, handle)
            await store.put(keys.video_luma_key(job.media_id), measured)
        await store.put(ref, path)
        size = os.path.getsize(os.path.join(job.media_dir, ref))
    except Exception as exc:  # noqa: BLE001 - an S3 error, an out-of-memory kill, a full disk: never the song's
        await _failed(job, reporter, exc)
        return ""
    brightness = "unmeasured" if luma is None else f"luma {luma.mean:.2f}, brightest {luma.peak:.2f}"
    # Kept is kept: a lost note must not drop the ref of a video already in the store.
    with contextlib.suppress(Exception):
        await reporter.state(job.job_id, STATE, 0, "kept", f"{size} bytes, {brightness}", None)
    return ref


async def _failed(job: JobRef, reporter: Reporter, exc: Exception) -> None:
    """The failure, on the job's trail. A reporter that fails too is swallowed: still never the song's."""
    try:
        await reporter.state(job.job_id, STATE, 0, "failed", f"{type(exc).__name__}: {exc}"[:300], None)
    except Exception:  # noqa: BLE001
        print(f"[video] {job.job_id}: {type(exc).__name__}: {exc}", flush=True)
