"""The warm separator: one `demucs_pool --serve` child kept loaded between songs on a CPU box (#1357).

It pays a cold separation's start-up (process, model, `-j` pool workers) once. At most ONE is kept, only while
nobody is using it: a job that finds it busy runs today's cold child, or waits out the boot's warm-up. It is
retired after `RECYCLE_SONGS` songs, `IDLE_SEC` unused, a failure, stop or stall, a different key, or tight
free RAM. The caller's key is (model, threads), not `-j`: the child keeps a pool per `-j` (#1753). The boot
starts one (`start_warm`). Each song keeps `cli.run`'s cancel, idle and deadline rules. docs/arch/05-worker.md
§9.3 has the measurements.
"""

from __future__ import annotations

import atexit
import contextlib
import json
import os
import subprocess
import sys
import threading
import time
from collections.abc import Mapping, Sequence

from encore_worker.adapters import cli, proc
from encore_worker.adapters.demucs_pool import DONE
from encore_worker.adapters.ports import ProgressSink
from encore_worker.host import hardware

#: Songs one child separates before it is replaced, so a slow leak never outlives an evening.
RECYCLE_SONGS = 20
#: How long an unused child keeps its RAM before it is let go.
IDLE_SEC = 600.0
#: How often an idle child is checked for `IDLE_SEC` and for memory pressure.
_SWEEP_SEC = 30.0
#: The child. A list so a test can stand a fake in for demucs.
SERVE_ARGV = [sys.executable, "-m", "encore_worker.adapters.demucs_pool", "--serve"]


def _tight() -> bool:
    """Is free RAM under what the boot warm-up needs? Then a warm separator gives its memory back."""
    free = hardware.memory_gb()[1]
    return free is not None and free < hardware.WARMUP_MIN_FREE_RAM_GB


class _Child:
    """One `--serve` process, in its own process group like every `cli.run` child."""

    def __init__(self, key: tuple[str, ...], env: Mapping[str, str]) -> None:
        self.key = key
        self.songs = 0
        self.used = time.monotonic()
        self.proc = subprocess.Popen(  # noqa: S603 - a fixed argv
            list(SERVE_ARGV),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            errors="replace",  # as `proc.run`: a song's own tag bytes must not kill the read (#3847)
            bufsize=1,
            start_new_session=True,
            env={**os.environ, **env},
        )

    def close(self) -> None:
        cli._kill_group(self.proc)
        with contextlib.suppress(Exception):
            self.proc.wait(timeout=cli._GROUP_GONE_SEC)
        cli._await_group_gone(self.proc.pid)

    def separate(
        self, argv: Sequence[str], *, on_progress: ProgressSink | None, idle_sec: float, timeout_sec: float
    ) -> None:
        """Run one song to its `DONE` line. Raises as `cli.run` does, through the same `proc.Drain` and
        `proc.failure` (#3918), so a failure is the same class cold and warm. The caller then retires the
        child."""
        stdin = self.proc.stdin
        if stdin is None:  # pragma: no cover - unreachable with PIPE
            raise cli.ToolFailed(argv, -1, "no pipes")
        token = cli.current_token.get()
        if token is not None and token.cancelled:
            raise cli.ToolFailed(argv, -1, "cancelled")
        drain = proc.Drain(
            self.proc,
            token=token,
            timeout_sec=timeout_sec,
            idle_sec=idle_sec,
            on_progress=on_progress,
            name="warm-demucs",
            until=DONE,
        )
        if token is not None:
            token._started()
        try:
            try:
                stdin.write(json.dumps({"argv": list(argv)}) + "\n")
                stdin.flush()
            except OSError as gone:
                # Died since its `poll()`: a dead child, classed as one, not a `BrokenPipeError` (#3918).
                with contextlib.suppress(subprocess.TimeoutExpired):
                    self.proc.wait(timeout=cli._GROUP_GONE_SEC)
                raise proc.failure(argv, self.proc.returncode or -1, str(gone), tool="demucs") from gone
            drain.start()
            # As `cli.run`: once killed, the read waits out the group's grace and no longer, so a descendant
            # that left the group with stdout open cannot hold the song, and its slot, for good.
            while drain.reader.is_alive() and not drain.why:
                drain.reader.join(proc._WATCH_SEC)
            drain.reader.join(cli._GROUP_GONE_SEC)
        finally:
            drain.stop()
            if drain.why:
                # As `cli.run`: the slot outlasts the killed group's pool workers, not just the child.
                proc._await_group_gone(self.proc.pid)
            if token is not None:
                token._ended()
        drain.raise_if_stopped(argv)
        output = drain.output
        if drain.last is None:  # the child died mid-song
            # Its stdout closed as it died; reap it so a SIGKILL shows in its exit code (#3829).
            with contextlib.suppress(subprocess.TimeoutExpired):
                self.proc.wait(timeout=cli._GROUP_GONE_SEC)
            raise proc.failure(argv, self.proc.returncode or -1, output, tool="demucs")
        result = json.loads(drain.last[len(DONE) :])
        if not result.get("ok"):
            # The child's `why` is the exception's own `Type: message` line, like a traceback's last line.
            # A `-j` pool worker the OOM killer took says so there (`demucs_pool.pool_death`).
            raise proc.failure(argv, 1, f"{output}\n{result.get('why', '')}", tool="demucs")


