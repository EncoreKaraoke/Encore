"""Scratch reclamation: the run-end release, the periodic sweep, and the case that must NOT be reclaimed.

THE CENTRAL PROPERTY, and the one an "always delete at the end" design gets wrong: a RETRYABLE failure's
scratch must survive. Every checkpointed step returns paths into scratch, so a requeue resumes from a
checkpoint holding them — and it is the expensive case, a 45-minute separation whose output would be gone.
Several tests below exist only to pin that asymmetry.
"""

from __future__ import annotations

import os
import time
from dataclasses import replace
from pathlib import Path

import pytest

from encore_worker.artifacts import keys, scratch
from encore_worker.steps.api import attempt_ref
from encore_worker.steps.records import JobRef


def a_job(media: Path, job_id: str, *, files: int = 2, size: int = 1024) -> Path:
    """A scratch directory that looks like a real one: nested, with bytes in it."""
    path = media / "work" / job_id
    (path / "demucs" / "htdemucs").mkdir(parents=True, exist_ok=True)
    for i in range(files):
        (path / "demucs" / "htdemucs" / f"stem{i}.wav").write_bytes(b"x" * size)
    (path / "input.wav").write_bytes(b"y" * size)
    return path


def age(path: Path, seconds: float) -> None:
    """Backdate every file so the directory reads as quiet. Applied to FILES, because that is what the sweep
    measures — see `test_a_directory_is_aged_by_its_newest_file`."""
    old = time.time() - seconds
    for root, _dirs, files in os.walk(path):
        for name in files:
            os.utime(os.path.join(root, name), (old, old))


# ── paths ────────────────────────────────────────────────────────────────────────────────────────


def test_scratch_lives_under_the_work_class(tmp_path: Path) -> None:
    """`work/` and not `derived/`, because scratch is transient: core's retention sweeps `derived/` by ref and
    would never enumerate these, so a ref pointing here is a file nothing can clean up."""
    assert scratch.job_dir(str(tmp_path), "j1") == str(tmp_path / "work" / "j1")


# ── release: the run-end hook ─────────────────────────────────────────────────────────────────────


def test_release_removes_one_jobs_scratch(tmp_path: Path) -> None:
    path = a_job(tmp_path, "j1")
    freed = scratch.release(str(tmp_path), "j1")
    assert not path.exists()
    assert freed > 0


def test_release_leaves_other_jobs_alone(tmp_path: Path) -> None:
    """Concurrency > 1 means a sibling job is mid-separation while this one ends."""
    a_job(tmp_path, "j1")
    other = a_job(tmp_path, "j2")
    scratch.release(str(tmp_path), "j1")
    assert other.exists()


def test_release_is_a_noop_for_a_job_with_no_scratch(tmp_path: Path) -> None:
    """A job that failed before writing anything, or one already released. Must not raise — it runs in a
    `finally`, where an exception would turn a finished job into a failed one."""
    assert scratch.release(str(tmp_path), "never-ran") == 0


def test_release_does_not_raise_when_the_directory_cannot_be_removed(tmp_path: Path) -> None:
    """A file held open by a lingering subprocess, or a permission problem on a shared volume. Deferring to
    the sweep is right; failing the job is not."""
    a_job(tmp_path, "j1")
    import unittest.mock

    with unittest.mock.patch("shutil.rmtree", side_effect=OSError("busy")):
        assert scratch.release(str(tmp_path), "j1") == 0
    assert (tmp_path / "work" / "j1").exists(), "left for the sweep rather than half-removed"


def _volume(tmp_path: Path) -> Path:
    media = tmp_path / "media"
    (media / "audio").mkdir(parents=True)
    (media / "audio" / "m1.webm").write_bytes(b"the only copy")
    (media / "meta").mkdir()
    (media / "meta" / "m1.json").write_text("{}")
    a_job(media, "job-1")
    return media


@pytest.mark.parametrize("job_id", ["..", "../audio", "../meta", "a/../../b", "."])
def test_release_never_deletes_outside_the_work_root(tmp_path: Path, job_id: str) -> None:
    """#3849: the id comes off the wire. `..` would delete the whole volume, `../audio` every original."""
    media = _volume(tmp_path)
    assert scratch.release(str(media), job_id) == 0
    assert (media / "audio" / "m1.webm").read_bytes() == b"the only copy"
    assert (media / "meta" / "m1.json").exists()
    assert (media / "work" / "job-1").exists()


def test_release_of_an_absolute_job_id_stays_under_the_work_root(tmp_path: Path) -> None:
    media = _volume(tmp_path)
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    (elsewhere / "keep.txt").write_text("not scratch")
    assert scratch.release(str(media), str(elsewhere)) == 0
    assert (elsewhere / "keep.txt").exists()


