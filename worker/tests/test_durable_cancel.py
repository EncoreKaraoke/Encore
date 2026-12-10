"""Which run a requeue gets, and how a run the core took back is cancelled — against a fake DBOS.

Hermetic on purpose: `test_e2e_dbos.py` drives the real thing but needs a DBOS that can migrate its SQLite
file, and the rules here are about which id `durable` picks, not about DBOS.
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import contextlib
import threading
import time
from collections.abc import Iterator
from datetime import datetime
from types import SimpleNamespace
from typing import Any

import pytest

from encore_worker import __main__ as wm
from encore_worker.adapters import cli
from encore_worker.protocol import frames as f
from encore_worker.steps.records import AlignOutcome, AudioRef, JobRef, PublishedStems
from encore_worker.workflows import durable
from encore_worker.workflows.stems import ABANDONED, StemsOutcome
from tests.test_client import CFG, FakeSocket, assign, client


class FakeDbos:
    """The four calls `durable` makes, over an in-memory status table."""

    def __init__(self, runs: dict[str, tuple[str, object]]) -> None:
        self.runs = dict(runs)
        self.forks: list[tuple[str, str, int]] = []
        self.cancelled: list[str] = []
        self.steps: dict[str, list[dict[str, Any]]] = {}
        self.listed: list[dict[str, Any]] = []
        self.deleted: list[str] = []
        self.deletes: list[list[str]] = []
        #: Delete calls that succeed before every later one raises; None never raises.
        self.fail_after: int | None = None
        #: A run's `created_at` in epoch seconds; an unlisted run is from the epoch, so always old.
        self.created: dict[str, float] = {}
        self._pinned: str | None = None

    async def get_workflow_status_async(self, workflow_id: str) -> Any:
        if workflow_id not in self.runs:
            return None
        status, output = self.runs[workflow_id]
        return SimpleNamespace(status=status, output=output)

    async def list_workflow_steps_async(self, workflow_id: str) -> list[dict[str, Any]]:
        return self.steps.get(workflow_id, [])

    async def fork_workflow_async(self, workflow_id: str, start: int) -> None:
        assert self._pinned is not None
        self.forks.append((workflow_id, self._pinned, start))
        self.runs[self._pinned] = ("PENDING", None)

    async def list_workflows_async(self, **query: Any) -> list[Any]:
        """DBOS 3.1.0's filters: status, `end_time` bounding `created_at`, and an id prefix."""
        self.listed.append(query)
        cutoff = datetime.fromisoformat(query["end_time"]).timestamp() if "end_time" in query else None
        prefix = query.get("workflow_id_prefix", "")
        return [
            SimpleNamespace(workflow_id=wid)
            for wid, (status, _) in self.runs.items()
            if ("status" not in query or status in query["status"])
            and (cutoff is None or self.created.get(wid, 0.0) <= cutoff)
            and wid.startswith(prefix)
        ]

    async def delete_workflows_async(self, workflow_ids: list[str]) -> None:
        if self.fail_after is not None and len(self.deletes) >= self.fail_after:
            raise RuntimeError("system database went away")
        self.deletes.append(list(workflow_ids))
        self.deleted.extend(workflow_ids)
        for wid in workflow_ids:
            self.runs.pop(wid, None)

    async def cancel_workflow_async(self, workflow_id: str) -> None:
        self.cancelled.append(workflow_id)
        self.runs[workflow_id] = ("CANCELLED", None)

    @contextlib.contextmanager
    def pin(self, workflow_id: str) -> Iterator[None]:
        self._pinned = workflow_id
        yield
        self._pinned = None

    def workflow(self, *, name: str) -> Any:
        return lambda fn: fn

    async def start_workflow_async(self, flow: Any, job: Any) -> Any:
        """Run the workflow as DBOS runs a fork or a recovered run: on ITS OWN loop, in another thread, in a
        context that never saw the caller's — a plain thread starts with an empty one."""
        done: concurrent.futures.Future[Any] = concurrent.futures.Future()

        def body() -> None:
            try:
                result = asyncio.run(flow(job))
            except BaseException as failed:  # noqa: BLE001 - handed back to the awaiting handle
                if not done.cancelled():
                    done.set_exception(failed)
            else:
                if not done.cancelled():  # the awaiting test gave up: nobody is left to hand it to
                    done.set_result(result)

        threading.Thread(target=body, daemon=True).start()
        return SimpleNamespace(get_result=lambda: asyncio.wrap_future(done))


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeDbos]:
    dbos = pytest.importorskip("dbos", reason="dbos is not installed")
    box = FakeDbos({})
    monkeypatch.setattr(dbos, "DBOS", box)
    monkeypatch.setattr(dbos, "SetWorkflowID", box.pin)
    # `cancel` is a no-op on a box without durable state; these tests are about the box with it.
    monkeypatch.setattr(durable, "_stems_flow", object())
    yield box


