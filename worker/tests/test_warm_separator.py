"""The warm separator (#1357): one child kept loaded between songs, retired on anything that could leave it
bad, and never more than one. A fake `--serve` child stands in for demucs, speaking the same protocol."""

from __future__ import annotations

import contextlib
import io
import os
import signal
import sys
import threading
import time
import types
from collections.abc import Iterator
from pathlib import Path
from typing import cast

import pytest

from encore_worker import __main__ as worker_main
from encore_worker.adapters import cli, demucs_pool, demucs_warm, proc
from encore_worker.adapters import separate as sep
from encore_worker.adapters.ports import ProgressSink
from encore_worker.host import hardware
from encore_worker.host.config import Config
from tests.test_stems_and_separate import wrote_stems

FAKE = r"""
import json, os, sys, time
DONE = "\x1eencore-separated"
for line in sys.stdin:
    argv = json.loads(line)["argv"]
    if "hang" in argv:
        time.sleep(60)
    if "slow" in argv:
        time.sleep(1)
    if "die" in argv:
        sys.exit(3)
    if "escape" in argv:
        import subprocess
        held = subprocess.Popen(
            [sys.executable, "-c", "import time; time.sleep(30)"], start_new_session=True
        )
        with open(os.environ["ESCAPED_PID"], "w") as out:
            out.write(str(held.pid))
        time.sleep(60)
    if "oomkill" in argv:
        os.kill(os.getpid(), 9)
    if "pooloom" in argv:
        why = "BrokenProcessPool: gone (a -j pool worker was SIGKILLed: out of memory)"
        print(DONE + " " + json.dumps({"ok": False, "why": why}), flush=True)
        continue
    if "fail" in argv:
        print(DONE + " " + json.dumps({"ok": False, "why": "boom"}), flush=True)
        continue
    print(" 50%|#####     | 5/10", file=sys.stderr, flush=True)
    print(DONE + " " + json.dumps({"ok": True, "why": ""}), flush=True)
"""

KEY = ("htdemucs", "4", "32")


