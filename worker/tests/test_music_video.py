"""The muted music video a first separation can keep for the TV's backdrop (proposal 31, PR 3).

Off unless the job or the box asks, from a watch URL only, ALONGSIDE separation so ready never waits on it,
and best effort: every failure is recorded and keeps nothing. The brightness is measured once, so the TV can
dim a bright video harder.
"""

from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
import time
from pathlib import Path

import pytest

from encore_worker.adapters import cli
from encore_worker.adapters import ytdlp as ytdlp_module
from encore_worker.adapters.ports import Luma
from encore_worker.artifacts import keys
from encore_worker.artifacts.local import LocalArtifactStore, Roots
from encore_worker.artifacts.ports import ArtifactStoreError
from encore_worker.host.config import Config
from encore_worker.steps import video
from encore_worker.steps.records import JobRef, PublishedStems
from encore_worker.workflows.stems import StemsOutcome
from tests.fakes import Reporter

WATCH = "https://www.youtube.com/watch?v=abc"
CFG = Config(worker_id="w1")
ON = Config(worker_id="w1", save_music_videos=True)


# ── the call and the measure ─────────────────────────────────────────────────────────────────────


def test_the_video_call_asks_for_480p_h264_video_only_and_nothing_else() -> None:
    argv = cli.video_argv(WATCH, "/out")
    assert argv[argv.index("-f") + 1] == "bestvideo[height<=480][vcodec^=avc1]"
    assert argv[argv.index("-o") + 1] == "/out/original.video.%(ext)s"
    assert "--no-playlist" in argv and argv[-1] == WATCH
    assert not {"--write-subs", "--write-auto-subs", "--write-info-json"} & set(argv)


def test_the_video_is_never_taken_for_the_audio_or_a_caption(tmp_path: Path) -> None:
    (tmp_path / "original.webm").write_bytes(b"audio")
    (tmp_path / "original.video.mp4").write_bytes(b"video")
    (tmp_path / "original.info.json").write_text(json.dumps({"subtitles": {"en": []}}))
    assert cli.original_audio(str(tmp_path)) == str(tmp_path / "original.webm")
    assert cli.fetched_captions(str(tmp_path)) == {}


def test_luma_is_the_mean_and_the_brightest_second() -> None:
    printed = "frame:0\nlavfi.signalstats.YAVG=51.0\nframe:1\nlavfi.signalstats.YAVG=204.0\n"
    assert cli.parse_luma(printed) == Luma(mean=0.5, peak=0.8)


def test_an_unmeasured_video_has_no_luma_rather_than_a_dark_one() -> None:
    """0 would read as "black, no dim needed": the one wrong answer for a video nobody measured."""
    assert cli.parse_luma("Invalid data found when processing input") is None


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not on PATH")
@pytest.mark.parametrize(("colour", "expected"), [("black", 16 / 255), ("white", 235 / 255)])
def test_luma_measures_a_real_video(tmp_path: Path, colour: str, expected: float) -> None:
    """Limited-range H.264, as YouTube serves it: black is 16 and white 235 of 255."""
    clip = tmp_path / f"{colour}.mp4"
    make = ["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", f"color={colour}:s=64x36:d=3"]
    subprocess.run([*make, "-c:v", "libx264", "-pix_fmt", "yuv420p", str(clip)], check=True)  # noqa: S603
    printed = subprocess.run(cli.luma_argv(str(clip)), capture_output=True, text=True).stdout  # noqa: S603
    luma = cli.parse_luma(printed)
    assert luma is not None and luma.mean == pytest.approx(expected, abs=0.01)
    assert luma.peak == pytest.approx(expected, abs=0.01)


def _fake_ytdlp(tmp: Path, *, writes: bool, code: int = 0, says: str = "", sleeps: float = 0) -> str:
    script = tmp / "yt-dlp"
    write = 'printf video > "$(dirname "$out")/original.video.mp4"' if writes else ":"
    script.write_text(
        "#!/bin/sh\n"
        'while [ $# -gt 0 ]; do [ "$1" = "-o" ] && out="$2"; shift; done\n'
        f"sleep {sleeps}\n{write}\necho '{says}'\nexit {code}\n"
    )
    script.chmod(0o755)
    return str(script)


