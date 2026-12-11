"""Running a tool: one subprocess to completion, its output, and the job token that can stop it.

SYNCHRONOUS, every caller already being inside `asyncio.to_thread`. The cancel and stall rules are
docs/arch/05-worker.md §2 (WK-02, WK-03).
"""

from __future__ import annotations

import contextlib
import os
import re
import signal
import subprocess
import threading
import time
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextvars import ContextVar
from typing import Any

from encore_worker.adapters.ports import InfraFault, ProgressSink

#: yt-dlp writes progress as a percentage; this is the only shape worth parsing out of its output.
_PCT = re.compile(r"\[download\]\s+(\d{1,3})(?:\.\d+)?%")

#: demucs's tqdm bar, ` 45%|████▌     | 52.6/117.0 [00:10<00:12, 5.10seconds/s]`. Carriage-return separated,
#: which `run`'s text-mode read already splits into lines.
_BAR = re.compile(r"^\s*(\d{1,3})%\|")


class ToolFailed(RuntimeError):
    """A subprocess exited non-zero. Carries its output, because the message is the diagnosis."""

    def __init__(self, argv: Sequence[str], code: int, output: str) -> None:
        super().__init__(f"{argv[0]} exited {code}: {output.strip()[-400:]}")
        self.argv = tuple(argv)
        self.code = code
        self.output = output

    def __reduce__(self) -> tuple[type[ToolFailed], tuple[tuple[str, ...], int, str]]:
        # DBOS pickles a workflow's exception. The default reduce replays `__init__` with `self.args` — the
        # one formatted message — so unpickling raised a TypeError that replaced the diagnosis it carried.
        return (type(self), (self.argv, self.code, self.output))


#: Substrings every accelerator uses to say "not enough memory", matched case-insensitively against a failed
#: command's combined output. Why these exist rather than a VRAM gate: docs/arch/05-worker.md §2.1.
OOM_MARKERS = (
    "out of memory",
    "outofmemoryerror",
    "cuda error: out of memory",
    "mps backend out of memory",
    "hip out of memory",
    "failed to allocate",
    "cannot allocate memory",
    # Not "brokenprocesspool": a pool also breaks on a segfault. `demucs_pool.pool_death` says which.
)

#: The OOM killer leaves no message of its own, only the shell's: a line that is just `Killed`, or bash's
#: `...: line 3: 4242 Killed ...`. Never a bare "killed" anywhere, which a song's tags carry (#3846).
_KILLED = re.compile(r"^\s*killed\s*$|: line \d+: +\d+ killed\b", re.IGNORECASE | re.MULTILINE)


class OutOfMemory(InfraFault):
    """A model needed more memory than this box has.

    NOT retryable: the same model on the same audio on the same box exhausts the same memory every time, and
    it is recoverable only by CHANGING something, which is a person's decision. An `InfraFault`, so an
    alignment step lets it through rather than declining one attempt over it.
    """

    retryable = False


class BrokenInstall(ToolFailed):
    """A tool that can't start on this install: a native module built for another runtime (#3581: mlx-audio-io
    built for mlx 0.32.5 under 0.32.2), a library or Python module that is missing.

    NOT retryable: the next attempt runs the same files and fails the same way, so it fails once, with the
    tool's own message. Still a `ToolFailed`, so every caller that reads a tool's failure keeps reading it.
    """

    retryable = False


#: What a tool that can't start says, matched case-insensitively. The first is mlx-audio-io's own, the next
#: two macOS's loader, the last nanobind's when two extensions disagree on its ABI (#5482); a traceback's
#: last line names an import that failed.
BROKEN_INSTALL_MARKERS = (
    "against the mlx you actually run",
    "library not loaded:",
    "symbol not found",
    "unable to convert function return value to a python type",
)
_IMPORT_FAILED = re.compile(r"^(?:ImportError|ModuleNotFoundError):", re.MULTILINE)