_lock = threading.Lock()
#: Signalled when the child comes back, so a job can wait out the boot's warm-up.
_back = threading.Condition(_lock)
#: The child kept warm while nobody is using it, whether one is out right now, and whether with the warm-up.
_idle: _Child | None = None
_out = False
_warming = False
_sweeper: threading.Thread | None = None


def separate(
    argv: Sequence[str],
    *,
    key: tuple[str, ...],
    env: Mapping[str, str],
    on_progress: ProgressSink | None,
    idle_sec: float,
    timeout_sec: float = 3600.0,
    warm_up: bool = False,
) -> bool:
    """Separate one song on the warm child (`argv` is `demucs.separate`'s), starting one if none fits.

    False, with nothing run, when the warm child is out with another job: the caller runs the cold path. A job
    waits out the boot's warm-up instead, so no cold separator runs beside it outside the `-j` budget (#1762).
    `warm_up` is that warm-up: it never waits, and its clip does not count toward `RECYCLE_SONGS`.
    """
    global _idle, _out, _warming
    with _lock:
        while _out and _warming and not warm_up:
            _back.wait()
        if _out:
            return False
        _out, _warming = True, warm_up
        child, _idle = _idle, None
    try:
        if child is not None and (child.key != key or child.proc.poll() is not None or _tight()):
            child.close()
            child = None
        if child is None:
            child = _Child(key, env)
        try:
            child.separate(argv, on_progress=on_progress, idle_sec=idle_sec, timeout_sec=timeout_sec)
        except BaseException:
            child.close()
            raise
        if not warm_up:
            child.songs += 1
        child.used = time.monotonic()
        if child.songs >= RECYCLE_SONGS or _tight():
            child.close()
        else:
            with _lock:
                _idle = child
            _start_sweeper()
        return True
    finally:
        with _lock:
            _out = _warming = False
            _back.notify_all()


def _start_sweeper() -> None:
    global _sweeper
    with _lock:
        if _sweeper is not None:
            return
        _sweeper = threading.Thread(target=_sweep, name="warm-demucs-sweep", daemon=True)
    _sweeper.start()


def _sweep() -> None:
    while True:
        time.sleep(_SWEEP_SEC)
        release(only_if_stale=True)


def release(*, only_if_stale: bool = False) -> None:
    """Let the idle child go: always, or (`only_if_stale`) when it has sat `IDLE_SEC` or RAM is tight."""
    global _idle
    with _lock:
        child = _idle
        if child is None or (only_if_stale and time.monotonic() - child.used < IDLE_SEC and not _tight()):
            return
        _idle = None
    child.close()


atexit.register(release)