def _fake_ffmpeg(tmp: Path) -> str:
    script = tmp / "ffmpeg"
    script.write_text("#!/bin/sh\necho lavfi.signalstats.YAVG=102.0\n")
    script.chmod(0o755)
    return str(script)


def test_the_adapter_returns_the_video_and_its_luma(tmp_path: Path) -> None:
    out = tmp_path / "out"
    out.mkdir()
    got = cli.YtDlpVideo(_fake_ytdlp(tmp_path, writes=True), _fake_ffmpeg(tmp_path)).fetch(WATCH, str(out))
    assert got == (str(out / "original.video.mp4"), Luma(mean=0.4, peak=0.4))


NO_FORMAT = (
    "ERROR: [youtube] abc: Requested format is not available. "
    "Use --list-formats for a list of available formats"
)


@pytest.mark.parametrize(("code", "says"), [(1, NO_FORMAT), (0, "")], ids=["no-format", "wrote-nothing"])
def test_no_video_to_keep_is_none_never_an_error(tmp_path: Path, code: int, says: str) -> None:
    """`Requested format is not available` exits 1: that song simply has no video to keep."""
    out = tmp_path / "out"
    out.mkdir()
    ytdlp = _fake_ytdlp(tmp_path, writes=False, code=code, says=says)
    assert cli.YtDlpVideo(ytdlp, _fake_ffmpeg(tmp_path)).fetch(WATCH, str(out)) is None


def test_the_video_download_prints_its_progress_so_a_slow_one_is_not_a_stall() -> None:
    """`--print` implies `--quiet`, which hid every `[download]` line from the idle watchdog (#4736)."""
    argv = cli.video_argv(WATCH, "/out")
    assert "--progress" in argv and argv.index("--progress") < argv.index("--print")


def _seen(*values: object) -> str:
    """A `VIDEO_FIELDS` line as yt-dlp prints it: unknown fields are null."""
    names = ("width", "height", "duration", "artist", "track", "channel", "title")
    return json.dumps(dict(zip(names, values, strict=True)))


TAKE_ON_ME = cli.VideoSeen(480, 480, 225.0, "a-ha", "Take on Me", "Take on Me")
HITS = (
    "lyr1|226|a-ha - Take On Me (Lyrics)\n"
    "live1|300|a-ha - Take On Me (Live at Wembley)\n"
    "long1|600|a-ha - Take On Me (10 hour version)\n"
    "other|244|Toto - Africa (Official Video)\n"
    "mv|244|a-ha - Take On Me (Official Video) [4K]\n"
)


def test_the_download_prints_what_it_is_so_a_still_is_told_from_a_video() -> None:
    argv = cli.video_argv(WATCH, "/out")
    assert "--no-simulate" in argv and argv[argv.index("--print") + 1] == cli.VIDEO_FIELDS
    printed = _seen(480, 480, 213, "A1", "Take on Me", "a1 Official", "Take on Me")
    still = cli.parse_video_seen(f"[download] 10%\n{printed}\n")
    assert still == cli.VideoSeen(480, 480, 213.0, "A1", "Take on Me", "Take on Me") and still.still
    title = "a-ha - Take On Me (Official Video) | 4K"
    video = cli.parse_video_seen(_seen(640, 480, 244, None, None, "a-ha", title))
    assert video is not None and not video.still
    assert video == cli.VideoSeen(640, 480, 244.0, "a-ha", title, title)
    assert cli.parse_video_seen("[download] 100%\n") is None


def test_a_bar_in_the_artist_shifts_no_field() -> None:
    """The fields were `|`-joined, so an artist with a `|` moved every later field one place."""
    seen = cli.parse_video_seen(_seen(854, 480, 213, "Simon | Garfunkel", "The Boxer", "ch", "The Boxer"))
    assert seen == cli.VideoSeen(854, 480, 213.0, "Simon | Garfunkel", "The Boxer", "The Boxer")
    unknown = cli.parse_video_seen(_seen(None, None, None, None, None, "a-ha - Topic", "Take On Me"))
    assert unknown == cli.VideoSeen(0, 0, None, "a-ha", "Take On Me", "Take On Me")


def test_a_hit_of_unknown_length_is_not_the_video() -> None:
    """yt-dlp prints `NA` for a hit's unknown duration, which used to pass the length window."""
    assert cli.pick_music_video("mv|NA|a-ha - Take On Me (Official Video)\n", TAKE_ON_ME) is None


