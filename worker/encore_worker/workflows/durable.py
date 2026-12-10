"""The `@DBOS.workflow` layer: where a step's checkpoint actually happens.

A DBOS step only checkpoints inside a workflow CONTEXT, so `dbos_align.py`'s step decorators alone recorded
nothing — this is the wrapper that gives them one. Only `JobRef` crosses the boundary, because workflow
arguments are serialised into the system database and a steps object holds loaded models, a socket and
subprocess handles; the steps are resolved INSIDE the workflow from a provider registered at startup (XW-11).

See docs/arch/05-worker.md §8.
"""

from __future__ import annotations

import asyncio
import itertools
import threading
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any

from encore_worker.steps.api import AlignSteps, SeparateSteps
from encore_worker.steps.cancel import bind_cancel_token, release_cancel_token
from encore_worker.steps.records import AlignOutcome, JobRef
from encore_worker.workflows.align import run_align
from encore_worker.workflows.stems import ABANDONED, StemsOutcome, run_stems

#: Builds the steps for one job. A closure over process-level state (adapters, config, the transport), so
#: nothing job-specific has to survive serialisation.
AlignStepsFor = Callable[[JobRef], AlignSteps]
SeparateStepsFor = Callable[[JobRef], SeparateSteps]

_align_flow: Callable[[JobRef], Awaitable[AlignOutcome]] | None = None
_stems_flow: Callable[[JobRef], Awaitable[StemsOutcome]] | None = None
#: Kept so a direct (non-durable) call can still build steps when DBOS is absent.
_align_steps_for: AlignStepsFor | None = None
_stems_steps_for: SeparateStepsFor | None = None


def _assume_kept(_job: JobRef) -> bool:
    return True


#: Whether a job's scratch is still on disk (`_run_id`). Supplied by `register`, since this layer may not
#: import `artifacts`; until then a fork assumes it is.
_scratch_kept: Callable[[JobRef], bool] = _assume_kept


#: The DBOS instance the workflows were declared on, and set once `register` has supplied the providers.
_declared_for: Any = None
_providers_ready = threading.Event()


def declare(dbos: Any) -> None:
    """Declare both workflows on `dbos`, BEFORE `DBOS.launch()` (docs/arch/05-worker.md §8.1).

    Launch recovers unfinished workflows and hashes the declared ones into the application version, so a
    workflow declared after it is "not a registered workflow function" to recovery, and its job hangs.
    """
    global _align_flow, _stems_flow, _declared_for
    if dbos is _declared_for:
        return
    _providers_ready.clear()
    # Imported here so this module is importable with no DBOS installed.
    from dbos import DBOS  # noqa: PLC0415

    @DBOS.workflow(name="encore-align")
    async def align_flow(job: JobRef) -> AlignOutcome:
        await asyncio.to_thread(_providers_ready.wait)  # a recovered run can start before `register`
        assert _align_steps_for is not None
        bind_cancel_token(job)
        try:
            return await run_align(job, _align_steps_for(job))
        finally:
            release_cancel_token(job)

    @DBOS.workflow(name="encore-stems")
    async def stems_flow(job: JobRef) -> StemsOutcome:
        await asyncio.to_thread(_providers_ready.wait)
        assert _stems_steps_for is not None
        bind_cancel_token(job)
        try:
            return await run_stems(job, _stems_steps_for(job))
        finally:
            release_cancel_token(job)

    _align_flow = align_flow
    _stems_flow = stems_flow
    _declared_for = dbos


def register(
    dbos: Any,
    *,
    align_steps_for: AlignStepsFor,
    stems_steps_for: SeparateStepsFor,
    scratch_kept: Callable[[JobRef], bool] | None = None,
) -> None:
    """Supply the steps providers, declaring the workflows if `declare` has not; or run direct without DBOS.

    Called ONCE from the composition root, before the first job: `DBOS.workflow` mutates a global registry, so
    registering on first use would put that mutation in a job's critical path and surface a name collision as
    a failed job. `dbos=None` is a supported state; `bind_cancel_token` is docs/arch/05-worker.md §8.1.
    """
    global _align_flow, _stems_flow, _align_steps_for, _stems_steps_for, _declared_for, _scratch_kept
    _align_steps_for = align_steps_for
    _stems_steps_for = stems_steps_for
    if scratch_kept is not None:
        _scratch_kept = scratch_kept

    if dbos is None:
        # Explicitly CLEARED: a stale workflow would send jobs down a path whose DBOS instance is gone.
        _align_flow = None
        _stems_flow = None
        _declared_for = None
        return
    declare(dbos)
    _providers_ready.set()


