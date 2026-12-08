"""#3978 review: a run DBOS recovers at launch keeps its scratch before core sends its job again.

Until then the job has no `cli.tokens` entry, and its decoded input is older than the crash, so the age rule
alone would take it. `DBOS.list_workflows_async` is faked; the runs it answers are this build's or another's.
"""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from typing import Any

import pytest

dbos = pytest.importorskip("dbos")

from encore_worker import __main__ as worker_main  # noqa: E402
from encore_worker.adapters import cli  # noqa: E402
from encore_worker.workflows import durable  # noqa: E402


@pytest.fixture
def listed(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    asked: list[dict[str, Any]] = []
    runs = [
        SimpleNamespace(workflow_id="j-recovered", app_version="this"),
        SimpleNamespace(workflow_id="j-forked~requeue-2", app_version="this"),
        SimpleNamespace(workflow_id="j-old-build", app_version="older"),
    ]

    async def fake(**kw: Any) -> list[SimpleNamespace]:
        asked.append(kw)
        return runs

    monkeypatch.setattr(dbos.DBOS, "list_workflows_async", fake)
    monkeypatch.setattr(durable, "_app_version", lambda: "this")
    monkeypatch.setattr(durable, "_stems_flow", object())
    return asked


def test_the_jobs_of_this_builds_unfinished_runs_are_live(listed: list[dict[str, Any]]) -> None:
    assert asyncio.run(durable.live_jobs()) == {"j-recovered", "j-forked"}
    assert set(listed[0]["status"]) == {"PENDING", "ENQUEUED"}


def test_the_sweep_keeps_a_recovered_run_beside_the_running_jobs(
    listed: list[dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setitem(cli.tokens, "j-running", cli.CancelToken())
    assert asyncio.run(worker_main._kept_scratch()) >= {"j-running", "j-recovered", "j-forked"}


def test_a_wedged_durable_lookup_is_bounded_so_the_sweep_skips_a_pass(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """As `_prune_durable` (#4005 review): a hung system database must not stall the sweep loop."""

    async def wedged() -> frozenset[str]:
        await asyncio.sleep(60)
        return frozenset()

    monkeypatch.setattr(durable, "live_jobs", wedged)
    with pytest.raises(TimeoutError):
        asyncio.run(worker_main._kept_scratch(timeout_sec=0.2))


def test_without_durable_runs_only_the_running_jobs_are_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(durable, "_stems_flow", None)
    monkeypatch.setattr(durable, "_align_flow", None)
    assert asyncio.run(durable.live_jobs()) == frozenset()
