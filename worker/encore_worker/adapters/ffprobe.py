"""ffmpeg as a measuring tool: a file's duration and peak level, a video's brightness, a thumbnail's pixels.

Argv is built purely, then run, so each command line is assertable in a unit test (docs/arch/05-worker.md §2).
"""

from __future__ import annotations

import re
import subprocess
import urllib.request

from encore_worker.adapters.ports import Luma
from encore_worker.adapters.proc import ToolFailed, run

#: `ffmpeg -i` reports duration on stderr in this shape. ffprobe is cleaner but is a second binary. Anchored
#: to the line start: the file's tags print first, and one may read `comment : Duration: ...` (#4671).
_DURATION = re.compile(r"^\s*Duration:\s*(\d+):(\d\d):(\d\d(?:\.\d+)?)", re.MULTILINE)

#: `-af volumedetect` summary. The number that decides whether an instrumental is digital silence.
_MAX_VOLUME = re.compile(
    r"^\[Parsed_volumedetect[^\]]*\]\s*max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB", re.MULTILINE
)

#: Its RMS level, which a key shift is levelled back to (`encode.FfmpegEncoder.shifted`, #4514).
_MEAN_VOLUME = re.compile(
    r"^\[Parsed_volumedetect[^\]]*\]\s*mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB", re.MULTILINE
)

#: `signalstats` + `metadata=print`: one frame's mean luma, 0-255 for 8-bit video.
_YAVG = re.compile(r"lavfi\.signalstats\.YAVG=(\d+(?:\.\d+)?)")


def luma_argv(path: str, ffmpeg_bin: str = "ffmpeg") -> list[str]:
    """Each second's mean luma, printed by `signalstats`: what the TV's dim has to hold the words against.

    One decoding thread: it runs beside separation, which wants every core (#1629: 11 s on one core, not
    a 2 s burst across all 32).
    """
    stats = "fps=1,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-"
    one = ["-threads", "1"]
    return [ffmpeg_bin, "-hide_banner", "-nostats", *one, "-i", path, "-an", "-vf", stats, "-f", "null", "-"]


#: A YouTube video id, the only thing a thumbnail URL is built from: nothing else of the watch URL reaches it.
_YOUTUBE_ID = re.compile(r"(?:[?&]v=|youtu\.be/|/shorts/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])")
#: The decode `thumbnail_rgb` asks ffmpeg for: small, because three colours need no more (proposal 31).
THUMB_W, THUMB_H = 64, 36


def thumbnail_url(watch_url: str) -> str | None:
    """The song's YouTube thumbnail (`mqdefault`, as search shows it), or None for anything not YouTube."""
    found = _YOUTUBE_ID.search(watch_url or "")
    return f"https://i.ytimg.com/vi/{found.group(1)}/mqdefault.jpg" if found else None