def looks_like_broken_install(output: str) -> bool:
    """Did this failure come from the install rather than the input? Read off the tool's own output."""
    low = output.lower()
    return any(marker in low for marker in BROKEN_INSTALL_MARKERS) or bool(_IMPORT_FAILED.search(output))


#: What ffmpeg echoes about the FILE: its `Input #0, …, from '<path>':` header and each indented `tag : value`
#: line (a continuation is `   : value`). A song titled "Out of Memory" is not one (#4559).
_FFMPEG_ECHO = re.compile(r"^(?:(?:Input|Output) #\d+,.*|\s+(?:[^\s:]+(?: [^\s:]+)*\s+)?: .*)$", re.MULTILINE)


def looks_like_oom(output: str) -> bool:
    """Did this failure run out of memory? Read off the command's own output, a subprocess being unable to
    raise a typed exception across the boundary. ffmpeg's echo of the file's path and tags is left out."""
    output = _FFMPEG_ECHO.sub("", output)
    low = output.lower()
    return any(marker in low for marker in OOM_MARKERS) or bool(_KILLED.search(output))


class CancelToken:
    """One job's stop signal, and a count of the children it still has alive.

    The count is what lets the transport keep a cancelled job's slot until its work has REALLY stopped: an
    `asyncio` cancel ends the awaiting coroutine at once, while the child it was waiting on keeps running in
    its thread (WK-02).
    """

    def __init__(self) -> None:
        self._stop = threading.Event()
        self._live = 0
        self._idle = threading.Condition()

    def cancel(self) -> None:
        self._stop.set()

    @property
    def cancelled(self) -> bool:
        return self._stop.is_set()

    def wait_idle(self, timeout_sec: float | None) -> bool:
        """Block until no child of this job is alive (None: however long). False if one still is."""
        with self._idle:
            return self._idle.wait_for(lambda: self._live == 0, timeout_sec)

    @contextlib.contextmanager
    def busy(self) -> Iterator[None]:
        """Count work that is not a `run` child (an in-process separator) as alive, so its slot is held too.
        Entered in the WORKER THREAD, never around the `await`: a cancelled await would leave it at once."""
        self._started()
        try:
            yield
        finally:
            self._ended()

    def _started(self) -> None:
        with self._idle:
            self._live += 1

    def _ended(self) -> None:
        with self._idle:
            self._live -= 1
            self._idle.notify_all()


def in_job[T](fn: Callable[..., T], *args: Any, **kwargs: Any) -> T:
    """Call `fn` counted on the running job's token. For `asyncio.to_thread(in_job, port.method, …)`."""
    token = current_token.get()
    if token is None:
        return fn(*args, **kwargs)
    with token.busy():
        return fn(*args, **kwargs)


class Stalled(ToolFailed):
    """A tool printed nothing for its whole idle allowance: hung, not slow.

    NOT retryable. The same source stalls the same way on the next attempt, and three attempts of a hung
    download were three hours of "Making karaoke…" before the room was told; this way it is about a minute.
    """

    retryable = False


class TimedOut(ToolFailed):
    """A tool ran past its wall-clock limit. NOT retryable: the same song here hits it again (#3829)."""

    retryable = False


def watchdog_fault(argv: Sequence[str], why: str) -> ToolFailed:
    """The failure for a run the watchdog ended, typed by why it did."""
    kind = Stalled if why.startswith("stalled") else TimedOut if why.startswith("timed out") else ToolFailed
    return kind(argv, -1, why)


#: What `Popen` reports for a child the kernel SIGKILLed. None on Windows, which has no signals to read.
_SIGKILLED = -signal.SIGKILL if hasattr(signal, "SIGKILL") else None


