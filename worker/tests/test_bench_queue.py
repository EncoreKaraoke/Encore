"""The queue bench (`docs/benchmarks/model-survey/bench_queue.py`, #4679): its memory readings and its table.
The pick itself drives a live core and worker, so only bench-queue.sh runs it."""

from __future__ import annotations

import importlib.util
import json
import os
import sys
import time
from pathlib import Path
from types import ModuleType

SCRIPT = Path(__file__).resolve().parents[2] / "docs" / "benchmarks" / "model-survey" / "bench_queue.py"


def _load() -> ModuleType:
    if "bench_queue" in sys.modules:
        return sys.modules["bench_queue"]
    spec = importlib.util.spec_from_file_location("bench_queue", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["bench_queue"] = module
    spec.loader.exec_module(module)
    return module


bq = _load()


def test_the_memory_readings_see_this_process_and_the_machine() -> None:
    assert bq._tree_rss_mib(os.getpid()) > 1
    used, swap = bq._system_mib()
    assert used > 1 and swap >= 0


def test_the_table_compares_each_setting_with_the_first_run(tmp_path: Path) -> None:
    def run(label: str, chosen: float, whole: float | None) -> None:
        songs: dict[str, dict[str, object]] = {s: {"ready": True, "ready_sec": chosen} for s in bq.b.SONG_IDS}
        if whole is None:
            songs["tfr-mayday"] = {"ready": False, "error": "not ready"}
        row = {
            "label": label, "device": "mps", "load_1min": 2.0, "songs": songs, "all_ready_sec": whole,
            "swap_before_mib": 0, "tree_rss_mib": 9000, "used_mib": 20000, "swap_mib": 300,
        }  # fmt: skip
        (tmp_path / f"pick-{label}.json").write_text(json.dumps(row))
        time.sleep(0.02)  # the table runs in file order by mtime

    run("ENCORE_WORKER_CONCURRENCY=2", 300.0, 800.0)
    run("ENCORE_WORKER_CONCURRENCY=1", 400.0, 1000.0)
    os.utime(tmp_path / "pick-ENCORE_WORKER_CONCURRENCY=1.json", (1, 1))  # =1 ran first
    run("ENCORE_ASR_BATCH=4", 1.0, None)
    rows = [line for line in bq.report(tmp_path).splitlines() if line.startswith("| ENCORE")]
    assert rows[0].startswith("| ENCORE_WORKER_CONCURRENCY=1 | mps | 1000.0 | +0% |")
    assert "| 800.0 | -20% | 300.0 / 300.0 / 300.0 |" in rows[1]
    assert "| fail | - | 1.0 / 1.0 / fail |" in rows[2]
    assert (tmp_path / "results-queue.md").is_file()
