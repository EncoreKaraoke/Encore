"""The TTML reader (`domain/lyrics/ttml.py`) and the amll-ttml-db client (`adapters/amll.py`), #5819 phase 2.

Every lyric here is made up: no real song's text is committed.
"""

from __future__ import annotations

import io
import json
import os
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

import pytest

from encore_worker.adapters import amll
from encore_worker.adapters.ratelimit import RateLimiter
from encore_worker.domain.lyrics import ttml
from encore_worker.host.config import Config

_DOC = """<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"><body><div>
<p begin="00:01.000" end="00:04.000" ttm:agent="v1"><span begin="00:01.000" end="00:01.400">pa</span><span
 begin="00:01.400" end="00:01.800">per</span> <span begin="00:02.000" end="00:02.500">moon</span>
<span ttm:role="x-bg"><span begin="00:02.400" end="00:02.900">(moon</span> <span begin="00:03.000"
 end="00:03.500">glow)</span></span><span ttm:role="x-translation">ignored</span></p>
<p begin="00:05.000" end="00:06.000"><span ttm:role="x-bg"><span begin="00:05.000"
 end="00:05.500">(hey)</span></span></p>
<p begin="1:00:07.000" end="1:00:08.000" ttm:agent="v2"><span begin="1:00:07" end="8.5s">tin</span></p>
</div></body></tt>"""


def test_parse_reads_words_singers_and_backing() -> None:
    lines = ttml.parse(_DOC)
    assert lines is not None and len(lines) == 2, "a backing-only <p> belongs to the line before it"
    first, second = lines
    assert (first.text, first.agent, first.start, first.end) == ("paper moon", "v1", 1.0, 2.5)
    assert first.backing == (ttml.Span("(moon glow)", 2.4, 3.5), ttml.Span("(hey)", 5.0, 5.5))
    # `h:mm:ss` and `12.5s` both read; an end before its begin is clamped to the begin.
    assert (second.text, second.agent, second.start, second.end) == ("tin", "v2", 3607.0, 3607.0)


def test_declarations_and_bad_xml_are_refused() -> None:
    for xml in ('<!DOCTYPE tt [<!ENTITY x "y">]><tt/>', "<!entity x 'y'>", "<tt><p>", ""):
        assert ttml.parse(xml) is None, xml
    assert ttml.seconds("1:02.5") == 62.5 and ttml.seconds("x") is None and ttml.seconds(None) is None


# ── the client ───────────────────────────────────────────────────────────────────────────────────────────


def _row(file: str, artist: str, title: str) -> str:
    return json.dumps({"metadata": [["artists", [artist]], ["musicName", [title]]], "rawLyricFile": file})


_INDEX = "\n".join(
    [
        _row("100-a.ttml", "The Lamps", "Paper Moon"),
        _row("300-c.ttml", "The Lamps", "Paper Moon"),
        _row("200-b.ttml", "The Lamps", "Paper Moon (Live)"),
        _row("400-d.ttml", "Someone Else", "Paper Moon"),
        _row("../evil.ttml", "The Lamps", "Paper Moon"),  # a path out of the folder is never fetched
        "not json",
    ]
)


class _Opener(urllib.request.OpenerDirector):
    def __init__(self, bodies: dict[str, str]) -> None:
        super().__init__()
        self.bodies = bodies
        self.asked: list[str] = []

    def open(self, fullurl: Any, data: Any = None, timeout: Any = None) -> Any:
        path = fullurl.full_url.removeprefix(amll.BASE_URL)
        self.asked.append(path)
        if path not in self.bodies:
            raise urllib.error.URLError("unreachable")
        return io.BytesIO(self.bodies[path].encode())


def _client(
    tmp_path: Path, bodies: dict[str, str], clock: list[float], gate: RateLimiter | None = None
) -> tuple[amll.AmllClient, _Opener]:
    opener = _Opener(bodies)
    gate = gate or RateLimiter(0.0)
    return amll.AmllClient(cache_dir=str(tmp_path), opener=opener, gate=gate, now=lambda: clock[0]), opener


