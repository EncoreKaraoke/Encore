"""Per-job scratch: where it lives, and the TWO mechanisms that reclaim it.

SCRATCH IS BIG: every job decodes its source to WAV and every separation writes raw stems beside it, hundreds
of megabytes a song, and nothing used to delete any of it. TWO MECHANISMS, because neither alone is
sufficient: `release()` at the END OF A RUN, when the outcome is known, and `sweep()` PERIODICALLY, for the
outcomes no run-end hook can see — a crash, and retries exhausting. Releasing on every run is the obvious
design and silently breaks resumption, every checkpointed step returning PATHS INTO SCRATCH rather than bytes
(XW-08).

The outcome table, and why the sweep is safe on a shared volume (`MIN_AGE_SEC` against a directory's NEWEST
file, rather than a registry of "my" job ids): `docs/arch/05-worker.md` §4.
"""

from __future__ import annotations

import os
import shutil
import time
from collections.abc import Collection
from dataclasses import dataclass

from encore_worker.artifacts import keys

#: Seconds a job directory must sit untouched before `sweep` may remove it. Generous on purpose: too early
#: destroys a live job's work, too late costs some disk for an hour.
MIN_AGE_SEC = 3600.0

#: The one storage class this touches, deliberately not env-overridable (docs/arch/05-worker.md §4).
WORK = "work"


@dataclass(frozen=True, slots=True)
class Reclaimed:
    """What one sweep did. Returned rather than logged so a caller decides whether it is worth saying."""

    removed: tuple[str, ...] = ()
    kept_live: int = 0
    bytes_freed: int = 0

    @property
    def any_removed(self) -> bool:
        return bool(self.removed)


def work_root(media_dir: str) -> str:
    return os.path.join(media_dir, WORK)


def job_dir(media_dir: str, job_id: str) -> str:
    """The job's scratch dir. The id comes off the wire, so `..`, a separator or an absolute path is refused
    (`keys.UnsafeSegment`) rather than joined, or `release` would delete outside `work/` (#3849)."""
    return os.path.join(work_root(media_dir), keys.segment(job_id, "job id"))


def holds_files(media_dir: str, job_id: str) -> bool:
    """Does the job's scratch hold a file, so a resumed run has something to replay into? A directory with
    none does not: a run that stopped before writing, or one a sweep has not taken yet."""
    try:
        path = job_dir(media_dir, job_id)
    except keys.UnsafeSegment:
        return False
    return _newest_mtime(path) is not None


def release(media_dir: str, job_id: str) -> int:
    """Delete one job's scratch now. Returns the bytes freed, 0 when there was nothing.

    Called ONLY for an outcome that cannot resume (docs/arch/05-worker.md §4), and never raises: the sweep
    gets later whatever this could not remove.
    """
    try:
        path = job_dir(media_dir, job_id)
    except keys.UnsafeSegment:
        return 0
    if not os.path.isdir(path):
        return 0
    size = _size_of(path)
    try:
        shutil.rmtree(path)
    except OSError:
        # A file held open by a lingering subprocess, or a permission problem on a shared volume. The sweep
        # retries it once the directory goes quiet, so this is a deferral rather than a loss.
        return 0
    return size


def sweep(
    media_dir: str,
    *,
    min_age_sec: float = MIN_AGE_SEC,
    now: float | None = None,
    keep: Collection[str] = (),
) -> Reclaimed:
    """Reclaim every job directory that has been quiet for `min_age_sec`, except the jobs named in `keep`.

    Idempotent and safe on a timer; `now` is injectable. Age is the NEWEST file's mtime (`_newest_mtime`).
    `keep` is the jobs this worker runs or DBOS recovered: a separation writes nothing between decode and its
    stems, which can take over an hour (#3850).
    shortcut: another worker's jobs on a shared volume are judged by age alone; upgrade if that bites.
    """
    root = work_root(media_dir)
    if not os.path.isdir(root):
        return Reclaimed()

    at = time.time() if now is None else now
    removed: list[str] = []
    freed = 0
    live = 0
    for name in sorted(os.listdir(root)):
        path = os.path.join(root, name)
        if not os.path.isdir(path):
            continue
        if name in keep:
            live += 1
            continue
        touched = _newest_mtime(path)
        if touched is None:
            # No files: nothing to lose, but it waits out the same quiet by its own mtime. A job that made it
            # after `keep` was read, or another worker's on a shared volume, is about to write into it.
            with _ignoring_oserror():
                if at - os.stat(path).st_mtime < min_age_sec:
                    live += 1
                else:
                    shutil.rmtree(path)
                    removed.append(name)
            continue
        if at - touched < min_age_sec:
            live += 1
            continue
        size = _size_of(path)
        try:
            shutil.rmtree(path)
        except OSError:
            continue  # still held; try again next sweep
        removed.append(name)
        freed += size
    return Reclaimed(removed=tuple(removed), kept_live=live, bytes_freed=freed)


def _newest_mtime(path: str) -> float | None:
    """The most recent mtime anywhere under `path`, or None when it holds no files.

    Walks rather than stat-ing the directory, whose own mtime changes only when an entry is added or removed:
    a job writing steadily into an existing file would look untouched and be swept out from under itself.
    """
    newest: float | None = None
    for root, _dirs, files in os.walk(path):
        for name in files:
            with _ignoring_oserror():
                seen = os.stat(os.path.join(root, name)).st_mtime
                newest = seen if newest is None else max(newest, seen)
    return newest


def _size_of(path: str) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for name in files:
            with _ignoring_oserror():
                total += os.stat(os.path.join(root, name)).st_size
    return total


class _ignoring_oserror:
    """A file vanishing mid-walk is NORMAL here — another sweep or a job's own cleanup races this one — and
    skipping the entry beats a measurement crashing a reclaim."""

    def __enter__(self) -> None:
        return None

    def __exit__(self, exc_type: object, exc: object, tb: object) -> bool:
        return isinstance(exc, OSError)
