"""#3848: a `job:cancel` that lands before the job's task has STARTED frees its slot.

A cancel already buffered behind the assign reaches a task that has not run, so `_drive`'s `finally` never
runs; the slot was held until restart. The trigger is a guest taking their song back right after picking it.
Uses the transport's own fake-socket harness (tests/test_client.py); no network.
"""

from __future__ import annotations

from tests.test_client import FakeSocket, Session, assign, client


async def test_a_job_cancelled_before_it_starts_frees_its_slot() -> None:
    socket = FakeSocket(
        [
            assign("j1"),
            {"type": "job:cancel", "jobId": "j1"},
            assign("j2"),
        ]
    )
    c = client(socket)
    async with Session(c, socket):
        pass
    rejects = [frame for frame in socket.sent if frame.get("type") == "job:reject"]
    # Expected: j1 is gone, so the one compute slot takes j2.
    assert rejects == [], f"slot leaked by the pre-start cancel: {rejects}"
    assert "j1" not in c._running, "a cancelled job must not stay counted as running"


async def test_a_job_cancelled_before_it_starts_can_be_assigned_again() -> None:
    socket = FakeSocket(
        [
            assign("j1"),
            {"type": "job:cancel", "jobId": "j1"},
            assign("j1"),
        ]
    )
    c = client(socket)
    async with Session(c, socket):
        pass
    rejects = [frame for frame in socket.sent if frame.get("type") == "job:reject"]
    assert rejects == [], f"the requeued job is refused: {rejects}"


async def test_a_job_cancelled_before_it_starts_still_runs_the_post_job_hook() -> None:
    """The #3848 review: the diagnostics `on_settled` runs once for it, its scratch kept (resumable)."""
    socket = FakeSocket([assign("j1"), {"type": "job:cancel", "jobId": "j1"}])
    c = client(socket)
    settled: list[tuple[str, bool]] = []
    c.on_settled = lambda job_id, resumable: settled.append((job_id, resumable))
    async with Session(c, socket):
        pass
    assert settled == [("j1", True)]