def test_with_no_length_for_the_song_no_hit_is_the_video() -> None:
    """With the song's own length unknown, every hit passed the window, a ten-hour loop included."""
    song = cli.VideoSeen(480, 480, None, "a-ha", "Take on Me", "Take on Me")
    assert cli.pick_music_video("loop|36000|a-ha - Take On Me (Official Video)\n", song) is None


def test_the_search_asks_for_five_hits_without_opening_them() -> None:
    argv = cli.search_argv("a-ha Take on Me official music video")
    assert "--flat-playlist" in argv and argv[-1] == "ytsearch5:a-ha Take on Me official music video"


@pytest.mark.parametrize(
    "upload",
    ["Piano Version", "Acoustic", "Reaction", "Parody", "Sped Up", "Nightcore", "8D Audio", "Fan-made video"],
)
def test_a_take_that_is_not_the_video_is_skipped(upload: str) -> None:
    """#1632: the skip words cover these takes too, so the next hit, the video, is picked."""
    hits = f"take|230|a-ha - Take On Me ({upload})\nmv|244|a-ha - Take On Me (Official Video)\n"
    assert cli.pick_music_video(hits, TAKE_ON_ME) == "mv"


def test_a_skip_word_in_the_artist_name_does_not_reject_the_artist() -> None:
    """#1632: the band Live's own video names "Live"; a word the artist's name has is not a take."""
    band = cli.VideoSeen(480, 480, 270.0, "Live", "Lightning Crashes", "Lightning Crashes")
    hits = "mv|325|Live - Lightning Crashes (Official Music Video)\n"
    assert cli.pick_music_video(hits, band) == "mv"


def test_an_edited_video_shorter_than_the_record_is_still_the_video() -> None:
    """#1632, seen on real search hits: Toto's official "Africa" video is 24 s shorter than the record, and
    rejecting it picked a fan upload further down. A one-minute teaser of the song is still too short."""
    africa = cli.VideoSeen(480, 480, 296.0, "Toto", "Africa", "Africa")
    hits = (
        "FTQbiNvZqaY|272|Toto - Africa (Official HD Video)\n"
        "Iy-9YFqNS_w|304|TOTO - Africa Official Music Video\n"
    )
    assert cli.pick_music_video(hits, africa) == "FTQbiNvZqaY"
    assert cli.pick_music_video("teaser|60|Toto - Africa (Official Video)\n", africa) is None


def test_a_portrait_video_is_no_backdrop_either() -> None:
    """#1632: not widescreen is the rule, so a portrait upload is dropped like a square still."""
    assert cli.VideoSeen(270, 480, 200.0, "a", "b", "b").still
    assert cli.VideoSeen(480, 480, 200.0, "a", "b", "b").still
    assert not cli.VideoSeen(854, 480, 200.0, "a", "b", "b").still
    assert not cli.VideoSeen(0, 0, None, "", "", "").still  # an unknown size is never called a still


def test_the_query_names_the_artist_once() -> None:
    """#1632: a song read off a title ("a-ha - Take On Me") has the artist; the query doesn't repeat it."""
    assert cli.search_query(TAKE_ON_ME) == "a-ha Take on Me official music video"
    titled = cli.VideoSeen(640, 480, 244.0, "a-ha", "a-ha - Take On Me", "a-ha - Take On Me")
    assert cli.search_query(titled) == "a-ha - Take On Me official music video"


def test_the_music_video_is_the_hit_naming_the_song_at_its_length() -> None:
    """Not its lyric video, a live take, a ten-hour loop or another song: the first hit that is the video."""
    assert cli.pick_music_video(HITS, TAKE_ON_ME) == "mv"
    assert cli.pick_music_video(HITS.replace("mv|", "NA|"), TAKE_ON_ME) is None
    assert cli.pick_music_video(HITS, cli.VideoSeen(480, 480, 225.0, "", "Take on Me", "")) is None
    # A song whose own title has the word keeps hits that do too.
    live = cli.VideoSeen(480, 480, 300.0, "a-ha", "Take On Me Live at Wembley", "")
    assert cli.pick_music_video(HITS, live) == "live1"


