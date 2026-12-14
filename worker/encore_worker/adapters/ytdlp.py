"""yt-dlp: the song's audio, its caption tracks and its music video, and the search that finds the video.

ARGV IS BUILT PURELY, then run, so the exact command line is assertable in a unit test — the only way to check
a flag that only matters on a real download (docs/arch/05-worker.md §2, §6).
"""

from __future__ import annotations

import glob
import json
import os
import re
from collections.abc import Sequence
from dataclasses import dataclass

from encore_worker.adapters.ffprobe import luma_argv, parse_luma
from encore_worker.adapters.ports import Luma, ProgressSink
from encore_worker.adapters.proc import CancelToken, ToolFailed, run
from encore_worker.adapters.vtt import parse_vtt
from encore_worker.domain.document import Segment

# ── argv builders (pure) ─────────────────────────────────────────────────────────────────────────


#: yt-dlp's own per-socket read timeout: a dead connection errors out rather than waiting forever.
YTDLP_SOCKET_TIMEOUT_SEC = 30

#: yt-dlp prints a progress line many times a second, so this long without one is a hang (`Stalled`).
YTDLP_IDLE_SEC = 60.0


def audio_argv(source_uri: str, out_dir: str, ytdlp_bin: str = "yt-dlp") -> list[str]:
    """Download the best audio-only stream as a single file.

    `--no-playlist` is load-bearing: a YouTube url carrying a list parameter otherwise downloads the
    whole list, which is how one song became two hundred. `-f bestaudio` avoids muxing a video stream we
    would immediately discard.
    """
    return [
        ytdlp_bin,
        "--no-playlist",
        "--socket-timeout",
        str(YTDLP_SOCKET_TIMEOUT_SEC),
        # Newline-delimited progress, so `run` can parse a percentage out of it line by line — and so a
        # silence of `YTDLP_IDLE_SEC` means a hang rather than a long line.
        "--newline",
        "-f",
        "bestaudio/best",
        "-o",
        os.path.join(out_dir, "original.%(ext)s"),
        # Every builder ends `--`, then the source: a source that starts with `-` is a URL, never an option.
        "--",
        source_uri,
    ]


def caption_argv(
    source_uri: str, out_template: str, ytdlp_bin: str = "yt-dlp", *, automatic: bool
) -> list[str]:
    """Fetch ONE kind of caption track and nothing else.

    `--skip-download` matters: without it this re-downloads the audio for every caption tier, tripling
    the bandwidth of an align job. The authored and automatic tracks are requested separately because
    they mean different things — one is a claim about the words, the other is evidence of what is
    audible — and a single call that returns "whichever exists" cannot tell them apart.
    """
    return [
        ytdlp_bin,
        "--no-playlist",
        "--socket-timeout",
        str(YTDLP_SOCKET_TIMEOUT_SEC),
        "--skip-download",
        "--write-auto-subs" if automatic else "--write-subs",
        "--sub-langs",
        # YouTube's machine-translated `en-ar`, `en-fr`, … tracks are automatic-only, and yt-dlp matches
        # case-insensitively, so `en.*` there was a dozen extra requests and a 429 on any one failed the call.
        # Authored tracks are never translations, so `en.*` keeps their `en-CA`, `en-AU`, … variants.
        "en,en-orig" if automatic else "en.*",
        "--sub-format",
        "vtt/srt/best",
        "-o",
        out_template,
        "--",
        source_uri,
    ]


#: One list for both kinds, so `en.*` to keep named authored tracks (`en-nP7-2PuUl7o`); it also fetches
#: translations, never picked. `en` and `en-orig` come first, so a 429 on a translation cannot take them.
FETCH_SUB_LANGS = "en,en-orig,en.*"


def fetch_argv(source_uri: str, out_dir: str, ytdlp_bin: str = "yt-dlp") -> list[str]:
    """The fetch job's ONE call: the audio, both caption kinds, and the info JSON that says which is which.

    `--ignore-errors` keeps the audio when one caption track gets a 429 (docs/SERVER.md, "downloaded once").
    """
    return [
        ytdlp_bin,
        "--no-playlist",
        "--socket-timeout",
        str(YTDLP_SOCKET_TIMEOUT_SEC),
        "--newline",
        "-f",
        "bestaudio/best",
        "--write-subs",
        "--write-auto-subs",
        "--sub-langs",
        FETCH_SUB_LANGS,
        "--sub-format",
        "vtt/srt/best",
        "--ignore-errors",
        "--write-info-json",
        "-o",
        os.path.join(out_dir, "original.%(ext)s"),
        "--",
        source_uri,
    ]


