"""amll-ttml-db: word-timed TTML with singers and backing vocals, fetched on demand (#5819 phase 2).

The markup is CC0 but the lyric text is the publishers', so nothing is bundled: the index is fetched by a
plain GET that names no song and is cached for a day, and a song's files only when its artist and title
match. Every failure is None, which leaves the document as it would have been. docs/arch/05-worker.md §6.
"""

from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from typing import Any

from encore_worker.adapters.ratelimit import read_by
from encore_worker.domain.lyrics.policy import normalised_words
from encore_worker.host import log

BASE_URL = "https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/"
INDEX = "metadata/raw-lyrics-index.jsonl"
USER_AGENT = "encore-worker (karaoke lyrics alignment)"
TIMEOUT_SEC = 8.0
#: The index is re-read at most this often; a failed refresh keeps the copy on disk.
INDEX_TTL_SEC = 24 * 3600.0
#: The newest files of one song tried, a song with a second version (another language, another cut) having
#: two entries, and the caller's line match deciding which describes this sheet.
MAX_CANDIDATES = 3
_MAX_BYTES = 16 * 1024 * 1024
_FILE = re.compile(r"[\w.-]+\.ttml")
_BRACKETED = re.compile(r"\s*[(\[][^)\]]*[)\]]\s*")


def _key(text: str) -> str:
    return normalised_words([text])


def _titles(track: str) -> set[str]:
    """The track's key, and its key with bracketed parts (`(feat. X)`, `[Remastered]`) taken out."""
    return {key for key in (_key(track), _key(_BRACKETED.sub(" ", track))) if key}


def _artist_matches(job_artist: str, artists: list[str]) -> bool:
    """One of the file's artists is the job's artist, or a whole-word part of it (`A feat. B`)."""
    ours = f" {_key(job_artist)} "
    return any(key and f" {key} " in ours for key in (_key(name) for name in artists))


class AmllClient:
    """Look a song up in the database and return its TTML documents, newest first."""

    def __init__(
        self,
        *,
        cache_dir: str,
        base_url: str = BASE_URL,
        proxy: str | None = None,
        opener: urllib.request.OpenerDirector | None = None,
        now: Callable[[], float] = time.time,
    ) -> None:
        self._dir = os.path.join(cache_dir, "amll")
        self._base = base_url
        self._now = now
        handler = urllib.request.ProxyHandler({"https": proxy, "http": proxy} if proxy else None)
        self._opener = opener if opener is not None else urllib.request.build_opener(handler)
        self._index: list[_Entry] | None = None
        self._index_read_at = 0.0

    def lookup(self, artist: str, track: str) -> list[str]:
        """Every matching document, newest first, at most `MAX_CANDIDATES`; empty on a miss or any failure."""
        wanted = _titles(track)
        names = sorted(
            {
                file
                for artists, titles, file in self._entries()
                if titles & wanted and _artist_matches(artist, artists)
            },
            reverse=True,  # each file name opens with its submission time in milliseconds
        )
        documents = []
        for name in names[:MAX_CANDIDATES]:
            body = self._cached(f"raw-lyrics/{name}", ttl=None)
            if body is not None:
                documents.append(body)
        return documents

    def _entries(self) -> list[_Entry]:
        if self._index is not None and self._now() - self._index_read_at < INDEX_TTL_SEC:
            return self._index
        body = self._cached(INDEX, ttl=INDEX_TTL_SEC)
        entries: list[_Entry] = []
        for row in (body or "").splitlines():
            entry = _entry(row)
            if entry is not None:
                entries.append(entry)
        self._index, self._index_read_at = entries, self._now()
        return entries

    def _cached(self, path: str, *, ttl: float | None) -> str | None:
        """`path` from the disk cache, fetched when absent or older than `ttl`; a failed fetch keeps it."""
        local = os.path.join(self._dir, path.replace("/", "_"))
        try:
            fresh = os.path.isfile(local) and (ttl is None or self._now() - os.path.getmtime(local) < ttl)
            if not fresh:
                body = self._fetch(path)
                if body is not None:
                    os.makedirs(self._dir, exist_ok=True)
                    with open(local + ".part", "w", encoding="utf-8") as handle:
                        handle.write(body)
                    os.replace(local + ".part", local)
                    return body
            if os.path.isfile(local):
                with open(local, encoding="utf-8") as handle:
                    return handle.read()
        except OSError as exc:
            log.dropped(f"amll cache {path}", exc)
        return None

    def _fetch(self, path: str) -> str | None:
        request = urllib.request.Request(self._base + path, headers={"User-Agent": USER_AGENT})  # noqa: S310
        ends = time.monotonic() + TIMEOUT_SEC
        try:
            with self._opener.open(request, timeout=TIMEOUT_SEC) as response:
                raw = read_by(response, ends)
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            log.dropped(f"amll fetch {path}", exc)
            return None
        if len(raw) > _MAX_BYTES:
            return None
        return raw.decode("utf-8", errors="replace")


_Entry = tuple[list[str], frozenset[str], str]


def _entry(row: str) -> _Entry | None:
    """`(artists, title keys, file name)` of one index row, or None for a row this reader cannot use."""
    try:
        data: Any = json.loads(row)
        meta = {str(key): value for key, value in data["metadata"]}
        file = str(data["rawLyricFile"])
        artists = [str(name) for name in meta.get("artists") or []]
        titles = frozenset(key for key in (_key(str(name)) for name in meta.get("musicName") or []) if key)
    except (ValueError, KeyError, TypeError):
        return None
    return (artists, titles, file) if _FILE.fullmatch(file) and titles and artists else None


def build_client(*, enabled: bool, cache_dir: str, proxy: str | None = None) -> AmllClient | None:
    """The client, or None when `ENCORE_AMLL=0` or offline."""
    return AmllClient(cache_dir=cache_dir, proxy=proxy) if enabled else None
