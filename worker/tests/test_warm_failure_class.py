"""#3918: one demucs failure is classified the same whether the warm child or a cold one ran it.

A fake `--serve` child speaks the protocol; each trouble is printed cold too, by `proc.run`, and the two
exceptions must have the same type. A progress sink that raises reaches the caller from both.
"""

from __future__ import annotations

import sys
from collections.abc import Iterator
from pathlib import Path
from typing import cast

import pytest

from encore_worker.adapters import demucs_warm, proc
from encore_worker.adapters.ports import ProgressSink

FAKE = r"""
import json, sys
DONE = "\x1eencore-separated"
SAY = {"oom": "RuntimeError: CUDA out of memory", "lib": "ModuleNotFoundError: No module named 'demucs'"}
for line in sys.stdin:
    argv = json.loads(line)["argv"]
    trouble, how = argv[1], argv[2]
    if how == "die":
        print(SAY.get(trouble, "boom"), flush=True)
        sys.exit(1)
    if how == "fail":
        print(DONE + " " + json.dumps({"ok": False, "why": SAY.get(trouble, "boom")}), flush=True)
        continue
    if trouble == "latin":  # a file's own tag, echoed as raw Latin-1 (#3990 review)
        sys.stdout.buffer.write(b"title : Caf\xe9\n")
        sys.stdout.flush()
    print(" 50%|#####     | 5/10", flush=True)
    print(DONE + " " + json.dumps({"ok": True, "why": ""}), flush=True)
"""


@pytest.fixture(autouse=True)
def fake_child(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    script = tmp_path / "fake_serve.py"
    script.write_text(FAKE)
    monkeypatch.setattr(demucs_warm, "SERVE_ARGV", [sys.executable, str(script)])
    monkeypatch.setattr(demucs_warm, "_tight", lambda: False)
    demucs_warm.release()
    yield
    demucs_warm.release()


def warm(trouble: str, how: str) -> BaseException:
    with pytest.raises(Exception) as got:
        demucs_warm.separate(["song.wav", trouble, how], key=("k",), env={}, on_progress=None, idle_sec=30)
    return got.value


def cold(trouble: str) -> BaseException:
    say = {"oom": "RuntimeError: CUDA out of memory", "lib": "ModuleNotFoundError: No module named 'demucs'"}
    with pytest.raises(Exception) as got:
        proc.run([sys.executable, "-c", f"print({say.get(trouble, 'boom')!r}); raise SystemExit(1)"])
    return got.value


@pytest.mark.parametrize("trouble", ["oom", "lib", "other"])
@pytest.mark.parametrize("how", ["fail", "die"])
def test_a_warm_failure_has_the_cold_failures_class(trouble: str, how: str) -> None:
    assert type(warm(trouble, how)) is type(cold(trouble))


@pytest.mark.parametrize("trouble", ["oom", "lib"])
def test_a_warm_failure_that_cannot_recover_is_not_retryable(trouble: str) -> None:
    assert getattr(warm(trouble, "fail"), "retryable", True) is False


def test_a_non_utf8_byte_from_the_warm_child_is_replaced_not_raised() -> None:
    """The cold path's #3847 fix, on the warm child too (#3990 review)."""
    done = demucs_warm.separate(
        ["song.wav", "latin", "ok"], key=("k",), env={}, on_progress=None, idle_sec=30
    )
    assert done is True


def test_a_progress_sink_that_raises_reaches_the_caller_and_retires_the_child() -> None:
    def sink(_pct: int) -> None:
        raise LookupError("the sink broke")

    with pytest.raises(LookupError, match="the sink broke"):
        demucs_warm.separate(
            ["song.wav", "-", "ok"], key=("k",), env={}, on_progress=cast("ProgressSink", sink), idle_sec=30
        )
    assert demucs_warm._idle is None