#: The music video behind the lyrics (proposal 31): video only, H.264 because every TV decodes it in hardware,
#: 480p because it plays under a 40% dim. No match is no file, never a fallback to another codec.
VIDEO_FORMAT = "bestvideo[height<=480][vcodec^=avc1]"

#: Printed by the download as one JSON line: what `VideoSeen` reads. JSON, as any of the names may hold a `|`.
VIDEO_FIELDS = "%(.{width,height,duration,artist,track,channel,title})j"


def video_argv(source_uri: str, out_dir: str, ytdlp_bin: str = "yt-dlp") -> list[str]:
    """Download the muted music video as `original.video.<ext>`, beside the audio but never taken for it.

    A call of its own: in the audio's call, a song with no audio-only format would have its `best` fallback
    named as the video. No captions and no info JSON, so the caption files `fetch_argv` wrote stay its own.
    """
    return [
        ytdlp_bin,
        "--no-playlist",
        "--socket-timeout",
        str(YTDLP_SOCKET_TIMEOUT_SEC),
        "--newline",
        # `--print` implies `--quiet`, which hides the `[download]` lines: without this the idle watchdog
        # hears nothing and kills any download over `YTDLP_IDLE_SEC` as stalled (#4736).
        "--progress",
        "--no-simulate",
        "--print",
        VIDEO_FIELDS,
        "-f",
        VIDEO_FORMAT,
        "-o",
        os.path.join(out_dir, "original.video.%(ext)s"),
        "--",
        source_uri,
    ]


@dataclass(frozen=True, slots=True)
class VideoSeen:
    """What the download printed: the format's size, and the song as YouTube names it ("" when unknown)."""

    width: int
    height: int
    duration: float | None
    artist: str
    track: str
    title: str

    @property
    def still(self) -> bool:
        """Not widescreen, so no backdrop: a YouTube Music "song" upload's video is its album cover, a square
        still (#1629), and a portrait upload fills a third of a TV (#1632). Unknown size is not called one."""
        return self.width > 0 and self.width <= self.height