def _abandoned() -> StemsOutcome:
    return StemsOutcome(published=None, why=f"{ABANDONED}: revoked", audio=None, profile=None)


async def test_a_requeue_after_a_cancelled_run_forks_it(fake: FakeDbos) -> None:
    """DBOS answers a start under a CANCELLED id with the cancellation, so without a fork a job the core
    took back and then gave to this box again would fail in an instant, every attempt."""
    fake.runs["j1"] = ("CANCELLED", None)
    assert await durable._run_id("j1") == "j1~requeue-1"
    assert [(source, fork) for source, fork, _ in fake.forks] == [("j1", "j1~requeue-1")]


async def test_a_requeue_after_an_abandoned_publication_forks_it(fake: FakeDbos) -> None:
    """The burn: a run that lost ownership at publication finished SUCCESS, and a requeue
    onto this box replayed that refusal until the attempts ran out."""
    fake.runs["j1"] = ("SUCCESS", _abandoned())
    assert await durable._run_id("j1") == "j1~requeue-1"


async def test_a_fork_resumes_past_recorded_steps_only_while_their_scratch_is_kept(fake: FakeDbos) -> None:
    """#3915: acquire, decode and separate recorded paths into scratch, then the run raised outside any step
    (the silence probe). With scratch kept the fork resumes after them; with scratch swept it starts at step
    1, or every retry would measure a file that no longer exists and fail the same way."""
    recorded = [{"function_id": n, "error": None} for n in (1, 2, 3)]
    fake.runs["j1"] = ("ERROR", None)
    fake.steps["j1"] = recorded
    assert await durable._run_id("j1") == "j1~requeue-1"
    fake.runs["j2"] = ("ERROR", None)
    fake.steps["j2"] = recorded
    assert await durable._run_id("j2", scratch_kept=False) == "j2~requeue-1"
    assert [(source, start) for source, _, start in fake.forks] == [("j1", 4), ("j2", 1)]


async def test_a_published_run_is_replayed_not_forked(fake: FakeDbos) -> None:
    published = PublishedStems(instrumental="derived/stems/m1-instrumental.flac")
    fake.runs["j1"] = ("SUCCESS", StemsOutcome(published=published, why="separated", audio=None))
    assert await durable._run_id("j1") == "j1"
    assert fake.forks == []


async def test_prune_deletes_only_finished_runs_older_than_the_cutoff(fake: FakeDbos) -> None:
    """#3920: nothing else ever deleted a run, so the system database only grew. Only the three settled
    statuses are asked for, created before `now - keep_sec` (DBOS's `end_time` bounds `created_at`), without
    loading their pickled inputs or outputs."""
    fake.runs.update({"done": ("SUCCESS", None), "failed": ("ERROR", None), "live": ("PENDING", None)})
    assert await durable.prune(keep_sec=3600.0, now=7200.0) == 2
    assert sorted(fake.deleted) == ["done", "failed"]
    assert fake.listed[0] == {
        "status": ["SUCCESS", "ERROR", "CANCELLED"],
        "end_time": "1970-01-01T01:00:00+00:00",
        "load_input": False,
        "load_output": False,
    }


async def test_prune_never_splits_a_jobs_fork_chain(fake: FakeDbos) -> None:
    """`_run_id` and `cancel` walk a job's runs from its id, so a pruned root under a kept fork would start a
    twin beside a live fork or fork a stale one. A job goes only when EVERY run of it is finished and old."""
    fake.runs.update(
        {
            "j1": ("ERROR", None),  # old root ...
            "j1~requeue-1": ("ERROR", None),  # ... with a fork newer than the cutoff
            "j2": ("ERROR", None),  # old root ...
            "j2~requeue-1": ("PENDING", None),  # ... with a live fork
            "j3": ("ERROR", None),  # wholly old and finished
            "j3~requeue-1": ("SUCCESS", None),
            "j30": ("PENDING", None),  # shares j3's prefix, not its chain
        }
    )
    fake.created["j1~requeue-1"] = 7000.0
    assert await durable.prune(keep_sec=3600.0, now=7200.0) == 2
    assert sorted(fake.deleted) == ["j3", "j3~requeue-1"]


def _chain(job: str, forks: int) -> dict[str, tuple[str, object]]:
    runs: dict[str, tuple[str, object]] = {job: ("ERROR", None)}
    runs.update({f"{job}~requeue-{n}": ("ERROR", None) for n in range(1, forks + 1)})
    return runs