def _fake_ytdlp_pair(tmp: Path, *, video_dims: str) -> str:
    """The song's own upload is a still; the search prints `$HITS`; the hit `mv` downloads at `video_dims`."""
    still = _seen(480, 480, 225, "a-ha", "Take on Me", "a-ha", "Take on Me")
    width, height = (int(n) for n in video_dims.split("|"))
    video = _seen(width, height, 244, None, None, "a-ha", "a-ha - Take On Me")
    script = tmp / "yt-dlp"
    script.write_text(
        "#!/bin/sh\n"
        'for a in "$@"; do case "$a" in ytsearch*) printf "%s\\n" "$HITS"; exit 0;; esac; done\n'
        'while [ $# -gt 0 ]; do [ "$1" = "-o" ] && out="$2"; last="$1"; shift; done\n'
        'printf video > "$(dirname "$out")/original.video.mp4"\n'
        f"case \"$last\" in *watch?v=mv) echo '{video}';;\n"
        f'  *) echo \'{still}\'; echo "$last" >> "$(dirname "$out")/asked";; esac\n'
    )
    script.chmod(0o755)
    return str(script)


@pytest.mark.parametrize(
    ("video_dims", "finds", "kept"),
    [
        ("640|480", HITS, True),
        ("480|480", HITS, False),
        ("640|480", "lyr1|226|a-ha - Take On Me (Lyrics)", False),
    ],
    ids=["finds-the-video", "found-only-another-still", "finds-nothing"],
)
def test_an_album_cover_still_is_swapped_for_the_music_video_or_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, video_dims: str, finds: str, kept: bool
) -> None:
    monkeypatch.setenv("HITS", finds)
    out = tmp_path / "out"
    out.mkdir()
    ytdlp = _fake_ytdlp_pair(tmp_path, video_dims=video_dims)
    got = cli.YtDlpVideo(ytdlp, _fake_ffmpeg(tmp_path)).fetch(WATCH, str(out))
    assert (got is not None) == kept
    assert (out / "original.video.mp4").exists() == kept  # a still is never left behind as the video
    assert (out / "asked").read_text().split() == [WATCH]  # the song's own upload, asked once


def test_a_cancelled_download_keeps_nothing(tmp_path: Path) -> None:
    out = tmp_path / "out"
    out.mkdir()
    token = cli.CancelToken()
    token.cancel()
    adapter = cli.YtDlpVideo(_fake_ytdlp(tmp_path, writes=True), _fake_ffmpeg(tmp_path), cancel=token)
    assert adapter.fetch(WATCH, str(out)) is None


# ── keeping it ───────────────────────────────────────────────────────────────────────────────────


MEASURED = Luma(mean=0.3, peak=0.7)


class FakeVideo:
    def __init__(
        self, luma: Luma | None = MEASURED, *, has_one: bool = True, raises: Exception | None = None
    ):
        self.luma = luma
        self.has_one = has_one
        self.raises = raises
        self.asked: list[str] = []

    def fetch(self, source_uri: str, out_dir: str) -> tuple[str, Luma | None] | None:
        self.asked.append(source_uri)
        if self.raises is not None:
            raise self.raises
        if not self.has_one:
            return None
        path = Path(out_dir) / "original.video.mp4"
        path.write_bytes(b"video")
        return str(path), self.luma


class BrokenStore:
    """An S3 upload that fails, as `ArtifactStoreError` (a RuntimeError, not an OSError)."""

    async def put(self, ref: str, local_path: str) -> str:
        raise ArtifactStoreError(f"s3 upload of {ref} failed: 503")

    async def exists(self, ref: str) -> bool:
        return False


class UnanswerableStore(BrokenStore):
    """A store that cannot even say whether a video is kept."""

    async def exists(self, ref: str) -> bool:
        raise ArtifactStoreError(f"could not check {ref}: 503")


class MuteReporter(Reporter):
    """A reporter whose every note fails."""

    async def state(
        self, job_id: str, state: str, attempt: int, verdict: str, why: str, knob: str | None
    ) -> None:
        raise ConnectionError("socket gone")


def _job(media: Path, **params: object) -> JobRef:
    return JobRef(job_id="j1", media_id="m1", media_dir=str(media), source_uri=WATCH, params=params)


async def _keep(
    media: Path,
    fetcher: object,
    *,
    cfg: Config = CFG,
    reporter: Reporter | None = None,
    store: object | None = None,
    **params: object,
) -> str:
    return await video.keep_video(
        _job(media, **params),
        config=cfg,
        fetcher=fetcher,  # type: ignore[arg-type]
        reporter=reporter or Reporter(),
        store=store or LocalArtifactStore(Roots.under(str(media))),  # type: ignore[arg-type]
    )