def _known(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def _count(value: object) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else 0


def parse_video_seen(output: str) -> VideoSeen | None:
    """The `VIDEO_FIELDS` line among a download's progress lines, or None when it printed none."""
    for line in output.splitlines():
        if not line.startswith("{"):
            continue
        try:
            seen = json.loads(line)
        except ValueError:
            continue
        if not isinstance(seen, dict) or "width" not in seen:
            continue
        duration = seen.get("duration")
        seconds = float(duration) if isinstance(duration, (int, float)) and duration > 0 else None
        name = _known(seen.get("artist")) or _known(seen.get("channel")).removesuffix(" - Topic")
        title = _known(seen.get("title"))
        song = _known(seen.get("track")) or title
        return VideoSeen(_count(seen.get("width")), _count(seen.get("height")), seconds, name, song, title)
    return None


def search_argv(query: str, ytdlp_bin: str = "yt-dlp", count: int = 5) -> list[str]:
    """YouTube's first `count` hits for `query`, one `id|duration|title` line each, without opening any."""
    return [
        ytdlp_bin,
        "--flat-playlist",
        "--socket-timeout",
        str(YTDLP_SOCKET_TIMEOUT_SEC),
        "--print",
        "%(id)s|%(duration)s|%(title)s",
        "--",
        f"ytsearch{count}:{query}",
    ]


#: Uploads that are the song but not its music video, as `_words` spells them ("fan-made" is "fan made").
#: Skipped unless the song's own title or the artist's name has the word (the band Live).
_NOT_THE_VIDEO = (
    *("lyric", "lyrics", "live", "cover", "karaoke", "remix", "instrumental", "audio", "slowed", "acoustic"),
    *("piano", "reaction", "parody", "sped up", "nightcore", "8d", "fan made"),
)


def _words(text: str) -> str:
    """Casefolded words, punctuation gone, to match a title: "A-ha - Take On Me!" -> "a ha take on me"."""
    return " ".join("".join(ch if ch.isalnum() else " " for ch in text.casefold()).split())


def search_query(song: VideoSeen) -> str:
    """`<artist> <song> official music video`, the artist once: a song read off a title may name it."""
    named = f" {_words(song.track)} "
    lead = "" if f" {_words(song.artist)} " in named else f"{song.artist} "
    return f"{lead}{song.track} official music video"


def pick_music_video(hits: str, song: VideoSeen) -> str | None:
    """The id of the first search hit that is this song's music video, or None.

    Its title names the artist and the song, it is none of `_NOT_THE_VIDEO`, and it runs from 60 s shorter to
    90 s longer than the song: a music video is often an edit of the record (Toto's "Africa" video is 24 s
    shorter), or opens or closes with a scene the record doesn't have.
    """
    artist, track = _words(song.artist), _words(song.track)
    # No song length, no window: every hit, a ten-minute compilation included, would pass it.
    if not artist or not track or not song.duration:
        return None
    for line in hits.splitlines():
        parts = line.split("|", 2)
        if len(parts) != 3 or not parts[0] or parts[0] == "NA":
            continue
        vid, duration, title = parts
        named = f" {_words(title)} "
        if f" {artist} " not in named or f" {track} " not in named:
            continue
        own = f" {track} {artist} "
        if any(f" {word} " in named and f" {word} " not in own for word in _NOT_THE_VIDEO):
            continue
        try:
            longer = float(duration) - song.duration
        except ValueError:
            continue  # `NA`: a hit of unknown length cannot pass the length window
        if -60 <= longer <= 90:
            return vid
    return None


# ── adapters ─────────────────────────────────────────────────────────────────────────────────────


#: What yt-dlp's `ERROR:` line says about a source it can never fetch, matched case-insensitively (#4735).
#: A 429, a network error or the "not a bot" check says none of these, so it stays retryable.
UNFETCHABLE_MARKERS = (
    "video unavailable",
    "private video",
    "has been removed",
    "no longer available",
    "available in your country",
    "sign in to confirm your age",
    "premieres in",
    "this live event will begin",
)


def unfetchable_line(output: str) -> str | None:
    """yt-dlp's `ERROR:` line naming a source it can never fetch, or None. Only `ERROR:` lines: a title
    is not one. A line that says to try again later is a rate limit, whatever else it says ("Video
    unavailable. ... try again later"), so it never counts."""
    for line in output.splitlines():
        low = line.lower()
        if "try again later" in low:
            continue
        if low.startswith("error:") and any(marker in low for marker in UNFETCHABLE_MARKERS):
            return line.strip()
    return None


class Unfetchable(ToolFailed):
    """A source yt-dlp can never fetch: removed, private, geo-blocked, age-gated, or a premiere not started.

    NOT retryable: the next attempt asks for the same source and is told the same (#4735). Its message is
    yt-dlp's own line, so the room hears why.
    """

    retryable = False

    def __init__(self, argv: Sequence[str], code: int, output: str) -> None:
        super().__init__(argv, code, output)
        self.args = (f"yt-dlp can't fetch this source: {unfetchable_line(output) or output.strip()[-400:]}",)


#: The audio's own `Destination:` line, `original.<ext>`: the caption files' `100%` lines come before it
#: (#4737).
_AUDIO_DESTINATION = re.compile(r"^\[download\] Destination: .*[/\\]original\.[^./\\\s]+\s*$")


class YtDlpAudio:
    """`AudioFetcher` over yt-dlp."""

    def __init__(self, ytdlp_bin: str = "yt-dlp") -> None:
        self._bin = ytdlp_bin

    def fetch(
        self,
        source_uri: str,
        out_dir: str,
        *,
        on_progress: ProgressSink | None = None,
        with_captions: bool = False,
    ) -> str:
        """The downloaded audio's path. `with_captions` is the fetch job's one call (`fetch_argv`), which
        leaves its caption tracks beside the audio for `fetched_captions`."""
        argv = fetch_argv if with_captions else audio_argv
        try:
            run(
                argv(source_uri, out_dir, self._bin),
                on_progress=on_progress,
                idle_sec=YTDLP_IDLE_SEC,
                # The caption tracks download first, each printing its own `100%`: the figure is the audio's.
                progress_after=_AUDIO_DESTINATION if with_captions else None,
            )
        except ToolFailed as exc:
            # With `--ignore-errors` yt-dlp still exits 1 when any one track failed (a caption 429). The audio
            # it wrote is good; with no audio, the failure is the download's own and is raised as it is. A job
            # stopped is stopped, audio or not.
            if not with_captions or _cancelled(exc) or original_audio(out_dir) is None:
                if type(exc) is ToolFailed and unfetchable_line(exc.output):
                    raise Unfetchable(exc.argv, exc.code, exc.output) from exc
                raise
            print(f"[fetch] yt-dlp exited {exc.code} after writing the audio; keeping it", flush=True)
        found = original_audio(out_dir)
        if found is None:
            raise ToolFailed([self._bin], 0, f"yt-dlp reported success but wrote nothing into {out_dir}")
        return found


def _cancelled(exc: ToolFailed) -> bool:
    """Was this run ended by its job's stop, not by yt-dlp? `run` raises that as
    `ToolFailed(argv, -1, "cancelled")`."""
    return exc.code == -1 and exc.output == "cancelled"


def original_audio(out_dir: str) -> str | None:
    """The `original.<ext>` audio yt-dlp wrote: never a caption track, info JSON or partial download."""
    # Escaped: a scratch path holding `[` or `*` is a name, not a pattern.
    for path in sorted(glob.glob(os.path.join(glob.escape(out_dir), "original.*"))):
        name = os.path.basename(path)
        if name.count(".") == 1 and not name.endswith((".vtt", ".srt", ".json", ".part", ".ytdl")):
            return path
    return None


#: What yt-dlp says, lowercased, when the source has no format `VIDEO_FORMAT` matches: no video to keep,
#: not a fault.
NO_FORMAT = "requested format is not available"


class YtDlpVideo:
    """`VideoFetcher` over yt-dlp, measured with ffmpeg. Best effort: the song never depends on its video."""

    def __init__(
        self, ytdlp_bin: str = "yt-dlp", ffmpeg_bin: str = "ffmpeg", *, cancel: CancelToken | None = None
    ) -> None:
        self._bin = ytdlp_bin
        self._ffmpeg = ffmpeg_bin
        #: Its own token, so the video can be stopped when separation ends first without stopping the job.
        self._cancel = cancel

    def fetch(self, source_uri: str, out_dir: str) -> tuple[str, Luma | None] | None:
        """The video's path and brightness, or None with no H.264 music video at 480p or less to keep.

        The song's own upload first. When that is an album-cover still, the music video YouTube search finds
        for it instead (`pick_music_video`), and nothing at all when it finds none: a still is no backdrop.
        """
        got = self._download(source_uri, out_dir)
        if got is not None and got[1] is not None and got[1].still:
            os.remove(got[0])
            song = got[1]
            hits = self._run_quietly(search_argv(search_query(song), self._bin))
            found = pick_music_video(hits or "", song)
            got = self._download(f"https://www.youtube.com/watch?v={found}", out_dir) if found else None
            if got is not None and (got[1] is None or got[1].still):
                os.remove(got[0])
                got = None
        if got is None:
            return None
        path = got[0]
        try:
            measured = run(luma_argv(path, self._ffmpeg), timeout_sec=600.0, cancel=self._cancel)
        except ToolFailed as failed:
            measured = failed.output
        if self._cancel is not None and self._cancel.cancelled:
            return None  # stopped part way: a video kept now would be unmeasured for no reason
        return path, parse_luma(measured)

    def _download(self, uri: str, out_dir: str) -> tuple[str, VideoSeen | None] | None:
        """`original.video.mp4` for `uri` and what its download printed, or None when there is none to keep.

        Only "no such format" and a stop are no video. Any other failure (a stall, a 403) RAISES, so it is
        recorded as `failed` rather than as a song with no video (#4736).
        """
        try:
            printed = run(video_argv(uri, out_dir, self._bin), idle_sec=YTDLP_IDLE_SEC, cancel=self._cancel)
        except ToolFailed as exc:
            stopped = self._cancel is not None and self._cancel.cancelled
            if not stopped and NO_FORMAT not in exc.output.lower():
                raise
            print(f"[fetch] no music video: yt-dlp exited {exc.code}", flush=True)
            return None
        path = os.path.join(out_dir, "original.video.mp4")  # an avc1 video-only stream is always mp4
        if not os.path.isfile(path):
            return None
        return path, parse_video_seen(printed)

    def _run_quietly(self, argv: list[str]) -> str | None:
        """A yt-dlp call's output, or None when it failed: no video is never the song's error."""
        try:
            return run(argv, idle_sec=YTDLP_IDLE_SEC, cancel=self._cancel)
        except ToolFailed as exc:
            print(f"[fetch] no music video: yt-dlp exited {exc.code}", flush=True)
            return None


def fetched_captions(out_dir: str) -> dict[str, str]:
    """The caption tracks `fetch_argv` wrote, as `{"authored": path, "machine": path}`; either may be absent.

    No info JSON returns nothing: without its kind, a machine track would be trusted as a person's words.
    """
    try:
        with open(os.path.join(out_dir, "original.info.json"), encoding="utf-8") as handle:
            info = json.load(handle)
    except (OSError, ValueError):
        return {}
    if not isinstance(info, dict):
        return {}
    # The files on disk, since yt-dlp leaves `requested_subtitles` out of this JSON.
    authored = info.get("subtitles") or {}
    machine = info.get("automatic_captions") or {}
    written: dict[str, str] = {}
    for ext in ("srt", "vtt"):  # vtt last, so it wins when both were written
        for path in glob.glob(os.path.join(glob.escape(out_dir), f"original.*.{ext}")):
            written[os.path.basename(path)[len("original.") : -len(ext) - 1]] = path
    # One track per language, authored where there is one. Authored is any `en.*`, `en` first. Machine is
    # `en-orig`, or `en` only when `en-orig` exists: without it, machine `en` is a translation.
    picks: dict[str, list[str]] = {
        "authored": sorted(
            (lang for lang in written if lang in authored and re.fullmatch("en.*", lang, re.I)),
            key=lambda lang: (lang != "en", lang),
        ),
        "machine": [
            lang
            for lang in ("en-orig", "en")
            if lang in written and lang in machine and lang not in authored and "en-orig" in machine
        ],
    }
    return {kind: written[langs[0]] for kind, langs in picks.items() if langs}


class YtDlpCaptions:
    """`CaptionSource` over yt-dlp. A missing track is a miss, not an error."""

    def __init__(self, ytdlp_bin: str = "yt-dlp") -> None:
        self._bin = ytdlp_bin

    def fetch(self, source_uri: str, out_dir: str, *, automatic: bool) -> Sequence[Segment]:
        template = os.path.join(out_dir, "captions.%(ext)s")
        failed: ToolFailed | None = None
        try:
            run(caption_argv(source_uri, template, self._bin, automatic=automatic), idle_sec=YTDLP_IDLE_SEC)
        except ToolFailed as exc:
            failed = exc
        path = find_caption_file(out_dir, automatic=automatic)
        kind = "automatic" if automatic else "authored"
        # -1 is ours (cancelled or stalled): yt-dlp did not exit, we stopped it.
        how = "" if failed is None else f"exited {failed.code}" if failed.code >= 0 else "was stopped"
        if path is None:
            if failed is not None:
                # A miss to the caller either way, but not a song with no track: say why there is none.
                print(
                    f"[captions] yt-dlp {how} with no {kind} track ({failed.output.strip()[-200:]})",
                    flush=True,
                )
            return ()  # a video with no track of this kind is the common case
        if failed is not None:
            # yt-dlp exits non-zero when ANY requested track fails (a 429 on the second), even after it wrote
            # the first. The written track is still good, so keep it and say what went wrong.
            print(
                f"[captions] yt-dlp {how} after writing {os.path.basename(path)}; "
                f"keeping the {kind} track ({failed.output.strip()[-200:]})",
                flush=True,
            )
        with open(path, encoding="utf-8", errors="replace") as handle:
            return parse_vtt(handle.read(), authored=not automatic)


def find_caption_file(out_dir: str, *, automatic: bool = False) -> str | None:
    """The caption file `caption_argv` wrote, by `fetched_captions`' rule, preferring vtt (#4673).

    Authored: exact `en` first, then any other `en*` track. Automatic: `en-orig` only. With no info JSON a
    machine `en` cannot be told from a translation, and `en-orig` is what exists when it is not one.
    """
    for ext in ("vtt", "srt"):
        langs = {
            os.path.basename(path)[: -len(ext) - 1].rpartition(".")[2]: path
            for path in glob.glob(os.path.join(glob.escape(out_dir), f"*.{ext}"))
        }
        if automatic:
            if "en-orig" in langs:
                return langs["en-orig"]
            continue
        english = sorted(
            (lang for lang in langs if lang.lower().startswith("en")), key=lambda x: (x != "en", x)
        )
        if english:
            return langs[english[0]]
    return None
