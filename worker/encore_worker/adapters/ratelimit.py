"""The one outbound rate gate every provider call passes through.

WHY A GATE AT ALL, when this worker makes one lookup per job: jobs arrive in bursts, the budget is per SOURCE
IP rather than per client object, and on a small free service a burst reads as abuse. SERIALISED, not a
best-effort interval check, with the lock held across the REQUEST and the retries as well as the wait. ONE
GATE PER SERVICE, since the budgets are independent. `threading` rather than `asyncio`, because every provider
call runs inside `asyncio.to_thread` and an `asyncio.Lock` would exclude nothing.

What each choice prevents: `docs/arch/05-worker.md` §6.
"""

from __future__ import annotations

import email.utils
import http.client
import threading
import time
from collections.abc import Callable
from typing import Any

#: Exponential backoff, so one blip does not lose the lookup; BOUNDED, so a genuinely down service degrades
#: to a legible error rather than being hammered forever.
MAX_ATTEMPTS = 3
BACKOFF_BASE_SEC = 1.0

#: One request per second per source IP is what these services ask for. Pacing must be SERIALISED rather
#: than best-effort: a penalty is typically total rather than partial — every request declined until the
#: rate drops — so a single burst costs far more than the second it saves.
MIN_INTERVAL_SEC = 1.0

#: "Wait and try again". 429 is the explicit rate-limit signal; 503 is how a busy service says the same
#: thing. Anything outside this set is the CALLER's status ladder to interpret — a 404 means "no lyrics for
#: this song", which is a normal answer and must not be retried.
RETRY_STATUSES = frozenset({503, 429})

#: The longest `Retry-After` the gate waits out, the lock held. Past it the status is returned at once:
#: retried early it is declined again, and every lookup in the process would queue behind the wait. 10 s,
#: because the lyrics lookups share one gate: a longer sleep stalls every song's lyrics behind it.
MAX_RETRY_AFTER_SEC = 10.0

#: One request's answer: `(status, body)`, or with the seconds its `Retry-After` asked for (`retry_after`).
Answer = tuple[int, str] | tuple[int, str, float | None]

#: Bytes per read of a provider's answer: one `read1` returns what one socket read gave, so the deadline is
#: checked between reads however slowly the answer drips.
_CHUNK = 64 * 1024


def read_by(
    response: Any, ends: float, *, now: Callable[[], float] = time.monotonic, limit: int | None = None
) -> bytes:
    """The whole body of `response`, or `TimeoutError` once the clock passes `ends`, or `ValueError` as soon
    as more than `limit` bytes have arrived, so an oversized answer is never held whole.

    A socket `timeout` bounds each READ, not the answer: a server dripping a byte every few seconds never
    trips it, and the gate is held across the request, so every lookup in the process would queue behind it.
    shortcut: a read already blocked runs out its own `timeout` before this sees the clock, so the bound is
    `ends` plus one read timeout; tighten with the socket's own timeout if that ever matters.
    """
    chunks: list[bytes] = []
    size = 0
    while chunk := response.read1(_CHUNK):
        chunks.append(chunk)
        size += len(chunk)
        if limit is not None and size > limit:
            raise ValueError(f"the provider's answer is over {limit} bytes")
        if now() > ends:
            raise TimeoutError("the provider's answer did not arrive within its deadline")
    body = b"".join(chunks)
    # `read1` ends quietly where `read` raised: a reply short of its Content-Length is still a fault (#4672).
    missing = getattr(response, "length", None)
    if missing:
        raise http.client.IncompleteRead(body, missing)
    return body


def retry_after(headers: Any, *, now: Callable[[], float] = time.time) -> float | None:
    """The seconds a 429 or 503's `Retry-After` header asks for, or None when it has none or it is unreadable.
    Either form: delta-seconds, or an HTTP date (as many seconds from `now`, never below 0)."""
    raw = str((headers.get("Retry-After") if headers is not None else None) or "").strip()
    if not raw:
        return None
    if raw.isdigit():
        return float(raw)
    try:
        when = email.utils.parsedate_to_datetime(raw)
    except (TypeError, ValueError):
        return None
    return max(0.0, when.timestamp() - now())


class RateLimiter:
    """One gate every call to a provider passes through, one at a time.

    Counters exist so an operator can tell "the provider is throttling us" from "the network is slow" — a
    paced call is indistinguishable from a slow one from the outside.

    `now`/`sleep` are injected purely so tests are hermetic: a real `time.sleep(1.0)` per call would make the
    suite wait seconds to prove something about arithmetic.
    """

    def __init__(
        self,
        min_interval: float = MIN_INTERVAL_SEC,
        *,
        retry_statuses: frozenset[int] | set[int] = RETRY_STATUSES,
        now: Callable[[], float] | None = None,
        sleep: Callable[[float], None] | None = None,
    ) -> None:
        self._min_interval = min_interval
        self._retry_statuses = frozenset(retry_statuses)
        self._lock = threading.Lock()
        self._now = now or time.monotonic
        self._sleep = sleep or time.sleep
        #: None, not 0.0: "never called" must stay distinguishable from "called at t=0", which is falsy.
        self._last_call: float | None = None
        self.calls = 0
        self.retries = 0
        self.throttled = 0
        self.waited_sec = 0.0

    def _pace(self) -> None:
        """Sleep until the minimum interval since the last call has elapsed."""
        if self._last_call is not None:
            elapsed = self._now() - self._last_call
            if elapsed < self._min_interval:
                wait = self._min_interval - elapsed
                self.waited_sec += wait
                self._sleep(wait)
        self._last_call = self._now()

    def run(self, call: Callable[[], Answer]) -> tuple[int, str]:
        """Execute one paced request under the gate, retrying a transient status with backoff.

        Returns the LAST (status, body) seen rather than raising: the caller's status ladder decides what a
        retried-out failure means, and a provider miss (404) is a normal answer rather than an error. A
        `Retry-After` the answer carries is waited out when longer than the backoff, and ends the retries when
        past `MAX_RETRY_AFTER_SEC`.
        """
        with self._lock:
            status, body = 0, ""
            for attempt in range(1, MAX_ATTEMPTS + 1):
                self._pace()
                self.calls += 1
                answer = call()
                status, body = answer[0], answer[1]
                if status not in self._retry_statuses:
                    return status, body
                # Over the limit, or the service is busy: same remedy either way.
                self.throttled += 1
                wanted = answer[2] if len(answer) == 3 else None
                if attempt == MAX_ATTEMPTS or (wanted is not None and wanted > MAX_RETRY_AFTER_SEC):
                    return status, body
                self.retries += 1
                backoff = max(BACKOFF_BASE_SEC * (2 ** (attempt - 1)), wanted or 0.0)
                self.waited_sec += backoff
                self._sleep(backoff)
            return status, body  # unreachable; kept for the type checker

    def stats(self) -> dict[str, Any]:
        """Counters for the operator. `waited_sec` is the whole point: it separates "we are being paced" from
        "the network is slow", which look identical from outside."""
        return {
            "calls": self.calls,
            "retries": self.retries,
            "throttled": self.throttled,
            "waited_sec": round(self.waited_sec, 2),
        }