def died_of_oom(code: int | None, output: str) -> bool:
    """Did a child the watchdog did NOT kill run out of memory? Its own words, or a SIGKILL nobody here sent:
    the kernel or cgroup OOM killer, which prints nothing when no shell is there to (#3829).
    shortcut: a stray `kill -9` from outside reads as OOM too; read cgroup `memory.events` if that bites."""
    return looks_like_oom(output) or (code is not None and code == _SIGKILLED)


#: The running job's token. A context variable rather than a parameter on every adapter, because
#: `asyncio.to_thread` carries the caller's context into its thread: the job sets it once and every `run`
#: under it, however deep, can be stopped.
current_token: ContextVar[CancelToken | None] = ContextVar("encore_cancel_token", default=None)

#: Every running job's token, by job id (`token_for`), read back by `bind` and `_stop`.
tokens: dict[str, CancelToken] = {}


def token_for(job_id: str) -> CancelToken:
    """Job `job_id`'s one token, made by whichever asks first: the transport's job runner, or a run DBOS
    recovered at launch before core sent the job again, which the runner then joins (#4670)."""
    return tokens.setdefault(job_id, CancelToken())


#: The jobs the transport's runner holds; it or `_stop` pops their tokens, never the workflow body.
runners: set[str] = set()


def bind(job_id: str) -> None:
    """Make job `job_id`'s token the current one, on whichever loop and context this runs."""
    current_token.set(token_for(job_id))


def release(job_id: str) -> None:
    """A workflow body's end: drop the token a recovered run made, unless a runner holds the job. Else a run
    core never sends again keeps it, and the scratch sweep skips that job until the worker restarts."""
    if job_id not in runners:
        tokens.pop(job_id, None)


#: How often the watchdog looks at the deadline and the token. Bounds how late a kill can land.
_WATCH_SEC = 0.5


def run(
    argv: Sequence[str],
    *,
    on_progress: ProgressSink | None = None,
    timeout_sec: float = 3600.0,
    idle_sec: float | None = None,
    cancel: CancelToken | None = None,
    env: Mapping[str, str] | None = None,
    check: bool = True,
    progress_after: re.Pattern[str] | None = None,
) -> str:
    """Run a command to completion, returning its combined output. `env` is laid over this process's.
    `check=False` returns the output whatever the exit, for a probe that exits non-zero by design (#4559).
    `progress_after` reports no figure until a line matches it: what a tool prints before is not the work.

    SYNCHRONOUS on purpose, every caller already being inside `asyncio.to_thread`. The child gets its own
    process group, so a kill takes the whole tree. The deadline, the token and `idle_sec` (no output for
    that long: `Stalled`) are a WATCHDOG thread's to enforce, because reading output blocks (WK-03).
    """
    token = cancel if cancel is not None else current_token.get()
    # Counted BEFORE the check: a cancel that lands while the child is being started then finds this run live
    # and waits for it, instead of freeing the slot as the child appears.
    if token is not None:
        token._started()
    try:
        if token is not None and token.cancelled:
            # A DBOS step retry, or the next step of a job already stopped: nothing to start.
            raise ToolFailed(argv, -1, "cancelled")
        proc = subprocess.Popen(  # noqa: S603 - argv is built by the pure builders above, never a shell string
            list(argv),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            # A tool echoes the FILE's own bytes (ffmpeg -i prints its tags): one raw Latin-1 byte must not
            # raise past every caller's `except ToolFailed` (#3847). Nothing parsed here is outside ASCII.
            errors="replace",
            bufsize=1,
            start_new_session=True,
            env={**os.environ, **env} if env else None,
        )
    except BaseException:
        if token is not None:
            token._ended()
        raise
    name = os.path.basename(argv[0])
    drain = Drain(
        proc,
        token=token,
        timeout_sec=timeout_sec,
        idle_sec=idle_sec,
        on_progress=on_progress,
        name=name,
        progress_after=progress_after,
    )
    try:
        # Inside the `try`: a thread that can't start (no memory, no threads left) still kills the child and
        # uncounts the run below, or `_stop` would wait on this slot for good.
        drain.start()
        code = proc.wait()
        # Drain every line before returning: the last ones carry the final figure and ffmpeg's report. A kill,
        # before the child exited or after, ends that wait at the group grace: a descendant that left the
        # group with stdout open (`setsid`) would otherwise hold the read, and the slot, until it chose to go.
        while drain.reader.is_alive() and not drain.why:
            drain.reader.join(_WATCH_SEC)
        drain.reader.join(_GROUP_GONE_SEC)
    except BaseException:
        _kill_group(proc)
        proc.wait()
        drain.why.append("raised")
        raise
    finally:
        drain.stop()
        if drain.why:
            # Reaping the child is not the group being gone: its own children die a moment later, and the slot
            # this count holds must outlast them.
            _await_group_gone(proc.pid)
        if token is not None:
            token._ended()
    drain.raise_if_stopped(argv)
    output = drain.output
    if code != 0 and check:
        raise failure(argv, code, output)
    return output