async def test_a_job_asking_for_a_video_keeps_it_and_its_luma(tmp_path: Path) -> None:
    media = tmp_path / "media"
    ref = await _keep(media, FakeVideo(), video=True)
    assert ref == keys.video_key("m1") == "derived/video/m1.mp4"
    assert (media / ref).read_bytes() == b"video"
    assert json.loads((media / keys.video_luma_key("m1")).read_text()) == {"lumaMean": 0.3, "lumaPeak": 0.7}


async def test_a_box_set_by_hand_keeps_one_without_being_asked(tmp_path: Path) -> None:
    assert await _keep(tmp_path / "media", FakeVideo(), cfg=ON) == "derived/video/m1.mp4"


async def test_a_kept_original_takes_its_video_from_the_watch_url(tmp_path: Path) -> None:
    """A `stems` job's source is the kept file (`fetcher=local`); the video comes from `remoteUri`."""
    media, fetcher = tmp_path / "media", FakeVideo()
    job = JobRef("j1", "m1", str(media), "audio/m1.webm", {"fetcher": "local", "remoteUri": WATCH})
    store = LocalArtifactStore(Roots.under(str(media)))
    assert await video.keep_video(job, config=ON, fetcher=fetcher, reporter=Reporter(), store=store)
    assert fetcher.asked == [WATCH]


@pytest.mark.parametrize(
    "params",
    [{}, {"video": "true"}, {"video": True, "fetcher": "local"}],
    ids=["not-asked", "not-a-boolean", "library-file"],
)
async def test_no_video_is_fetched_unless_asked_for_from_a_watch_url(
    tmp_path: Path, params: dict[str, object]
) -> None:
    media, adapter = tmp_path / "media", FakeVideo()
    store = LocalArtifactStore(Roots.under(str(media)))
    got = await video.keep_video(
        _job(media, **params), config=CFG, fetcher=adapter, reporter=Reporter(), store=store
    )
    assert got == "" and adapter.asked == [] and not (media / "derived").exists()


async def test_a_requeued_job_reuses_the_video_its_earlier_attempt_kept(tmp_path: Path) -> None:
    media, fetcher = tmp_path / "media", FakeVideo()
    (media / "derived" / "video").mkdir(parents=True)
    (media / "derived" / "video" / "m1.mp4").write_bytes(b"kept")
    assert await _keep(media, fetcher, cfg=ON) == "derived/video/m1.mp4"
    assert fetcher.asked == []


async def test_a_song_with_no_video_keeps_nothing(tmp_path: Path) -> None:
    media, reporter = tmp_path / "media", Reporter()
    assert await _keep(media, FakeVideo(has_one=False), cfg=ON, reporter=reporter) == ""
    assert not (media / "derived").exists()
    assert reporter.notes == [("video", "none", video.NO_VIDEO)]


async def test_a_video_stopped_by_separation_reads_as_stopped_not_missing(tmp_path: Path) -> None:
    """#1622: the stopped download returns None like a missing one; the trail must say which it was."""
    media, reporter, token = tmp_path / "media", Reporter(), cli.CancelToken()
    token.cancel()
    store = LocalArtifactStore(Roots.under(str(media)))
    got = await video.keep_video(
        _job(media), config=ON, fetcher=FakeVideo(has_one=False), reporter=reporter, store=store, cancel=token
    )
    assert got == "" and not (media / "derived").exists()
    assert reporter.notes == [("video", "stopped", "separation finished first")]


async def test_an_unmeasured_video_is_kept_without_a_luma_file(tmp_path: Path) -> None:
    """The TV then holds it under the fixed dim, the safe side for a video nobody measured."""
    media = tmp_path / "media"
    ref = await _keep(media, FakeVideo(luma=None), cfg=ON)
    assert (media / ref).is_file() and not (media / keys.video_luma_key("m1")).exists()


async def test_a_lost_lease_keeps_no_video(tmp_path: Path) -> None:
    """And says so: every other empty answer is on the trail, and this one was not."""
    media, reporter = tmp_path / "media", Reporter(owns=False)
    assert await _keep(media, FakeVideo(), cfg=ON, reporter=reporter) == ""
    assert not (media / "derived").exists()
    assert reporter.notes == [("video", "dropped", "job j1 was taken from us")]