def thumbnail_rgb(
    url: str, ffmpeg_bin: str = "ffmpeg", *, proxy: str | None = None, timeout_sec: float = 20.0
) -> bytes | None:
    """The image at `url` as `THUMB_W`×`THUMB_H` RGB24 bytes, or None when it could not be fetched whole.

    Fetched in Python and only DECODED by ffmpeg: the static ffmpeg the worker ships cannot resolve a host
    name, and Python honours `ENCORE_HTTPS_PROXY` the way the lyrics providers do.
    """
    handler = urllib.request.ProxyHandler({"https": proxy, "http": proxy} if proxy else None)
    try:
        with urllib.request.build_opener(handler).open(url, timeout=timeout_sec) as response:
            image = response.read(2_000_000)  # a thumbnail is ~10 KB; a cap, not a size check
    except (OSError, ValueError):
        return None
    scale = f"scale={THUMB_W}:{THUMB_H}"
    argv = [ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-frames:v", "1", "-vf", scale]
    argv += ["-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]
    try:
        done = subprocess.run(argv, input=image, capture_output=True, timeout=timeout_sec, check=False)  # noqa: S603
    except (OSError, subprocess.TimeoutExpired):
        return None
    want = THUMB_W * THUMB_H * 3
    return done.stdout if done.returncode == 0 and len(done.stdout) == want else None


def parse_luma(output: str) -> Luma | None:
    """The video's `Luma`, or None when no frame was measured: an unmeasured video is never called dark."""
    seconds = [float(found) / 255 for found in _YAVG.findall(output)]
    if not seconds:
        return None
    return Luma(mean=round(sum(seconds) / len(seconds), 3), peak=round(max(seconds), 3))


def duration_argv(path: str, ffmpeg_bin: str = "ffmpeg") -> list[str]:
    """Ask ffmpeg to describe the file. Exits non-zero by design — there is no output to produce."""
    return [ffmpeg_bin, "-hide_banner", "-i", path]


def volume_argv(path: str, ffmpeg_bin: str = "ffmpeg") -> list[str]:
    """Measure peak level without writing anything. `-f null -` discards the decoded stream."""
    return [ffmpeg_bin, "-hide_banner", "-i", path, "-af", "volumedetect", "-f", "null", "-"]


def parse_duration(output: str) -> float:
    """Seconds from ffmpeg's `Duration:` line, or 0.0 when it said nothing.

    Zero means UNKNOWN, and every consumer treats it that way rather than as a zero-length song — see
    `measure.measure`, which reports no coverage rather than guessing when the duration is not positive.
    """
    found = _DURATION.search(output)
    if found is None:
        return 0.0
    hours, minutes, seconds = found.groups()
    return int(hours) * 3600 + int(minutes) * 60 + float(seconds)


def parse_max_volume(output: str) -> float | None:
    """Peak dBFS from volumedetect, or None when ffmpeg said nothing parseable.

    NONE IS NOT 0.0, and the asymmetry with `parse_duration` is deliberate rather than inconsistent:
    0.0 seconds is not a duration any recording has, so it can serve as a sentinel for "unknown". 0.0
    dBFS is a REAL peak — full scale, the loudest a sample can be — so using it for "unmeasured" makes a
    measurement failure read as the loudest possible signal. That is the exact shape of a silence guard
    that passes everything: the one reading that must never be faked is the one that means "safe".
    """
    found = _MAX_VOLUME.search(output)
    if found is None:
        return None
    return float(found.group(1))


def parse_mean_volume(output: str) -> float | None:
    """RMS dBFS from volumedetect, or None, for the same reason as `parse_max_volume`."""
    found = _MEAN_VOLUME.search(output)
    return None if found is None else float(found.group(1))


class FfmpegProbe:
    """`AudioProbe` over ffmpeg. Never raises for an unmeasurable file — 0.0 means unknown."""

    def __init__(self, ffmpeg_bin: str = "ffmpeg") -> None:
        self._bin = ffmpeg_bin

    def duration_sec(self, audio_path: str) -> float:
        # `-i` with no output makes ffmpeg exit non-zero after printing what we want, so the exit says nothing
        # (#4559). A watchdog stop still raises; its `.output` is only the reason, so it reads unknown.
        try:
            return parse_duration(run(duration_argv(audio_path, self._bin), timeout_sec=60.0, check=False))
        except ToolFailed as failed:
            return parse_duration(failed.output)

    def peak_dbfs(self, audio_path: str) -> float | None:
        """Peak level, or None when it could not be measured at all.

        The exit is not read: ffmpeg exits non-zero after printing the summary for some inputs, so the number
        is often present in the output of a "failed" run.
        """
        try:
            return parse_max_volume(run(volume_argv(audio_path, self._bin), timeout_sec=600.0, check=False))
        except ToolFailed as failed:
            return parse_max_volume(failed.output)

    def mean_dbfs(self, audio_path: str) -> float | None:
        """RMS level over the whole file, or None when it could not be measured, as `peak_dbfs`."""
        try:
            return parse_mean_volume(run(volume_argv(audio_path, self._bin), timeout_sec=600.0, check=False))
        except ToolFailed as failed:
            return parse_mean_volume(failed.output)
