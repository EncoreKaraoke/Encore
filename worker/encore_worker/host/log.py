"""The worker's one log line: `[worker] ...` on stdout, flushed, which is what an operator reads.

Every layer may import `host`, so `domain/` warns through here rather than printing, and the process-wide
memory of what was already said lives here rather than in a domain module (#5466).
"""

from __future__ import annotations

import threading

_SAID: set[str] = set()
_SAID_LOCK = threading.Lock()


def warn(message: str) -> None:
    """One operator-facing line."""
    print(f"[worker] {message}", flush=True)


def dropped(what: str, exc: BaseException) -> None:
    """A failure the caller degrades past, with the reason it would otherwise lose."""
    warn(f"{what} ({type(exc).__name__}: {exc})")


def dropped_once(source: str, exc: BaseException) -> None:
    """`dropped` for a backend that fails per item: the first failure is said, the rest of the process is
    quiet, so a backend that breaks on every line says so once."""
    with _SAID_LOCK:
        if source in _SAID:
            return
        _SAID.add(source)
    dropped(f"{source} failed, falling back", exc)