async def align(job: JobRef) -> AlignOutcome:
    """Run the align state machine, durably when DBOS is available.

    The workflow id is the JOB id, which is what makes a requeue idempotent: the core reuses the job id when
    a lease expires, so DBOS recognises the second attempt as the same workflow and RESUMES it. A requeue
    after the workflow FAILED runs a deterministic fork of it instead (`_run_id`).
    """
    if _align_flow is None:
        assert _align_steps_for is not None, "register() must run before any job"
        return await run_align(job, _align_steps_for(job))
    outcome: AlignOutcome = await _start(_align_flow, job)
    return outcome


async def stems(job: JobRef) -> StemsOutcome:
    """As `align`, for separation. A requeue after a finished separation resumes at publish
    (docs/arch/05-worker.md §8.1)."""
    if _stems_flow is None:
        assert _stems_steps_for is not None, "register() must run before any job"
        return await run_stems(job, _stems_steps_for(job))
    outcome: StemsOutcome = await _start(_stems_flow, job)
    return outcome


#: Joins a job id to the number of the requeue a FORK of it runs (`_run_id`): `{job}~requeue-{n}`. A
#: character core never puts in a job id, so no fork id can collide with a real job's.
_REQUEUE = "~requeue-"


async def _start(flow: Any, job: JobRef) -> Any:
    """Start the workflow under the job's own id and await it.

    `SetWorkflowID` rather than a keyword argument: that context manager is DBOS's documented way to pin the
    id, and pinning it is what makes the id a DEDUPLICATION key rather than a label.
    """
    from dbos import DBOS, SetWorkflowID  # noqa: PLC0415

    workflow_id = await _run_id(job.job_id, scratch_kept=_scratch_kept(job))
    with SetWorkflowID(workflow_id):
        handle = await DBOS.start_workflow_async(flow, job)
    try:
        return await handle.get_result()
    except Exception as failed:
        cause = _unwrapped(failed)
        if cause is failed:
            raise
        raise cause from failed


def _unwrapped(failed: Exception) -> Exception:
    """The fault a job failed on, as the step raised it — not DBOS's wrapper around its retries.

    `DBOSMaxStepRetriesExceeded` carries neither the attempts' `retryable` nor their message, so the LAST
    attempt's exception is returned instead. Anything else is itself. See docs/arch/05-worker.md §8.
    """
    from dbos._error import DBOSMaxStepRetriesExceeded  # noqa: PLC0415

    if isinstance(failed, DBOSMaxStepRetriesExceeded) and failed.errors:
        last = failed.errors[-1]
        return last if isinstance(last, Exception) else failed
    return failed


async def _run_id(job_id: str, *, scratch_kept: bool = True) -> str:
    """The workflow id this run of job `job_id` is: the job's own, or a FORK of its last failed run.

    DBOS answers a start under an ERROR id with the RECORDED exception, so a requeue must fork. The chain is
    walked from the job id; a fork starts at the first step that recorded an error, else after the last
    recorded one, or at step 1 when the job's scratch is gone. See docs/arch/05-worker.md §8.
    """
    from dbos import DBOS, SetWorkflowID  # noqa: PLC0415

    current = job_id
    for requeue in itertools.count(1):
        status = await DBOS.get_workflow_status_async(current)
        if status is None or not _ended_without_result(status):
            return current
        forked = f"{job_id}{_REQUEUE}{requeue}"
        if await DBOS.get_workflow_status_async(forked) is None:
            steps = await DBOS.list_workflow_steps_async(current)
            failed = [step["function_id"] for step in steps if step["error"] is not None]
            start = min(failed) if failed else max((step["function_id"] for step in steps), default=0) + 1
            if not scratch_kept:
                start = 1
            with SetWorkflowID(forked):
                await DBOS.fork_workflow_async(current, start)
            return forked
        current = forked
    raise AssertionError("unreachable: itertools.count never ends")  # pragma: no cover


def _ended_without_result(status: Any) -> bool:
    """ERROR, CANCELLED, ABANDONED, or another build's PENDING run: docs/arch/05-worker.md §8.1."""
    if status.status in ("ERROR", "CANCELLED"):
        return True
    if status.status == "PENDING" and status.app_version != _app_version():
        # Launch recovers only this build's runs, so an older build's would wait on nobody until the ceiling.
        return True
    output = getattr(status, "output", None)
    if isinstance(output, AlignOutcome):
        return bool(getattr(output, "abandoned", False))
    return isinstance(output, StemsOutcome) and output.published is None and output.why.startswith(ABANDONED)


