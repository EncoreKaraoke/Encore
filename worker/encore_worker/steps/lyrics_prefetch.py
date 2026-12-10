"""Provider lyrics lookups started while a song separates, kept for its align job (#3928).

The lookup needs only the job's lookup keys and the audio's duration, both known when a stems job has acquired
its audio, so it runs during separation rather than after it. Per process and in memory: align on another
worker simply looks the song up itself. An entry is taken once, so a later remake asks the providers again.
"""

from __future__ import annotations

import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Sequence
from concurrent.futures import Future

from encore_worker.adapters.ports import LyricsProvider
from encore_worker.domain.document import Segment

#: Longer than any separation the worker runs, so a lookup started at the stems step is still there for
#: align; a fresh lookup is cheap after that.
TTL_SEC = 1800.0
#: A bound on what songs nobody aligned (a re-separation, a deleted song) can leave behind.
MAX_ENTRIES = 64
#: Seconds align waits on a started lookup, twice, before it asks the provider itself (#4525, #4719). One
#: lookup's own retries end within about 42 s (lrcmux 3 paced 12 s attempts, LRCLIB about 39 s), so one wait
#: covers them; a queue behind other songs' lookups on the shared gate can pass it.
WAIT_SEC = 60.0

Key = tuple[str, str, str, str, float]
#: A provider's sheet and the upstream that supplied it (a multiplexer's), or None.
Sourced = tuple[Sequence[Segment], str | None]

_LOCK = threading.Lock()
_PENDING: OrderedDict[Key, tuple[float, Future[Sourced]]] = OrderedDict()


def look_up(provider: LyricsProvider, *, artist: str, track: str, duration_sec: float | None) -> Sourced:
    """One lookup and its upstream, from this call's own answer: a provider with `lookup` (lrcmux) names it
    on the result, never on state shared by every job's lookups (#4718). Any other provider has none."""
    lookup = getattr(provider, "lookup", None)
    if lookup is None:
        return provider.fetch(artist=artist, track=track, duration_sec=duration_sec), None
    result = lookup(artist=artist, track=track, duration_sec=duration_sec)
    return result.segments, result.source


def _key(provider: LyricsProvider, media_id: str, artist: str, track: str, duration_sec: float) -> Key:
    return (media_id, provider.name, artist, track, duration_sec)


def start(
    providers: Sequence[LyricsProvider],
    *,
    media_id: str,
    artist: str,
    track: str,
    duration_sec: float,
    clock: Callable[[], float] = time.monotonic,
) -> None:
    """Start each provider's lookup on a daemon thread, unless one for the same keys is already held. Never
    raises: a thread that won't start leaves its future failed with that error (#4525)."""
    now = clock()
    with _LOCK:
        _expire(now)
        for provider in providers:
            key = _key(provider, media_id, artist, track, duration_sec)
            if key in _PENDING:
                continue
            future: Future[Sourced] = Future()
            _PENDING[key] = (now, future)
            try:
                threading.Thread(
                    target=_run,
                    args=(future, provider, artist, track, duration_sec),
                    name="lyrics-prefetch",
                    daemon=True,
                ).start()
            except Exception as failed:  # noqa: BLE001 - e.g. "can't start new thread": align looks it up itself
                future.set_exception(failed)
        while len(_PENDING) > MAX_ENTRIES:
            _PENDING.popitem(last=False)


def take(
    provider: LyricsProvider,
    *,
    media_id: str,
    artist: str,
    track: str,
    duration_sec: float,
    clock: Callable[[], float] = time.monotonic,
) -> Future[Sourced] | None:
    """The lookup started for exactly these keys, removed from the cache; None when there is none in date."""
    with _LOCK:
        _expire(clock())
        held = _PENDING.pop(_key(provider, media_id, artist, track, duration_sec), None)
    return None if held is None else held[1]


def clear() -> None:
    with _LOCK:
        _PENDING.clear()


def _expire(now: float) -> None:
    for key in [k for k, (at, _f) in _PENDING.items() if now - at > TTL_SEC]:
        del _PENDING[key]


def _run(
    future: Future[Sourced], provider: LyricsProvider, artist: str, track: str, duration_sec: float
) -> None:
    if not future.set_running_or_notify_cancel():
        return
    try:
        future.set_result(look_up(provider, artist=artist, track=track, duration_sec=duration_sec))
    except BaseException as failed:  # noqa: BLE001 - handed to the align job, which looks it up itself
        future.set_exception(failed)
