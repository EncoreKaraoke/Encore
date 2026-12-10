"""#3846: `FfmpegProbe` survives what ffmpeg prints about the FILE.

`duration_argv` runs `ffmpeg -hide_banner -i <path>`, which always exits non-zero after printing the input's
tags. The OOM check used to match a bare "killed" anywhere in that output, so a song titled "Video Killed the
Radio Star" failed every job, non-retryable, as out of memory. A fake ffmpeg stands in: no ffmpeg, no models.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from encore_worker.adapters.ffprobe import FfmpegProbe
from encore_worker.adapters.proc import Stalled, looks_like_oom, run

_DESCRIBE = """\
Input #0, mp3, from '/media/audio/m1.mp3':
  Metadata:
    title           : {title}
    artist          : The Buggles
  Duration: 00:04:13.00, start: 0.025057, bitrate: 320 kb/s
  Stream #0:0: Audio: mp3, 44100 Hz, stereo, fltp, 320 kb/s
At least one output file must be specified
"""


def _fake_ffmpeg(tmp_path: Path, body: bytes, code: int) -> str:
    """An executable that prints `body` verbatim and exits `code`."""
    payload = tmp_path / "out.bin"
    payload.write_bytes(body)
    script = tmp_path / "ffmpeg"
    script.write_text(f"#!/bin/sh\ncat '{payload}'\nexit {code}\n")
    os.chmod(script, 0o755)
    return str(script)


def test_duration_of_a_song_titled_killed_is_read_not_called_out_of_memory(tmp_path: Path) -> None:
    body = _DESCRIBE.format(title="Video Killed the Radio Star").encode()
    probe = FfmpegProbe(_fake_ffmpeg(tmp_path, body, 1))
    assert probe.duration_sec(str(tmp_path / "m1.mp3")) == 253.0


def test_peak_of_a_failed_measure_titled_killed_is_read_not_out_of_memory(tmp_path: Path) -> None:
    body = (
        _DESCRIBE.format(title="Killed by Death") + "[Parsed_volumedetect_0] max_volume: -1.5 dB\n"
    ).encode()
    probe = FfmpegProbe(_fake_ffmpeg(tmp_path, body, 1))
    assert probe.peak_dbfs(str(tmp_path / "m1.mp3")) == -1.5


def test_a_song_titled_out_of_memory_is_measured_not_failed_as_oom(tmp_path: Path) -> None:
    """#4559: the probe's normal exit 1 is not a failure, and "Out of Memory" in its tags is not an OOM."""
    body = _DESCRIBE.format(title="Out of Memory") + "[Parsed_volumedetect_0] max_volume: -2.0 dB\n"
    probe = FfmpegProbe(_fake_ffmpeg(tmp_path, body.encode(), 1))
    assert probe.duration_sec(str(tmp_path / "m1.mp3")) == 253.0
    assert probe.peak_dbfs(str(tmp_path / "m1.mp3")) == -2.0


def test_ffmpeg_echo_of_the_file_is_not_read_as_oom_but_a_real_oom_still_is() -> None:
    """#4559: any ffmpeg run echoes the input's path and tags; the OOM markers skip that echo only."""
    echo = "Input #0, mp3, from '/media/Failed to Allocate.mp3':\n" + _DESCRIBE.format(title="Out of Memory")
    echo += "    lyrics          : first line\n                    : cannot allocate memory, she sang\n"
    echo += "    ©nam            : Out of Memory\n"
    assert not looks_like_oom(echo)
    assert looks_like_oom(echo + "[aac @ 0x1] Cannot allocate memory\n")
    assert looks_like_oom("torch.OutOfMemoryError: CUDA out of memory. Tried to allocate 2.00 GiB\n")


def test_check_false_still_raises_when_the_watchdog_stops_the_run() -> None:
    """`check=False` skips only the plain non-zero exit; a stall is still a `Stalled`."""
    with pytest.raises(Stalled, match="stalled"):
        run(["sh", "-c", "echo starting; sleep 30"], idle_sec=1.0, check=False)
