"""#3846: `FfmpegProbe` survives what ffmpeg prints about the FILE.

`duration_argv` runs `ffmpeg -hide_banner -i <path>`, which always exits non-zero after printing the input's
tags. The OOM check used to match a bare "killed" anywhere in that output, so a song titled "Video Killed the
Radio Star" failed every job, non-retryable, as out of memory. A fake ffmpeg stands in: no ffmpeg, no models.
"""

from __future__ import annotations

import os
from pathlib import Path

from encore_worker.adapters.ffprobe import FfmpegProbe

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