def failure(
    argv: Sequence[str], code: int, output: str, *, tool: str | None = None
) -> ToolFailed | OutOfMemory:
    """What a tool that ended badly raises, read off its exit and output. The ONE classification, so a
    failure is the same class from a cold child and the warm one (#3918). `tool` names it if it ran out of
    memory."""
    if died_of_oom(code, output):
        # Raised INSTEAD of ToolFailed, so the non-retryable classification survives the boundary.
        return OutOfMemory(
            f"{tool or argv[0]} ran out of memory. This model needs more than this box has — try a smaller "
            f"model, or a box with more memory. Exit {code}."
        )
    return (BrokenInstall if looks_like_broken_install(output) else ToolFailed)(argv, code, output)


class Drain:
    """A child's watchdog and output reader, for `run` and the warm separator alike (#3918).

    The watchdog kills the group on cancel, deadline or `idle_sec` of silence; the reader collects lines and
    feeds progress, and kills too if the sink raises. `until` ends the read at a line (the warm child's DONE,
    kept in `last`) while the child lives on. The caller starts, waits, `stop`s, then `raise_if_stopped`.
    """

    def __init__(
        self,
        proc: subprocess.Popen[str],
        *,
        token: CancelToken | None,
        timeout_sec: float,
        idle_sec: float | None,
        on_progress: ProgressSink | None,
        name: str,
        until: str | None = None,
        progress_after: re.Pattern[str] | None = None,
    ) -> None:
        # `stdout=PIPE` guarantees this; narrowed without an `assert`, which `-O` would strip.
        if proc.stdout is None:  # pragma: no cover - unreachable with stdout=PIPE
            raise ToolFailed([name], -1, "no stdout pipe")
        self.proc, self.stream, self.token, self.until = proc, proc.stdout, token, until
        self.timeout_sec, self.idle_sec, self.on_progress = timeout_sec, idle_sec, on_progress
        #: Until a line matches this, no figure is reported (`run`'s `progress_after`); None once one has.
        self.progress_after = progress_after
        self.lines: list[str] = []
        self.last: str | None = None  # the `until` line, once read
        self.why: list[str] = []  # set before a kill, read after the child is reaped
        self.failed: list[BaseException] = []  # what the reader raised (a progress sink's fault)
        self.heard = time.monotonic()  # when the child last printed a line
        self.done = threading.Event()
        self.watchdog = threading.Thread(target=self._watch, name=f"watch-{name}", daemon=True)
        self.reader = threading.Thread(target=self._read, name=f"read-{name}", daemon=True)

    @property
    def output(self) -> str:
        return "".join(self.lines)

    def start(self) -> None:
        self.watchdog.start()
        self.reader.start()

    def stop(self) -> None:
        self.done.set()
        if self.watchdog.ident is not None:  # joining a thread that never started raises
            self.watchdog.join()

    def raise_if_stopped(self, argv: Sequence[str]) -> None:
        """Re-raise the sink's fault, or the watchdog's kill as `Stalled` or `ToolFailed`."""
        if self.failed:
            raise self.failed[0]
        if self.why:
            raise watchdog_fault(argv, self.why[0])

    def _watch(self) -> None:
        deadline = time.monotonic() + self.timeout_sec
        while not self.done.wait(_WATCH_SEC):
            now = time.monotonic()
            if self.token is not None and self.token.cancelled:
                self.why.append("cancelled")
            elif now >= deadline:
                self.why.append(f"timed out after {self.timeout_sec:.0f}s")
            elif self.idle_sec is not None and now - self.heard >= self.idle_sec:
                self.why.append(f"stalled: no output for {self.idle_sec:.0f}s")
            else:
                continue
            _kill_group(self.proc)
            return

    def _read(self) -> None:
        try:
            for line in self.stream:
                self.heard = time.monotonic()
                if self.until is not None and line.startswith(self.until):
                    self.last = line
                    return
                self.lines.append(line)
                # A killed run reports nothing more, even from a descendant that outlives it: its job is over.
                if self.progress_after is not None:
                    if self.progress_after.search(line):
                        self.progress_after = None
                    continue
                if self.on_progress is not None and not self.why:
                    pct = parse_pct(line)
                    if pct is not None:
                        self.on_progress(pct)
        except BaseException as exc:  # noqa: BLE001 - handed to the calling thread
            self.failed.append(exc)
            self.why.append("raised")  # a kill like the watchdog's, so the slot waits for the group
            _kill_group(self.proc)