@pytest.mark.parametrize("job_id", ["", ".", "..", "../audio", "/etc", "a/../../b", "a\\b", "a\0b"])
def test_job_dir_refuses_an_id_that_is_not_one_segment_and_no_retry_fixes_it(
    tmp_path: Path, job_id: str
) -> None:
    with pytest.raises(keys.UnsafeSegment) as refused:
        scratch.job_dir(str(tmp_path), job_id)
    assert refused.value.retryable is False


def test_job_dir_keeps_the_ids_core_sends(tmp_path: Path) -> None:
    for job_id in ("01JABCDEFGHJKMNPQRSTVWXYZ0", "enc-test-abc-stems", "s_1.v2"):
        assert scratch.job_dir(str(tmp_path), job_id) == os.path.join(str(tmp_path), "work", job_id)


def test_an_align_attempt_ref_refuses_a_job_id_or_media_id_that_leaves_its_folder() -> None:
    """#3942 review: `attempt_ref` built `work/{job_id}` raw."""
    ok = JobRef(job_id="j1", media_id="m1", media_dir="/media")
    assert attempt_ref(ok, "manual-word.json") == "work/j1/lyrics/m1-manual-word.json"
    for job in (replace(ok, job_id=".."), replace(ok, job_id="../audio"), replace(ok, media_id="../m1")):
        with pytest.raises(keys.UnsafeSegment):
            attempt_ref(job, "manual-word.json")


@pytest.mark.parametrize("media_id", ["", ".", "..", "../m1", "/etc/passwd", "a\\b", "a\0b"])
def test_every_store_key_refuses_a_media_id_that_is_not_one_segment(media_id: str) -> None:
    """#3942 review: a media id goes into every store key, so `../../x` would write outside its class."""
    builders = (
        keys.audio_key,
        keys.instrumental_key,
        keys.vocals_key,
        keys.guide_mix_key,
        keys.lyrics_key,
        keys.manual_lyrics_key,
        keys.video_key,
        keys.video_luma_key,
        keys.visual_key,
        keys.meta_key,
        lambda m: keys.lyrics_candidate_key(m, "lrclib", "word"),
        lambda m: keys.lyrics_store_ref(m, "x.json"),
        lambda m: keys.raw_caption_key(m, "captions"),
    )
    for build in builders:
        with pytest.raises(keys.UnsafeSegment) as refused:
            build(media_id)
        assert refused.value.retryable is False
    assert keys.meta_key("yt-abc_123") == "meta/yt-abc_123.json"


# ── sweep: the periodic reclaim ───────────────────────────────────────────────────────────────────


def test_sweep_removes_a_quiet_directory(tmp_path: Path) -> None:
    """The crash case: no code ran to release it, so this is the only thing that ever will."""
    path = a_job(tmp_path, "orphan")
    age(path, scratch.MIN_AGE_SEC * 2)
    got = scratch.sweep(str(tmp_path))
    assert got.removed == ("orphan",)
    assert not path.exists()
    assert got.bytes_freed > 0


def test_sweep_never_touches_a_live_directory(tmp_path: Path) -> None:
    """THE property that makes this safe on a volume shared with another worker. A live job writes
    continuously, so its scratch is always fresher than the threshold — which is why an age check is the right
    test rather than a registry of "my" job ids, blind to the other worker's orphans."""
    live = a_job(tmp_path, "running-right-now")
    got = scratch.sweep(str(tmp_path))
    assert got.removed == ()
    assert got.kept_live == 1
    assert live.exists()


def test_a_directory_is_aged_by_its_newest_file(tmp_path: Path) -> None:
    """NOT by the directory's own mtime, which only changes when an entry is added or removed. A job writing
    steadily into an existing file would look untouched and be swept out from under itself.
    """
    path = a_job(tmp_path, "j1")
    age(path, scratch.MIN_AGE_SEC * 2)
    # One fresh write, deep inside — exactly what a long separation looks like.
    (path / "demucs" / "htdemucs" / "stem0.wav").write_bytes(b"new bytes")

    got = scratch.sweep(str(tmp_path))
    assert got.removed == (), "a directory with one fresh file is still live"
    assert path.exists()


def _backdate_dirs(path: Path, seconds: float) -> None:
    old = time.time() - seconds
    for root, dirs, _files in os.walk(path, topdown=False):
        for name in dirs:
            os.utime(os.path.join(root, name), (old, old))
    os.utime(path, (old, old))


def test_sweep_removes_a_quiet_empty_directory(tmp_path: Path) -> None:
    """Litter with nothing to lose. It has no files, so it is aged by its own mtime — and that must not read
    as "live forever". Empty folders under it go too."""
    empty = tmp_path / "work" / "empty"
    (empty / "video").mkdir(parents=True)
    _backdate_dirs(empty, scratch.MIN_AGE_SEC + 60)
    got = scratch.sweep(str(tmp_path))
    assert got.removed == ("empty",)
    assert not empty.exists()


