"""A settled job's scratch is reclaimed in a thread, never on the event loop, and only when nothing can resume
it (#3831)."""

from __future__ import annotations

import asyncio
import threading

import pytest

from encore_worker import __main__ as entry
from encore_worker.artifacts import scratch


async def test_scratch_is_reclaimed_off_the_loop_unless_resumable(monkeypatch: pytest.MonkeyPatch) -> None:
    released: list[tuple[str, str, int]] = []
    done = threading.Event()

    def release(media_dir: str, job_id: str) -> int:
        released.append((media_dir, job_id, threading.get_ident()))
        done.set()
        return 0

    monkeypatch.setattr(scratch, "release", release)
    entry._reclaim_scratch("/media", "kept", True)
    assert released == [], "a resumable job keeps its scratch"
    entry._reclaim_scratch("/media", "j1", False)
    assert await asyncio.to_thread(done.wait, 10), "the release never ran"
    assert released[0][:2] == ("/media", "j1")
    assert released[0][2] != threading.get_ident(), "released on the event loop's thread"