class DropNoteLost(Reporter):
    """Loses the "dropped" note on the socket, and records every other."""

    async def state(
        self, job_id: str, state: str, attempt: int, verdict: str, why: str, knob: str | None
    ) -> None:
        if verdict == "dropped":
            raise ConnectionError("socket gone")
        await super().state(job_id, state, attempt, verdict, why, knob)


async def test_a_lost_lease_whose_note_is_lost_is_not_recorded_as_failed(tmp_path: Path) -> None:
    """The download worked and the job was taken back: nothing failed. A note lost on the socket used to fall
    through to the failure handler, which put "failed" on the trail instead."""
    media, reporter = tmp_path / "media", DropNoteLost(owns=False)
    assert await _keep(media, FakeVideo(), cfg=ON, reporter=reporter) == ""
    assert not (media / "derived").exists()
    assert [note for note in reporter.notes if note[0] == "video"] == []


class NoLumaStore(LocalArtifactStore):
    """Takes the video, and fails the brightness beside it."""

    async def put(self, ref: str, local_path: str) -> None:
        if ref == keys.video_luma_key("m1"):
            raise ArtifactStoreError(f"s3 upload of {ref} failed: 503")
        await super().put(ref, local_path)


async def test_a_brightness_that_fails_to_land_keeps_no_video(tmp_path: Path) -> None:
    """The video went in first: left in the store with no ref sent, a requeue then took it from there with no
    brightness, so the TV held it under the fixed dim rather than its own."""
    media, reporter = tmp_path / "media", Reporter()
    store = NoLumaStore(Roots.under(str(media)))
    assert await _keep(media, FakeVideo(), cfg=ON, reporter=reporter, store=store) == ""
    assert not (media / keys.video_key("m1")).exists()
    assert reporter.notes[-1][:2] == ("video", "failed")


@pytest.mark.parametrize(
    "error",
    [cli.OutOfMemory("Cannot allocate memory"), cli.ToolFailed(["yt-dlp"], 1, "boom"), ValueError("bad")],
    ids=["out-of-memory", "tool-failed", "anything-else"],
)
async def test_a_fetcher_that_raises_is_recorded_and_keeps_nothing(tmp_path: Path, error: Exception) -> None:
    media, reporter = tmp_path / "media", Reporter()
    assert await _keep(media, FakeVideo(raises=error), cfg=ON, reporter=reporter) == ""
    assert reporter.notes[-1][:2] == ("video", "failed") and type(error).__name__ in reporter.notes[-1][2]


async def test_a_store_that_raises_is_recorded_and_keeps_nothing(tmp_path: Path) -> None:
    """`ArtifactStoreError` is a RuntimeError, so an `except OSError` let an S3 failure fail the job."""
    reporter = Reporter()
    assert await _keep(tmp_path / "media", FakeVideo(), cfg=ON, reporter=reporter, store=BrokenStore()) == ""
    assert reporter.notes[-1][:2] == ("video", "failed") and "503" in reporter.notes[-1][2]


async def test_a_store_that_cannot_say_what_it_has_fetches_nothing_and_does_not_raise(tmp_path: Path) -> None:
    """Raised, the error replaced the finished separation's result in `_settled`'s `finally`."""
    reporter, fetcher = Reporter(), FakeVideo()
    got = await _keep(tmp_path / "media", fetcher, cfg=ON, reporter=reporter, store=UnanswerableStore())
    assert got == "" and fetcher.asked == []
    assert reporter.notes[-1][:2] == ("video", "failed") and "503" in reporter.notes[-1][2]


async def test_a_kept_video_whose_note_fails_is_still_reported_kept(tmp_path: Path) -> None:
    media = tmp_path / "media"
    ref = await _keep(media, FakeVideo(), cfg=ON, reporter=MuteReporter())
    assert ref == "derived/video/m1.mp4" and (media / ref).is_file()


async def test_a_download_that_fails_is_recorded_failed_not_as_no_video(tmp_path: Path) -> None:
    """A 403 is not "this song has no video" (#4736): the trail says it failed, and why."""
    ytdlp = _fake_ytdlp(
        tmp_path, writes=False, code=1, says="ERROR: unable to download video data: HTTP Error 403"
    )
    reporter = Reporter()
    got = await _keep(
        tmp_path / "media", cli.YtDlpVideo(ytdlp, _fake_ffmpeg(tmp_path)), cfg=ON, reporter=reporter
    )
    assert got == "" and reporter.notes[-1][:2] == ("video", "failed")
    assert "403" in reporter.notes[-1][2]