def test_sweep_leaves_a_job_dir_made_a_moment_ago(tmp_path: Path) -> None:
    """A job that made its scratch after `keep` was read, or another worker's on a shared volume, has not
    written its first file yet. Removed, the job's next write lands in a folder that is gone."""
    fresh = tmp_path / "work" / "just-started"
    fresh.mkdir(parents=True)
    got = scratch.sweep(str(tmp_path))
    assert got.removed == ()
    assert got.kept_live == 1
    assert fresh.is_dir()


def test_scratch_with_no_files_is_nothing_a_resume_could_replay_into(tmp_path: Path) -> None:
    """What `durable._run_id` is told: a fork past the recorded steps needs their files, so a folder holding
    none (a run stopped before writing) restarts at step 1, as a missing one does."""
    assert not scratch.holds_files(str(tmp_path), "gone")
    (tmp_path / "work" / "bare" / "video").mkdir(parents=True)
    assert not scratch.holds_files(str(tmp_path), "bare")
    a_job(tmp_path, "full")
    assert scratch.holds_files(str(tmp_path), "full")
    assert not scratch.holds_files(str(tmp_path), "../escape")


def test_sweep_is_a_noop_with_no_work_directory(tmp_path: Path) -> None:
    """A worker that has never run a job, or a fresh volume."""
    assert scratch.sweep(str(tmp_path)) == scratch.Reclaimed()


def test_sweep_ignores_stray_files_at_the_work_root(tmp_path: Path) -> None:
    """Only directories are job scratch. Deleting an unexpected file would be destroying something this module
    does not understand."""
    (tmp_path / "work").mkdir()
    stray = tmp_path / "work" / "notes.txt"
    stray.write_text("something an operator left")
    scratch.sweep(str(tmp_path))
    assert stray.exists()


def test_sweep_is_idempotent(tmp_path: Path) -> None:
    path = a_job(tmp_path, "j1")
    age(path, scratch.MIN_AGE_SEC * 2)
    first = scratch.sweep(str(tmp_path))
    second = scratch.sweep(str(tmp_path))
    assert first.removed == ("j1",)
    assert second.removed == ()


def test_the_threshold_is_injectable(tmp_path: Path) -> None:
    """So a test does not have to wait an hour, and so an operator could tighten it on a small disk."""
    path = a_job(tmp_path, "j1")
    age(path, 10.0)
    assert scratch.sweep(str(tmp_path), min_age_sec=3600.0).removed == ()
    assert scratch.sweep(str(tmp_path), min_age_sec=5.0).removed == ("j1",)
    assert not path.exists()


def test_a_busy_directory_is_retried_next_sweep(tmp_path: Path) -> None:
    """Held open now does not mean held open forever. Skipping and retrying beats reporting a failure nobody
    can act on."""
    path = a_job(tmp_path, "j1")
    age(path, scratch.MIN_AGE_SEC * 2)
    import unittest.mock

    with unittest.mock.patch("shutil.rmtree", side_effect=OSError("busy")):
        assert scratch.sweep(str(tmp_path)).removed == ()
    assert path.exists()
    assert scratch.sweep(str(tmp_path)).removed == ("j1",), "the next sweep gets it"


def test_sweep_reports_what_it_did(tmp_path: Path) -> None:
    """Returned rather than logged, so the caller decides whether it is worth saying — a sweep that removed
    nothing should be silent, and one that freed gigabytes should not be."""
    old = a_job(tmp_path, "old", size=4096)
    age(old, scratch.MIN_AGE_SEC * 2)
    a_job(tmp_path, "live")

    got = scratch.sweep(str(tmp_path))
    assert got.any_removed
    assert got.removed == ("old",)
    assert got.kept_live == 1
    assert got.bytes_freed >= 4096 * 3


# ── the asymmetry the transport enforces ──────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("resumable", "should_survive"),
    [
        (True, True),  # retryable failure: a requeue RESUMES from a checkpoint holding these paths
        (False, False),  # published, or a terminal failure: nothing will resume
    ],
)
def test_the_settled_hook_keeps_scratch_only_when_a_retry_could_resume(
    tmp_path: Path, resumable: bool, should_survive: bool
) -> None:
    """The decision table, exercised through the shape `__main__` wires in.

    This is the asymmetry an "always delete at the end of a run" design gets wrong. Durability made it
    stricter, not looser: the old worker preserved scratch in case a retry re-ran from the top, and this one
    needs it because a retry deliberately does NOT re-run — it replays a checkpoint whose `AudioRef` points
    straight into this directory.
    """
    path = a_job(tmp_path, "j1")

    def settled(job_id: str, is_resumable: bool) -> None:
        if not is_resumable:
            scratch.release(str(tmp_path), job_id)

    settled("j1", resumable)
    assert path.exists() is should_survive
