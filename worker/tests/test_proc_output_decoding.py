"""#3847: a tool's output is decoded leniently, so one non-UTF-8 byte about a FILE never escapes `run`.

`ffmpeg -i` prints the input's tags, and an old rip's Vorbis comment or MP4 atom can carry a raw Latin-1
byte. Decoded strictly, the reader raised `UnicodeDecodeError` out of `proc.run`, past every caller's
`except ToolFailed`, and `FfmpegProbe` (documented "Never raises for an unmeasurable file") failed every
job of that song at acquire. A fake ffmpeg stands in: no ffmpeg, model or network.
"""

from __future__ import annotations

import os
from pathlib import Path

from encore_worker.adapters import proc
from encore_worker.adapters.ffprobe import FfmpegProbe

_DESCRIBE = b"""\
Input #0, mp3, from '/media/audio/m1.mp3':
  Metadata:
    title           : Caf\xe9
    artist          : The Buggles
  Duration: 00:04:13.00, start: 0.025057, bitrate: 320 kb/s
  Stream #0:0: Audio: mp3, 44100 Hz, stereo, fltp, 320 kb/s
At least one output file must be specified
"""


def _fake_tool(tmp_path: Path, body: bytes, code: int) -> str:
    """An executable that prints `body` verbatim (bytes, so the raw byte survives) and exits `code`."""
    payload = tmp_path / "out.bin"
    payload.write_bytes(body)
    script = tmp_path / "ffmpeg"
    script.write_text(f"#!/bin/sh\ncat '{payload}'\nexit {code}\n")
    os.chmod(script, 0o755)
    return str(script)


def test_duration_with_a_non_utf8_tag_is_read_not_raised(tmp_path: Path) -> None:
    probe = FfmpegProbe(_fake_tool(tmp_path, _DESCRIBE, 1))
    assert probe.duration_sec(str(tmp_path / "m1.mp3")) == 253.0


def test_run_returns_a_non_utf8_byte_as_the_replacement_character(tmp_path: Path) -> None:
    out = proc.run([_fake_tool(tmp_path, _DESCRIBE, 0)])
    assert "title           : Caf�\n" in out