async def test_a_stalled_download_is_recorded_failed_not_as_no_video(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A slow link killed as stalled read as "no H.264 music video" (#4736)."""
    monkeypatch.setattr(ytdlp_module, "YTDLP_IDLE_SEC", 1.0)
    ytdlp = _fake_ytdlp(tmp_path, writes=True, sleeps=5)
    reporter = Reporter()
    got = await _keep(
        tmp_path / "media", cli.YtDlpVideo(ytdlp, _fake_ffmpeg(tmp_path)), cfg=ON, reporter=reporter
    )
    assert got == "" and reporter.notes[-1][:2] == ("video", "failed")
    assert "Stalled" in reporter.notes[-1][2]


async def test_a_real_out_of_memory_from_yt_dlp_is_caught(tmp_path: Path) -> None:
    """`cli.run` raises `OutOfMemory`, not `ToolFailed`, when the output carries an OOM marker."""
    ytdlp = _fake_ytdlp(tmp_path, writes=False, code=1, says="ERROR: Cannot allocate memory")
    reporter = Reporter()
    got = await _keep(
        tmp_path / "media", cli.YtDlpVideo(ytdlp, _fake_ffmpeg(tmp_path)), cfg=ON, reporter=reporter
    )
    assert got == "" and reporter.notes[-1][:2] == ("video", "failed")
    assert "OutOfMemory" in reporter.notes[-1][2]


# ── alongside separation ─────────────────────────────────────────────────────────────────────────


async def test_separation_never_waits_on_a_slow_video(tmp_path: Path) -> None:
    """Still downloading when separation ends, the video is stopped and not kept: ready is not delayed."""
    from encore_worker.__main__ import _settled  # noqa: PLC0415

    token = cli.CancelToken()
    slow = cli.YtDlpVideo(_fake_ytdlp(tmp_path, writes=True, sleeps=30), _fake_ffmpeg(tmp_path), cancel=token)
    task = asyncio.create_task(_keep(tmp_path / "media", slow, cfg=ON))
    await asyncio.sleep(0.3)  # separation "ends" while yt-dlp still sleeps
    started = time.monotonic()
    assert await _settled((task, token)) == ""
    assert time.monotonic() - started < 5, "the stop must not wait for the download"
    assert not (tmp_path / "media" / "derived").exists()


async def test_a_video_that_finished_first_is_kept(tmp_path: Path) -> None:
    from encore_worker.__main__ import _settled  # noqa: PLC0415

    token = cli.CancelToken()
    task = asyncio.create_task(_keep(tmp_path / "media", FakeVideo(), cfg=ON))
    await asyncio.sleep(0.2)
    assert await _settled((task, token)) == "derived/video/m1.mp4"
    assert await _settled(None) == ""


def test_the_stems_completion_declares_the_kept_video(tmp_path: Path) -> None:
    from encore_worker.protocol import frames as f  # noqa: PLC0415
    from encore_worker.steps.completion import _stems_completion  # noqa: PLC0415

    (tmp_path / "derived" / "video").mkdir(parents=True)
    (tmp_path / "derived" / "video" / "m1.mp4").write_bytes(b"v" * 7)
    stems = PublishedStems(instrumental="derived/stems/m1-instrumental.flac")
    done = StemsOutcome(published=stems, why="ok", profile={})
    frame = _stems_completion(_job(tmp_path), CFG, done, None, video="derived/video/m1.mp4")
    assert isinstance(frame, f.Complete) and frame.artifacts is not None
    assert frame.artifacts["video"] == {"uri": "derived/video/m1.mp4", "bytes": 7}
    plain = _stems_completion(_job(tmp_path), CFG, done, None)
    assert isinstance(plain, f.Complete) and "video" not in (plain.artifacts or {})


def test_saving_videos_is_off_unless_set_by_hand() -> None:
    assert Config.from_env({}).save_music_videos is False
    assert Config.from_env({"ENCORE_SAVE_MUSIC_VIDEOS": "1"}).save_music_videos is True
