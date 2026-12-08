"""#3850: the periodic scratch sweep never deletes the scratch of a job this worker is still running.

`scratch.sweep` removes any `work/<job>` whose newest file is older than `MIN_AGE_SEC` (an hour). A
separation writes `input.wav` at decode and then nothing into the job directory until it finishes, and the
6 h job ceiling exists for a slow CPU zoo pass, so a separation past the hour had its scratch `rmtree`d
under it. `cli.tokens` holds every job this process is running; the sweep now keeps those. No network or
models.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import time
from dataclasses import replace
from pathlib import Path

from encore_worker import __main__ as wm
from encore_worker.adapters import cli
from encore_worker.artifacts import scratch
from encore_worker.host.config import Config


def _quiet_job(media: Path, job_id: str, age_sec: float) -> Path:
    """A job's scratch holding only its decoded input, last written `age_sec` ago."""
    job = media / "work" / job_id
    job.mkdir(parents=True)
    wav = job / "input.wav"
    wav.write_bytes(b"RIFF" + b"\0" * 1024)
    old = time.time() - age_sec
    os.utime(wav, (old, old))
    return wav


def test_sweep_keeps_a_named_running_job_and_reclaims_a_quiet_finished_one(tmp_path: Path) -> None:
    running = _quiet_job(tmp_path, "job-sep", 3660)
    finished = _quiet_job(tmp_path, "job-old", 3660)

    got = scratch.sweep(str(tmp_path), keep={"job-sep"})

    assert running.exists()
    assert not finished.exists()
    assert got.removed == ("job-old",)
    assert got.kept_live == 1


async def test_the_timer_keeps_the_scratch_of_a_job_this_worker_is_still_running(tmp_path: Path) -> None:
    media = tmp_path / "media"
    # Decoded 61 minutes ago; the separator has been running ever since and has written nothing yet.
    wav = _quiet_job(media, "job-sep", 3660)

    cli.tokens["job-sep"] = cli.CancelToken()  # what `_run` sets for every job it is running
    sweeper = asyncio.create_task(wm._sweep_scratch(replace(Config(), media_dir=str(media)), every_sec=0.0))
    try:
        for _ in range(20):
            await asyncio.sleep(0.01)
    finally:
        sweeper.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await sweeper
        cli.tokens.pop("job-sep", None)

    assert wav.exists(), "the sweep deleted the scratch of a job still separating on this worker"