def _kill_group(proc: subprocess.Popen[str]) -> None:
    """SIGKILL the child's whole process group. Already gone is fine: it is the outcome wanted."""
    if proc.returncode is not None and not _group_alive(proc.pid):
        # The leader is reaped and the group is empty, so its number is nobody's: the kernel may hand it to a
        # new group. A live member pins it, so a kill that can matter still goes out. Linux only: without
        # /proc (macOS) `_group_alive` is `killpg(pgid, 0)`, so a REUSED number reads alive and is killed.
        # shortcut: no reuse guard off Linux; reuse inside one drain is unlikely. Upgrade if macOS sees it.
        return
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.killpg(proc.pid, signal.SIGKILL)


#: The longest a killed group's stragglers are waited for. They die in milliseconds; this only bounds a box
#: where the group cannot be inspected.
_GROUP_GONE_SEC = 2.0


def _await_group_gone(pgid: int) -> None:
    """Block until no LIVE process of group `pgid` is left, or `_GROUP_GONE_SEC` has passed."""
    deadline = time.monotonic() + _GROUP_GONE_SEC
    while time.monotonic() < deadline and _group_alive(pgid):
        time.sleep(0.02)


def _group_alive(pgid: int) -> bool:
    """Does group `pgid` have a member that is not a zombie? On Linux, read off /proc, because a zombie stays
    a member until it is reaped, and a container whose PID 1 reaps nothing (the worker image) never does.
    Elsewhere, any member at all counts."""
    if not os.path.isdir("/proc/self"):
        try:
            os.killpg(pgid, 0)
        except (ProcessLookupError, PermissionError):
            return False
        return True
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        try:
            with open(f"/proc/{entry}/stat") as stat:
                # `pid (comm) state ppid pgrp …`; comm may hold spaces, so split after its closing paren.
                fields = stat.read().rsplit(")", 1)[1].split()
        except OSError:
            continue
        if int(fields[2]) == pgid and fields[0] != "Z":
            return True
    return False


def parse_pct(line: str) -> int | None:
    """A 0..100 percentage from a yt-dlp or demucs progress line, or None. Clamped, never trusted blindly."""
    found = _PCT.search(line) or _BAR.search(line)
    if found is None:
        return None
    return max(0, min(100, int(found.group(1))))