def test_lookup_returns_the_matching_documents_newest_first(tmp_path: Path) -> None:
    files = {f"raw-lyrics/{n}": f"<tt>{n}</tt>" for n in ("100-a.ttml", "200-b.ttml", "300-c.ttml")}
    client, opener = _client(tmp_path, {amll.INDEX: _INDEX, **files}, [0.0])
    # A bracketed part on either side is optional: the live cut is a candidate, and the line match decides.
    assert client.lookup("The Lamps feat. Guest", "Paper Moon") == [
        "<tt>300-c.ttml</tt>",
        "<tt>200-b.ttml</tt>",
        "<tt>100-a.ttml</tt>",
    ], "the other artist's file is not this song"
    assert client.lookup("the lamps", "Paper Moon [Remastered]")[0] == "<tt>300-c.ttml</tt>"
    assert client.lookup("The Lamps", "Unknown") == []
    assert opener.asked.count(amll.INDEX) == 1


def test_the_index_is_refreshed_after_a_day_and_kept_when_the_refresh_fails(tmp_path: Path) -> None:
    clock = [0.0]
    client, opener = _client(tmp_path, {amll.INDEX: _INDEX, "raw-lyrics/300-c.ttml": "x"}, clock)
    client.lookup("The Lamps", "Paper Moon")
    del opener.bodies[amll.INDEX]
    clock[0] = amll.INDEX_TTL_SEC + 1
    os.utime(tmp_path / "amll" / amll.INDEX.replace("/", "_"), (0, 0))
    assert "x" in client.lookup("The Lamps", "Paper Moon"), "the stale copy on disk still answers"
    assert opener.asked.count(amll.INDEX) == 2


def test_an_unreachable_database_finds_nothing(tmp_path: Path) -> None:
    client, _ = _client(tmp_path, {}, [0.0])
    assert client.lookup("The Lamps", "Paper Moon") == []


def test_every_request_goes_through_the_paced_gate(tmp_path: Path) -> None:
    slept: list[float] = []
    gate = RateLimiter(1.0, now=lambda: 0.0, sleep=slept.append)
    client, _ = _client(tmp_path, {amll.INDEX: _INDEX, "raw-lyrics/300-c.ttml": "x"}, [0.0], gate)
    client.lookup("The Lamps", "Paper Moon")
    assert gate.calls == 4, "the index and three files, one at a time"
    assert slept == [1.0, 1.0, 1.0], "each waited out the interval since the one before"


class _Endless:
    """An answer that never ends: what a hostile or broken server streams."""

    reads = 0

    def read1(self, size: int) -> bytes:
        self.reads += 1
        return b"x" * size

    def __enter__(self) -> _Endless:
        return self

    def __exit__(self, *_: object) -> None:
        return None


def test_an_oversized_answer_is_cut_off_while_it_streams(tmp_path: Path, monkeypatch: Any) -> None:
    monkeypatch.setattr(amll, "_MAX_BYTES", 200_000)
    endless = _Endless()
    opener = _Opener({})
    monkeypatch.setattr(opener, "open", lambda request, timeout=None: endless)
    client = amll.AmllClient(cache_dir=str(tmp_path), opener=opener, gate=RateLimiter(0.0))
    assert client.lookup("The Lamps", "Paper Moon") == []
    assert endless.reads == 4, "stopped at the first read past the cap, not at the end of the body"


def test_a_redirect_is_followed_only_to_the_same_host_over_https() -> None:
    same = amll._SameHost("raw.githubusercontent.com")
    request = urllib.request.Request("https://raw.githubusercontent.com/a")
    there = "https://raw.githubusercontent.com/b"
    moved = same.redirect_request(request, io.BytesIO(), 302, "Found", {}, there)
    assert moved is not None and moved.full_url == there
    for elsewhere in ("https://example.com/b", "http://raw.githubusercontent.com/b"):
        with pytest.raises(urllib.error.HTTPError):
            same.redirect_request(request, io.BytesIO(), 302, "Found", {}, elsewhere)


def test_encore_amll_0_and_offline_turn_the_lookup_off(tmp_path: Path) -> None:
    assert Config.from_env({"ENCORE_AMLL": "0"}).amll is False
    assert Config.from_env({}).amll is True
    assert amll.build_client(enabled=False, cache_dir=str(tmp_path)) is None
