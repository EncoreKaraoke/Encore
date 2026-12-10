"""The provider lookup a stems job starts and its align job takes (#3928): hit, miss, failed prefetch."""

from __future__ import annotations

import threading
from collections.abc import Iterator, Sequence
from pathlib import Path

import pytest

from encore_worker.domain.document import Segment
from encore_worker.steps import lyrics_prefetch
from tests.fakes import Reporter
from tests.test_align_steps import FakeMux, FakeProvider, audio, job, steps

SHEET: list[Segment] = [{"start": 1.0, "text": "take on me"}, {"start": 4.0, "text": "take me on"}]


@pytest.fixture(autouse=True)
def _fresh() -> Iterator[None]:
    lyrics_prefetch.clear()
    yield
    lyrics_prefetch.clear()


class GatedProvider(FakeProvider):
    """Answers only once `gate` is set, so the align job meets the lookup still in flight."""

    def __init__(self, cues: Sequence[Segment] | None = None) -> None:
        super().__init__(cues)
        self.gate = threading.Event()

    def fetch(self, *, artist: str, track: str, duration_sec: float | None) -> Sequence[Segment]:
        assert self.gate.wait(5.0)
        return super().fetch(artist=artist, track=track, duration_sec=duration_sec)


class FailsOnceProvider(FakeProvider):
    def fetch(self, *, artist: str, track: str, duration_sec: float | None) -> Sequence[Segment]:
        if not self.calls:
            self.calls.append((artist, track))
            raise OSError("lrclib.net: timed out")
        return super().fetch(artist=artist, track=track, duration_sec=duration_sec)


async def test_align_takes_the_lookup_the_stems_job_started_and_finds_the_same_sheet(tmp_path: Path) -> None:
    provider = GatedProvider(SHEET)
    impl = steps(tmp_path, providers=(provider,))
    song = job(tmp_path, artist="a-ha", track="Take On Me")
    impl.prefetch_provider_lyrics(song, audio(tmp_path))
    provider.gate.set()  # still in flight when align asks, or already done: align waits on the same lookup
    got = await impl.fetch_provider_lyrics(song, audio(tmp_path))
    assert provider.calls == [("a-ha", "Take On Me")], "one lookup, the stems job's"

    lyrics_prefetch.clear()
    direct = await steps(tmp_path, providers=(FakeProvider(SHEET),)).fetch_provider_lyrics(
        song, audio(tmp_path)
    )
    assert got == direct, "the prefetched sheet is the sheet align finds itself"


async def test_a_lookup_is_taken_once_so_a_later_job_asks_the_provider_again(tmp_path: Path) -> None:
    provider = FakeProvider(SHEET)
    impl = steps(tmp_path, providers=(provider,))
    song = job(tmp_path, artist="a-ha", track="Take On Me")
    impl.prefetch_provider_lyrics(song, audio(tmp_path))
    await impl.fetch_provider_lyrics(song, audio(tmp_path))
    await impl.fetch_provider_lyrics(song, audio(tmp_path))
    assert len(provider.calls) == 2


async def test_a_miss_on_other_keys_or_another_song_is_looked_up_as_before(tmp_path: Path) -> None:
    provider = FakeProvider(SHEET)
    impl = steps(tmp_path, providers=(provider,))
    impl.prefetch_provider_lyrics(job(tmp_path, artist="a-ha", track="Take On Me"), audio(tmp_path))
    other = job(tmp_path, artist="a-ha", track="The Sun Always Shines on TV")
    assert [t.label for t in await impl.fetch_provider_lyrics(other, audio(tmp_path))] != []
    assert provider.calls[-1] == ("a-ha", "The Sun Always Shines on TV")
    assert (
        lyrics_prefetch.take(provider, media_id="m2", artist="a-ha", track="Take On Me", duration_sec=200.0)
        is None
    ), "keyed on the media too"


async def test_a_failed_prefetch_costs_nothing_align_looks_it_up_itself(tmp_path: Path) -> None:
    provider = FailsOnceProvider(SHEET)
    reporter = Reporter()
    impl = steps(tmp_path, reporter=reporter, providers=(provider,))
    song = job(tmp_path, artist="a-ha", track="Take On Me")
    impl.prefetch_provider_lyrics(song, audio(tmp_path))
    got = await impl.fetch_provider_lyrics(song, audio(tmp_path))
    assert len(provider.calls) == 2, "the prefetch failed, then align's own lookup"
    assert len(got) == 1, "and align found the sheet as it would have without the prefetch"
    assert ("texts", "prefetch-failed", None) in reporter.states, "the prefetch's failure is on the trail"