@pytest.fixture(autouse=True)
def fake_child(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    script = tmp_path / "fake_serve.py"
    script.write_text(FAKE)
    monkeypatch.setattr(demucs_warm, "SERVE_ARGV", [sys.executable, str(script)])
    monkeypatch.setattr(demucs_warm, "_tight", lambda: False)
    demucs_warm.release()
    yield
    demucs_warm.release()


def song(
    *extra: str,
    key: tuple[str, ...] = KEY,
    progress: list[int] | None = None,
    idle: float = 30.0,
    warm_up: bool = False,
) -> bool:
    sink = cast("ProgressSink", progress.append) if progress is not None else None
    return demucs_warm.separate(
        ["song.wav", *extra], key=key, env={}, on_progress=sink, idle_sec=idle, warm_up=warm_up
    )


def kept_pid() -> int | None:
    child = demucs_warm._idle
    return child.proc.pid if child is not None else None


def test_the_second_song_reuses_the_child_the_first_one_started() -> None:
    heard: list[int] = []
    assert song(progress=heard)
    first = kept_pid()
    assert song(progress=heard)
    assert first is not None and kept_pid() == first
    assert heard == [50, 50], "progress still reaches the job, as from a cold child"


def test_a_different_j_or_thread_count_starts_a_fresh_child() -> None:
    assert song()
    first = kept_pid()
    assert song(key=("htdemucs", "2", "16"))
    assert kept_pid() not in (None, first)


def test_a_job_finding_it_busy_runs_cold_and_no_second_child_starts(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(demucs_warm, "_out", True)
    assert song() is False
    assert demucs_warm._idle is None
    assert song(warm_up=True) is False, "the boot's warm-up skips a child a job holds"


def test_a_job_waits_out_the_boot_warm_up_rather_than_running_a_second_separator() -> None:
    warming = threading.Thread(target=song, args=("slow",), kwargs={"warm_up": True})
    warming.start()
    while not demucs_warm._warming:
        time.sleep(0.01)
    began = time.monotonic()
    assert song(), "it waited, then ran on the warm child, not a cold one beside it"
    assert time.monotonic() - began > 0.3
    warming.join()


def test_the_warm_up_does_not_count_toward_the_recycle(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(demucs_warm, "RECYCLE_SONGS", 2)
    assert song(warm_up=True)
    assert song()
    assert kept_pid() is not None, "one real song in, so it is kept"
    assert song()
    assert demucs_warm._idle is None


def test_a_skipped_warm_up_says_so_and_does_not_print_a_time(capsys: pytest.CaptureFixture[str]) -> None:
    worker_main._warm_up([("warm separator", lambda: False), ("whisper", lambda: None)])
    out = capsys.readouterr().out
    assert "warm: warm separator skipped" in out and "warm separator 0.0 s" not in out
    assert "warm: whisper 0.0 s" in out


def test_the_serve_child_keeps_every_pool_while_songs_come_and_only_its_largest_once_idle() -> None:
    shut: list[int] = []

    class Pool:
        def __init__(self, workers: int) -> None:
            self.workers = workers

        def shutdown(self) -> None:
            shut.append(self.workers)

    pools = cast("dict[int, demucs_pool.ModelProcessPool]", {4: Pool(4), 2: Pool(2)})
    read, write = os.pipe()
    with os.fdopen(read) as stdin, os.fdopen(write, "w", buffering=1) as out:
        out.write('{"argv": ["a"]}\n')
        assert demucs_pool.next_song(stdin, pools, idle_sec=0.2) == '{"argv": ["a"]}\n'
        assert sorted(pools) == [2, 4] and not shut, "a song arriving in time keeps the -j 2 pool"
        threading.Timer(0.5, out.write, args=('{"argv": ["b"]}\n',)).start()
        assert demucs_pool.next_song(stdin, pools, idle_sec=0.2) == '{"argv": ["b"]}\n'
        assert list(pools) == [4] and shut == [2], "idle past the allowance, only the largest is kept"
        out.close()
        assert demucs_pool.next_song(stdin, pools, idle_sec=0.2) == ""
    assert shut == [2]


def test_a_pool_broken_while_idle_is_dropped_so_the_next_song_builds_a_new_one() -> None:
    """#4553: a -j worker SIGKILLed between songs breaks the pool; the next song must not reuse it."""
    shut: list[int] = []

    class Pool:
        def __init__(self, workers: int, broken: bool) -> None:
            self.workers, self._pool = workers, types.SimpleNamespace(_broken=broken)

        def shutdown(self, wait: bool = True) -> None:
            shut.append(self.workers)

    pools = cast("dict[int, demucs_pool.ModelProcessPool]", {4: Pool(4, broken=True)})
    assert demucs_pool.next_song(io.StringIO('{"argv": ["a"]}\n'), pools) == '{"argv": ["a"]}\n'
    assert pools == {} and shut == [4], "the broken pool is shut, so `pool(4)` builds a fresh one"
    pools = cast("dict[int, demucs_pool.ModelProcessPool]", {4: Pool(4, broken=False)})
    demucs_pool.next_song(io.StringIO('{"argv": ["b"]}\n'), pools)
    assert list(pools) == [4] and shut == [4], "a healthy pool is kept"


@pytest.mark.parametrize("trouble", ["fail", "die"])
def test_a_failed_song_raises_and_retires_the_child(trouble: str) -> None:
    assert song()
    with pytest.raises(cli.ToolFailed):
        song(trouble)
    assert demucs_warm._idle is None
    assert song(), "the next song starts a fresh child"


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX signals")
def test_a_warm_child_the_kernel_sigkills_is_out_of_memory() -> None:
    """#3829: the OOM killer's SIGKILL leaves no output; the exit code is the only witness."""
    with pytest.raises(cli.OutOfMemory):
        song("oomkill")
    assert demucs_warm._idle is None


def test_a_warm_child_whose_pool_worker_was_sigkilled_is_out_of_memory() -> None:
    """The #3829 review: the child lives on and says in its `why` that a `-j` worker was SIGKILLed."""
    with pytest.raises(cli.OutOfMemory):
        song("pooloom")
    assert demucs_warm._idle is None


def test_a_child_that_exits_on_its_own_stays_a_tool_error() -> None:
    with pytest.raises(cli.ToolFailed) as failed:
        song("die")
    assert not isinstance(failed.value, cli.OutOfMemory)


def test_a_silent_child_is_stalled_and_killed() -> None:
    with pytest.raises(cli.Stalled):
        song("hang", idle=0.5)
    assert demucs_warm._idle is None


def test_a_stopped_job_kills_its_song() -> None:
    token = cli.CancelToken()
    bound = cli.current_token.set(token)
    try:
        assert song()
        token.cancel()
        with pytest.raises(cli.ToolFailed, match="cancelled"):
            song()
    finally:
        cli.current_token.reset(bound)
    assert demucs_warm._idle is None
    assert token.wait_idle(0), "the slot is not held after the song is stopped"


def test_a_killed_song_holds_its_slot_until_the_group_is_gone(monkeypatch: pytest.MonkeyPatch) -> None:
    """As `cli.run`: the pool workers outlive the child by a moment, and the slot must outlast them."""
    token = cli.CancelToken()
    idle_then: list[bool] = []
    gone = cli._await_group_gone

    def await_group_gone(pgid: int) -> None:
        idle_then.append(token.wait_idle(0))
        gone(pgid)

    monkeypatch.setattr(proc, "_await_group_gone", await_group_gone)
    bound = cli.current_token.set(token)
    try:
        with pytest.raises(cli.Stalled):
            song("hang", idle=0.5)
    finally:
        cli.current_token.reset(bound)
    assert idle_then and idle_then[0] is False, "the slot was let go before the group was"


def test_a_descendant_that_left_the_group_cannot_hold_the_song(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Killed, the song waits out the group's grace and no longer, as `cli.run` does: a process in its own
    session with the child's stdout open held the read, and the slot, until it chose to exit."""
    pid_file = tmp_path / "escaped.pid"
    monkeypatch.setenv("ESCAPED_PID", str(pid_file))
    raised: list[BaseException] = []

    def separate() -> None:
        try:
            song("escape", idle=0.5)
        except BaseException as exc:  # noqa: BLE001 - asserted below
            raised.append(exc)

    worker = threading.Thread(target=separate, daemon=True)
    worker.start()
    try:
        worker.join(15.0)
        assert not worker.is_alive(), "the song still waits on a descendant's stdout"
        assert raised and isinstance(raised[0], cli.Stalled)
    finally:
        with contextlib.suppress(OSError, ValueError):
            os.kill(int(pid_file.read_text()), signal.SIGKILL)


def test_a_child_gone_before_its_song_is_a_tool_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    """Dead since its `poll()`, the write to it raised `BrokenPipeError`, outside the one failure class."""
    monkeypatch.setattr(demucs_warm, "SERVE_ARGV", [sys.executable, "-c", "pass"])
    child = demucs_warm._Child(KEY, {})
    try:
        child.proc.wait(timeout=10.0)
        with pytest.raises(cli.ToolFailed):
            child.separate(["song.wav"], on_progress=None, idle_sec=5.0, timeout_sec=10.0)
    finally:
        child.close()


def test_it_is_recycled_after_its_songs(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(demucs_warm, "RECYCLE_SONGS", 2)
    assert song()
    assert kept_pid() is not None
    assert song()
    assert demucs_warm._idle is None


def test_tight_ram_gives_the_child_back(monkeypatch: pytest.MonkeyPatch) -> None:
    assert song()
    monkeypatch.setattr(demucs_warm, "_tight", lambda: True)
    demucs_warm.release(only_if_stale=True)
    assert demucs_warm._idle is None
    assert song()
    assert demucs_warm._idle is None, "not kept while RAM stays tight"


def test_an_idle_child_is_let_go_after_its_allowance(monkeypatch: pytest.MonkeyPatch) -> None:
    assert song()
    demucs_warm.release(only_if_stale=True)
    assert kept_pid() is not None, "still inside IDLE_SEC"
    monkeypatch.setattr(demucs_warm, "IDLE_SEC", 0.0)
    demucs_warm.release(only_if_stale=True)
    assert demucs_warm._idle is None


def test_torch_demucs_uses_the_warm_child_and_else_a_cold_one(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    sent: list[list[str]] = []
    cold: list[list[str]] = []
    answer = [True]

    def warm(argv: list[str], **_: object) -> bool:
        sent.append(list(argv))
        return answer[0]

    def run(argv: list[str], **_: object) -> str:
        cold.append(list(argv))
        return ""

    monkeypatch.setattr(demucs_warm, "separate", warm)
    monkeypatch.setattr(sep, "run", run)
    demucs = sep.TorchDemucs(device="cpu", jobs=4, threads=32, warm=True)
    out = wrote_stems(tmp_path, "song")
    demucs.separate("/in/song.wav", out)
    assert sent[0][:2] == ["-n", "htdemucs"] and not cold, "demucs.separate's own argv, no interpreter"
    answer[0] = False
    demucs.separate("/in/song.wav", out)
    assert cold and cold[0][2] == "encore_worker.adapters.demucs_pool"
    sep.TorchDemucs(device="cuda", warm=True).separate("/in/song.wav", out)
    assert len(sent) == 2, "never warm off the CPU"


def test_the_warm_separator_picks_itself_and_can_be_set_by_hand() -> None:
    on = hardware.resolve_warm_separator(None, device="cpu", free_ram_gb=60.0, workers=4)
    assert on.count == 1 and "ENCORE_WARM_SEPARATOR=0" in on.why
    tight = hardware.resolve_warm_separator(None, device="cpu", free_ram_gb=6.0, workers=4)
    assert tight.count == 0 and "under 8" in tight.why
    assert hardware.resolve_warm_separator(None, device="cuda", free_ram_gb=60.0, workers=4).count == 0
    forced = hardware.resolve_warm_separator(True, device="cpu", free_ram_gb=6.0, workers=4)
    assert forced.count == 1 and "explicitly on" in forced.why, "1 keeps it past auto's own RAM bar"
    assert hardware.resolve_warm_separator(True, device="cpu:0", free_ram_gb=60.0, workers=4).count == 1
    assert hardware.resolve_warm_separator(False, device="cpu", free_ram_gb=60.0, workers=4).count == 0
    assert Config.from_env({"ENCORE_WARM_SEPARATOR": "0"}).warm_separator is False
    assert Config.from_env({}).warm_separator is None
    # 1706's nit 1: `auto` is the automatic pick, as unset is, not "on".
    assert Config.from_env({"ENCORE_WARM_SEPARATOR": "auto"}).warm_separator is None
    assert Config.from_env({"ENCORE_WARMUP": "AUTO"}).warmup is None


@pytest.mark.parametrize(
    ("device", "backend", "free", "where"),
    [
        ("cuda", "torch", 60.0, "cuda"),
        ("mps", "torch", 60.0, "mps"),
        ("cpu", "mlx", 60.0, "mlx"),
        ("cpu", "torch", 3.0, "3.0 GiB RAM free, under 4"),
    ],
)
def test_set_by_hand_it_reads_off_where_nothing_stays_loaded(
    device: str, backend: str, free: float, where: str
) -> None:
    """#4746: only CPU torch keeps a separator (`TorchDemucs`), and one gives its RAM back under the warm-up's
    floor (`demucs_warm._tight`), so the reported profile must not say it is kept there."""
    kept = hardware.resolve_warm_separator(True, device=device, free_ram_gb=free, workers=4, backend=backend)
    assert kept.count == 0 and kept.why.startswith("explicitly on, but") and where in kept.why
    profile = hardware.resolve_profile(
        concurrency=None,
        threads=None,
        demucs_jobs=None,
        asr_compute=None,
        warmup=None,
        device=device,
        cores=32,
        ram_gb=124.0,
        free_ram_gb=free,
        warm_separator=True,
        backend=backend,
    )
    assert profile.warm_separator.count == 0


def test_the_startup_lines_say_whether_it_is_kept() -> None:
    profile = hardware.resolve_profile(
        concurrency=None,
        threads=None,
        demucs_jobs=None,
        asr_compute=None,
        warmup=None,
        device="cpu",
        cores=32,
        ram_gb=124.0,
        free_ram_gb=60.0,
    )
    assert profile.warm_separator.count == 1
    assert profile.lines()[-1].startswith("warm separator on (auto on")