async def test_prune_deletes_a_chain_newest_first_in_batches(
    fake: FakeDbos, monkeypatch: pytest.MonkeyPatch
) -> None:
    """DBOS logs every id it deletes on one line, so batches; and newest first, as the next test pins."""
    monkeypatch.setattr(durable, "_PRUNE_BATCH", 2)
    fake.runs.update(_chain("j1", 4))
    assert await durable.prune(keep_sec=3600.0, now=7200.0) == 5
    assert fake.deletes == [
        ["j1~requeue-4", "j1~requeue-3"],
        ["j1~requeue-2", "j1~requeue-1"],
        ["j1"],
    ]


async def test_a_prune_cut_short_leaves_each_chain_walkable_and_keeps_what_it_did(
    fake: FakeDbos, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A delete that fails (or the bound cancelling it) mid-chain must leave `J … J~requeue-k`, never forks
    without their root, which `_run_id` would walk past to fork a stale run. A job finished before the cut
    stays deleted, so a first prune too long for one pass still gets through over several."""
    monkeypatch.setattr(durable, "_PRUNE_BATCH", 2)
    fake.runs.update(_chain("j1", 0) | _chain("j2", 4))
    fake.fail_after = 2  # j1's one batch, then j2's first; its second raises
    with pytest.raises(RuntimeError, match="system database went away"):
        await durable.prune(keep_sec=3600.0, now=7200.0)
    assert "j1" not in fake.runs
    assert sorted(w for w in fake.runs if w.startswith("j2")) == ["j2", "j2~requeue-1", "j2~requeue-2"]
    # The next pass finishes it.
    fake.fail_after = None
    assert await durable.prune(keep_sec=3600.0, now=7200.0) == 3
    assert fake.runs == {}


async def test_a_hung_prune_gives_up_and_the_sweep_goes_on(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from encore_worker import __main__ as entry  # noqa: PLC0415

    async def hangs() -> int:
        await asyncio.Event().wait()
        return 0

    monkeypatch.setattr(durable, "prune", hangs)
    await asyncio.wait_for(entry._prune_durable(timeout_sec=0.05), 5.0)
    assert "durable prune failed (TimeoutError" in capsys.readouterr().out


async def test_prune_is_a_no_op_without_durable_state(
    fake: FakeDbos, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(durable, "_stems_flow", None)
    monkeypatch.setattr(durable, "_align_flow", None)
    assert await durable.prune() == 0
    assert fake.listed == []


async def test_cancel_cancels_the_newest_live_run_of_the_job(fake: FakeDbos) -> None:
    fake.runs.update({"j1": ("ERROR", None), "j1~requeue-1": ("PENDING", None)})
    await durable.cancel("j1")
    assert fake.cancelled == ["j1~requeue-1"]


async def test_cancel_leaves_a_settled_run_alone(fake: FakeDbos) -> None:
    fake.runs["j1"] = ("SUCCESS", None)
    await durable.cancel("j1")
    await durable.cancel("never-ran")
    assert fake.cancelled == []


async def test_a_requeue_after_an_abandoned_align_forks_it(fake: FakeDbos) -> None:
    """The same burn as stems', for align (which marks its lost publication `abandoned`). Align's publish is a
    recorded step, so the fork resumes there."""
    fake.runs["j1"] = (
        "SUCCESS",
        AlignOutcome(published=None, why="abandoned before publishing: x", abandoned=True),
    )
    assert await durable._run_id("j1") == "j1~requeue-1"


async def test_a_finished_align_is_replayed_not_forked(fake: FakeDbos) -> None:
    fake.runs["j1"] = ("SUCCESS", AlignOutcome(published=None, why="no lyrics found"))
    assert await durable._run_id("j1") == "j1"


class HangingSteps:
    """Steps whose work is a child that never ends on its own: align's first step, and stems' separation."""

    async def acquire_audio(self, job: JobRef) -> AudioRef:
        if job.job_id.endswith("align"):
            await asyncio.to_thread(cli.run, ["sh", "-c", "sleep 30"])
        return AudioRef(path="/dev/null", duration_sec=1.0)

    async def decode_to_wav(self, job: JobRef, audio: AudioRef) -> str:
        return "/dev/null"

    async def separate(self, job: JobRef, input_wav: str) -> AudioRef:
        await asyncio.to_thread(cli.run, ["sh", "-c", "sleep 30"])
        raise AssertionError("unreachable: the child only ends by being killed")


@pytest.mark.parametrize("flow", ["stems", "align"])
async def test_a_run_dbos_executes_on_its_own_loop_still_carries_the_jobs_token(
    fake: FakeDbos, monkeypatch: pytest.MonkeyPatch, flow: str
) -> None:
    """A fork or a recovered run executes on DBOS's loop, whose context never
    saw `_run` set the token, so a cancel stopped the DBOS row and left the child running. Each workflow body
    binds the job's token itself (`steps.cancel.bind_cancel_token`), with no registration wiring to forget."""
    for name in ("_align_flow", "_stems_flow", "_align_steps_for", "_stems_steps_for"):
        monkeypatch.setattr(durable, name, getattr(durable, name))
    durable.register(
        fake,
        align_steps_for=lambda _job: HangingSteps(),  # type: ignore[arg-type,return-value]
        stems_steps_for=lambda _job: HangingSteps(),  # type: ignore[arg-type,return-value]
    )
    job = JobRef(job_id=f"j-fork-{flow}", media_id="m1", media_dir="/tmp", source_uri="")
    token = cli.CancelToken()
    monkeypatch.setitem(cli.tokens, job.job_id, token)
    asyncio.get_running_loop().call_later(0.5, token.cancel)
    started = time.monotonic()
    with pytest.raises(cli.ToolFailed, match="cancelled"):
        await asyncio.wait_for(durable.stems(job) if flow == "stems" else durable.align(job), 10.0)
    assert time.monotonic() - started < 3.0, "the child was killed by the token, not left to run"


async def test_a_run_recovered_before_core_sends_its_job_again_is_stopped_with_it(
    fake: FakeDbos, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#4670: a run DBOS recovers at launch binds its token before core sends the job again, and `_run` then
    made a new one, so `_stop` waited on a token with no children and freed the slot as the child ran on."""
    for name in ("_align_flow", "_stems_flow", "_align_steps_for", "_stems_steps_for"):
        monkeypatch.setattr(durable, name, getattr(durable, name))
    durable.register(
        fake,
        align_steps_for=lambda _job: HangingSteps(),  # type: ignore[arg-type,return-value]
        stems_steps_for=lambda _job: HangingSteps(),  # type: ignore[arg-type,return-value]
    )
    job_id = "j-recovered"
    assert job_id not in cli.tokens
    # Launch recovery: the run starts with no `cli.tokens` entry, its child under way before core is heard.
    recovered = asyncio.ensure_future(durable.stems(JobRef(job_id=job_id, media_id="m1", media_dir="/tmp")))
    try:
        deadline = time.monotonic() + 5
        while not (job_id in cli.tokens and cli.tokens[job_id]._live):
            assert time.monotonic() < deadline, "the recovered run's child never started"
            await asyncio.sleep(0.01)
        # Core sends the job again: `_run` waits on the run already under way, then core takes it back.
        monkeypatch.setattr(wm, "_dispatch", lambda *_a: asyncio.shield(recovered))
        resent = f.parse(assign(job_id, "stems"))
        assert isinstance(resent, f.Assign)
        rerun = wm._run(resent, CFG, None, None, client(FakeSocket()), None)  # type: ignore[arg-type]
        running = asyncio.create_task(rerun)
        await asyncio.sleep(0.05)
        running.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await running
        started = time.monotonic()
        await asyncio.wait_for(wm._stop(job_id), 10.0)
        assert time.monotonic() - started < 3.0, "the stop waited out the child"
        with pytest.raises(cli.ToolFailed, match="cancelled"):
            await asyncio.wait_for(recovered, 5.0)
    finally:
        cli.tokens.pop(job_id, None)
        recovered.cancel()


@pytest.mark.parametrize("held", [False, True])
async def test_a_recovered_run_core_never_resends_drops_its_token_when_it_ends(
    fake: FakeDbos, monkeypatch: pytest.MonkeyPatch, held: bool
) -> None:
    """#4697 review: a recovered run made its own token and nothing popped it, so the scratch sweep, which
    skips every `cli.tokens` job, kept that job's scratch until the worker restarted. A runner's token is
    the runner's to pop."""
    for name in ("_align_flow", "_stems_flow", "_align_steps_for", "_stems_steps_for"):
        monkeypatch.setattr(durable, name, getattr(durable, name))
    durable.register(
        fake,
        align_steps_for=lambda _job: HangingSteps(),  # type: ignore[arg-type,return-value]
        stems_steps_for=lambda _job: HangingSteps(),  # type: ignore[arg-type,return-value]
    )
    job_id = f"j-orphan-{held}"
    if held:  # core sent the job again: the transport's runner holds it
        cli.runners.add(job_id)
    recovered = asyncio.ensure_future(durable.stems(JobRef(job_id=job_id, media_id="m1", media_dir="/tmp")))
    try:
        deadline = time.monotonic() + 5
        while not (job_id in cli.tokens and cli.tokens[job_id]._live):
            assert time.monotonic() < deadline, "the recovered run's child never started"
            await asyncio.sleep(0.01)
        cli.tokens[job_id].cancel()  # its body ends, as when its own step fails
        with pytest.raises(cli.ToolFailed, match="cancelled"):
            await asyncio.wait_for(recovered, 5.0)
        assert (job_id in cli.tokens) is held
    finally:
        cli.tokens.pop(job_id, None)
        cli.runners.discard(job_id)
        recovered.cancel()