async def test_a_thread_that_wont_start_fails_its_lookup_and_align_looks_it_up_itself(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def no_thread(self: threading.Thread) -> None:
        raise RuntimeError("can't start new thread")

    provider = FakeProvider(SHEET)
    reporter = Reporter()
    impl = steps(tmp_path, reporter=reporter, providers=(provider,))
    song = job(tmp_path, artist="a-ha", track="Take On Me")
    with monkeypatch.context() as patch:
        patch.setattr(threading.Thread, "start", no_thread)
        impl.prefetch_provider_lyrics(song, audio(tmp_path))  # does not raise
    got = await impl.fetch_provider_lyrics(song, audio(tmp_path))
    assert provider.calls == [("a-ha", "Take On Me")], "align's own lookup, the only one"
    assert len(got) == 1
    assert ("texts", "prefetch-failed", None) in reporter.states


async def test_align_stops_waiting_on_a_stuck_lookup_and_asks_the_provider_itself(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    class StuckOnceProvider(FakeProvider):
        """The prefetch's lookup hangs until released; align's own answers at once."""

        def __init__(self, cues: Sequence[Segment] | None = None) -> None:
            super().__init__(cues)
            self.release = threading.Event()

        def fetch(self, *, artist: str, track: str, duration_sec: float | None) -> Sequence[Segment]:
            if not self.calls:
                self.calls.append((artist, track))
                self.release.wait(5.0)
                return []
            return super().fetch(artist=artist, track=track, duration_sec=duration_sec)

    monkeypatch.setattr(lyrics_prefetch, "WAIT_SEC", 0.05)
    provider = StuckOnceProvider(SHEET)
    reporter = Reporter()
    impl = steps(tmp_path, reporter=reporter, providers=(provider,))
    song = job(tmp_path, artist="a-ha", track="Take On Me")
    impl.prefetch_provider_lyrics(song, audio(tmp_path))
    try:
        got = await impl.fetch_provider_lyrics(song, audio(tmp_path))
    finally:
        provider.release.set()
    assert len(provider.calls) == 2, "the stuck prefetch, then align's own lookup"
    assert len(got) == 1
    assert ("texts", "prefetch-failed", None) in reporter.states, "the wait that ran out is on the trail"


async def test_a_slow_lookup_is_waited_for_not_asked_again(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#4719: past `WAIT_SEC` align asked the provider again while the first lookup still ran, queueing a
    second one behind it on the same gate. A lookup that answers within the second wait is the only one."""
    monkeypatch.setattr(lyrics_prefetch, "WAIT_SEC", 0.2)
    provider = GatedProvider(SHEET)
    reporter = Reporter()
    impl = steps(tmp_path, reporter=reporter, providers=(provider,))
    song = job(tmp_path, artist="a-ha", track="Take On Me")
    impl.prefetch_provider_lyrics(song, audio(tmp_path))
    threading.Timer(0.3, provider.gate.set).start()  # past the first wait, inside the second
    got = await impl.fetch_provider_lyrics(song, audio(tmp_path))
    assert provider.calls == [("a-ha", "Take On Me")], "one lookup, the stems job's"
    assert len(got) == 1
    assert ("texts", "prefetch-slow", None) in reporter.states
    assert ("texts", "prefetch-failed", None) not in reporter.states


async def test_each_prefetched_sheet_is_labelled_with_its_own_upstream(tmp_path: Path) -> None:
    """#4718: the label read the shared provider's last answer, so song A's sheet, taken after song B's
    prefetch had finished, was labelled with B's upstream."""
    mux = FakeMux("mux", cues=SHEET)
    impl = steps(tmp_path, providers=(mux,))
    first, second = job(tmp_path, artist="a", track="A"), job(tmp_path, artist="a", track="B")
    impl.prefetch_provider_lyrics(first, audio(tmp_path))
    impl.prefetch_provider_lyrics(second, audio(tmp_path))
    for _at, started in list(lyrics_prefetch._PENDING.values()):  # both done before either align job reads
        started.result(5.0)
    assert [t.label for t in await impl.fetch_provider_lyrics(first, audio(tmp_path))] == ["mux:up-A"]


async def test_no_lookup_starts_without_both_keys(tmp_path: Path) -> None:
    provider = FakeProvider(SHEET)
    steps(tmp_path, providers=(provider,)).prefetch_provider_lyrics(
        job(tmp_path, artist="a-ha"), audio(tmp_path)
    )
    assert provider.calls == [] and lyrics_prefetch._PENDING == {}


def test_a_lookup_nobody_took_expires_and_the_cache_is_bounded() -> None:
    provider = FakeProvider(SHEET)
    lyrics_prefetch.start(
        (provider,), media_id="m1", artist="a", track="b", duration_sec=200.0, clock=lambda: 0.0
    )
    late = lyrics_prefetch.TTL_SEC + 1
    got = lyrics_prefetch.take(
        provider, media_id="m1", artist="a", track="b", duration_sec=200.0, clock=lambda: late
    )
    assert got is None, "an entry past its TTL is not served"
    for n in range(lyrics_prefetch.MAX_ENTRIES + 5):
        lyrics_prefetch.start((provider,), media_id=f"m{n}", artist="a", track="b", duration_sec=200.0)
    assert len(lyrics_prefetch._PENDING) == lyrics_prefetch.MAX_ENTRIES
