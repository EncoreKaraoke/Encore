"""#3807: every job frame echoes the lease of the `job:assign` it answers, so core can tell this run from an
earlier assignment of the same job to this worker (a core restart, an ack timeout).

A CROSS-LANGUAGE CONTRACT: `build()` drives the real client and records what it sends; the fixture lands in
`core/tests/unit/contract/core/worker-lease-frames.json`, which `worker-lease-contract.test.ts` feeds through
core's validator and hub. REGENERATE, never hand-edit: `cd worker && .venv/bin/python -m tests.test_lease`.
"""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

from encore_worker.protocol import frames as f
from encore_worker.protocol.vocabulary import Stage
from tests.test_client import CFG, FakeSocket, Gate, Session, client

FIXTURE_RELATIVE = "tests/unit/contract/core/worker-lease-frames.json"


def _fixture_path() -> Path:
    for parent in Path(__file__).resolve().parents:
        if (parent / "core" / "package.json").is_file():
            return parent / "core" / FIXTURE_RELATIVE
    raise AssertionError("could not find core/: the lease contract is UNCHECKED")


def assign(lease: str | None, job_id: str = "j1") -> dict[str, object]:
    frame: dict[str, object] = {"type": "job:assign", "jobId": job_id, "mediaId": "m1", "jobType": "align"}
    return frame if lease is None else {**frame, "lease": lease}


def leased(sock: FakeSocket) -> list[tuple[str, object]]:
    return [(str(s["type"]), s.get("lease")) for s in sock.sent if "jobId" in s]


def test_assign_parses_its_lease() -> None:
    assert f.Assign.parse(assign("L1")).lease == "L1"
    assert f.Assign.parse(assign(None)).lease is None
    assert f.Assign.parse({**assign(None), "lease": 7}).lease is None


async def test_every_job_frame_echoes_the_assigns_lease() -> None:
    sock = FakeSocket([assign("L1")])
    gate = Gate()
    c = client(sock, run_job=gate)
    async with Session(c, sock):
        await gate.entered.wait()
        await c.progress("j1", Stage.ALIGNING, 10)
        gate.release.set()
    assert leased(sock) == [("job:accept", "L1"), ("job:progress", "L1"), ("job:complete", "L1")]


async def test_an_older_core_without_leases_gets_frames_without_one() -> None:
    sock = FakeSocket([assign(None)])
    async with Session(client(sock), sock):
        pass
    assert [lease for _, lease in leased(sock)] == [None, None]


async def test_a_refused_reassignment_names_the_new_lease_and_the_old_run_keeps_its_own() -> None:
    gate = Gate()
    sock = FakeSocket([assign("L1"), assign("L2")])
    async with Session(client(sock, run_job=gate), sock):
        gate.release.set()
    assert leased(sock) == [("job:accept", "L1"), ("job:reject", "L2"), ("job:complete", "L1")]


async def test_a_claim_names_each_jobs_lease() -> None:
    gate = Gate()
    sock = FakeSocket([assign("L1")])
    c = client(sock, run_job=gate, strict=True)
    async with Session(c, sock):
        await gate.entered.wait()
        claims = [s for s in sock.sent if s["type"] == "job:claim"]
        gate.release.set()
    assert claims and all(s.get("leases") == {"j1": "L1"} for s in claims)


# ── the fixture core reads ────────────────────────────────────────────────────────────────────────


async def build() -> list[dict[str, Any]]:
    """What a worker sends for one leased assignment: accept, a claim, progress, state, the completion."""
    gate = Gate(worker_id=CFG.worker_id)
    sock = FakeSocket([assign("LEASE")])
    c = client(sock, run_job=gate, strict=True)
    async with Session(c, sock):
        await gate.entered.wait()
        await c.progress("j1", Stage.ALIGNING, 40)
        await c.state("j1", "aligning", 1, "ok", "first pass", None)
        gate.release.set()
    return [s for s in sock.sent if "jobId" in s or s["type"] == "job:claim"]


def dump(frames: list[dict[str, Any]]) -> str:
    return json.dumps({"jobId": "j1", "lease": "LEASE", "frames": frames}, indent=2, sort_keys=True) + "\n"


async def test_the_committed_core_fixture_is_what_the_worker_sends() -> None:
    assert dump(await build()) == _fixture_path().read_text(encoding="utf-8"), (
        "the worker's leased frames changed: regenerate with `.venv/bin/python -m tests.test_lease`"
    )


if __name__ == "__main__":
    path = _fixture_path()
    path.write_text(dump(asyncio.run(build())), encoding="utf-8")
    print(f"wrote {path}")