def _app_version() -> str:
    from dbos import DBOS  # noqa: PLC0415

    return str(DBOS.application_version)


#: How long a finished run stays in the system database (#3920). Far past any requeue core makes of a job,
#: so a fork never loses the run it forks from; past it, a requeue runs the job again from its first step.
PRUNE_AFTER_SEC = 7 * 24 * 3600.0

#: The statuses DBOS never leaves by itself. PENDING and ENQUEUED runs are left alone whatever their age.
_FINISHED = ["SUCCESS", "ERROR", "CANCELLED"]
#: A run still under way: one launch recovered, or one waiting its turn.
_UNDER_WAY = ["PENDING", "ENQUEUED"]


async def live_jobs() -> frozenset[str]:
    """The jobs with a run of this build still under way, so the scratch sweep keeps theirs: an ENQUEUED run
    has no `cli.tokens` entry until its body starts. Another build's is never resumed."""
    if _align_flow is None and _stems_flow is None:
        return frozenset()
    from dbos import DBOS  # noqa: PLC0415

    runs = await DBOS.list_workflows_async(status=_UNDER_WAY, load_input=False, load_output=False)
    mine = _app_version()
    return frozenset(r.workflow_id.split(_REQUEUE, 1)[0] for r in runs if r.app_version == mine)


_PRUNE_BATCH = 200


async def prune(*, keep_sec: float = PRUNE_AFTER_SEC, now: float | None = None) -> int:
    """Delete whole jobs whose every run is finished and created over `keep_sec` ago. Returns how many runs.

    Whole jobs, as `_run_id` and `cancel` walk a job's fork chain from its id: a pruned root under a kept
    fork would start a twin of a live fork, or fork a stale one. See docs/arch/05-worker.md §8.
    """
    if _align_flow is None and _stems_flow is None:
        return 0
    from dbos import DBOS  # noqa: PLC0415

    at = time.time() if now is None else now
    cutoff = datetime.fromtimestamp(at - keep_sec, tz=UTC).isoformat()
    old = await DBOS.list_workflows_async(
        status=_FINISHED, end_time=cutoff, load_input=False, load_output=False
    )
    old_ids = {run.workflow_id for run in old}
    pruned = 0
    # Each job is deleted as soon as it qualifies, so a pass cut short by its bound still made progress.
    for job_id in sorted({wid.split(_REQUEUE, 1)[0] for wid in old_ids}):
        # The prefix also matches `j10` for `j1`, hence the filter.
        listed = await DBOS.list_workflows_async(
            workflow_id_prefix=job_id, load_input=False, load_output=False
        )
        chain = [
            r.workflow_id
            for r in listed
            if r.workflow_id == job_id or r.workflow_id.startswith(job_id + _REQUEUE)
        ]
        if not chain or not old_ids.issuperset(chain):
            continue
        # Newest first, so a cut leaves `J … J~requeue-k`, which `_run_id` still walks; the next pass ends it.
        # In batches, as DBOS logs every id it deletes on one line.
        chain.sort(key=_requeue_number, reverse=True)
        for i in range(0, len(chain), _PRUNE_BATCH):
            await DBOS.delete_workflows_async(chain[i : i + _PRUNE_BATCH])
            pruned += len(chain[i : i + _PRUNE_BATCH])
    return pruned


def _requeue_number(workflow_id: str) -> int:
    """0 for the job's own run, `n` for its `~requeue-n` fork."""
    _, sep, n = workflow_id.partition(_REQUEUE)
    return int(n) if sep and n.isdigit() else 0


async def cancel(job_id: str) -> None:
    """Cancel job `job_id`'s live run, so DBOS starts none of its remaining steps."""
    if _align_flow is None and _stems_flow is None:
        return
    from dbos import DBOS  # noqa: PLC0415

    current = job_id
    for requeue in itertools.count(1):
        forked = f"{job_id}{_REQUEUE}{requeue}"
        if await DBOS.get_workflow_status_async(forked) is None:
            break
        current = forked
    status = await DBOS.get_workflow_status_async(current)
    if status is not None and status.status in ("PENDING", "ENQUEUED"):
        await DBOS.cancel_workflow_async(current)
