"""Turning separator scratch into the files core publishes: FLAC stems and the 4-channel guide mix.

EVERY CONSTANT HERE WAS PAID FOR, and none of them is stylistic: FLAC rather than AAC for SYNC (priming
samples would shift one stem against the other), `-sample_fmt s16`, `-compression_level 8`, `-f` always
declared because these write to a temp sibling whose suffix maps to no container, and the channel order the
TV's splitter relies on by INDEX. Each with its failure mode: `docs/arch/05-worker.md` §2.5.

The argv builders are PURE and separately tested — a flag whose absence only shows up on a real 45-minute
separation should be assertable in a millisecond.
"""

from __future__ import annotations

import os
from collections.abc import Sequence

from encore_worker.adapters.cli import ToolFailed, run
from encore_worker.adapters.ffprobe import FfmpegProbe

#: The size/CPU knee: lossless at every level, and 5 encoded a 230 s stem in 0.53 s against level 8's 0.95 s
#: for 1% more bytes (#1754). Files written at 8 before still decode the same.
DEFAULT_COMPRESSION_LEVEL = 5


def ffmpeg_argv(
    ffmpeg_bin: str,
    inputs: str | Sequence[str],
    middle: Sequence[str],
    output: str,
) -> list[str]:
    """Preamble, inputs in ORDER, codec/filter middle, then the output.

    Input order is a CONTRACT, not an incidental: it is the `[0:a]`/`[1:a]` numbering the guide-mix filter
    references. `-y` because every call here writes to scratch it owns.
    """
    argv = [ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-y"]
    for source in [inputs] if isinstance(inputs, str) else inputs:
        argv += ["-i", source]
    argv += list(middle)
    argv.append(output)
    return argv


def encode_stem_argv(
    source: str,
    out_path: str,
    ffmpeg_bin: str = "ffmpeg",
    level: int = DEFAULT_COMPRESSION_LEVEL,
) -> list[str]:
    """One stem to stereo FLAC. Used for BOTH the instrumental and the vocals, deliberately.

    The same encoder for both is what makes them share a container and decode to a sample-exact common
    start. Using a cheaper codec for the vocals — which are "only" a reference track — would reintroduce
    exactly the offset this avoids, because the vocals are what alignment and the guide mix are built from.
    """
    return ffmpeg_argv(
        ffmpeg_bin,
        source,
        [
            "-c:a",
            "flac",
            "-compression_level",
            str(level),
            "-sample_fmt",
            "s16",
            # Forced stereo: a separator can emit mono for a mono source, and the guide-mix join below
            # needs exactly two channels per input to build its quad layout.
            "-ac",
            "2",
            "-f",
            "flac",
        ],
        out_path,
    )


def encode_guide_mix_argv(
    instrumental: str,
    vocals: str,
    out_path: str,
    ffmpeg_bin: str = "ffmpeg",
    level: int = DEFAULT_COMPRESSION_LEVEL,
) -> list[str]:
    """Both stems folded into ONE 4-channel FLAC — channels 0/1 instrumental, 2/3 vocals.

    ONE FILE RATHER THAN TWO because two files are two media elements, two decoders and two clocks, and
    drift between them is then something to be governed rather than something unrepresentable. With one
    file there is no second start time that could differ.
    """
    return ffmpeg_argv(
        ffmpeg_bin,
        [instrumental, vocals],
        [
            "-filter_complex",
            # `map` entries are input.channel-output. Front pair = instrumental, back pair = vocals.
            "[0:a][1:a]join=inputs=2:channel_layout=quad:map=0.0-FL|0.1-FR|1.0-BL|1.1-BR[mix]",
            "-map",
            "[mix]",
            "-c:a",
            "flac",
            "-compression_level",
            str(level),
            "-sample_fmt",
            "s16",
            "-f",
            "flac",
        ],
        out_path,
    )


#: A ceiling of -0.18 dBFS, no make-up gain (`level=false`), its lookahead delay taken out (`latency=true`).
SHIFT_LIMITER = "alimiter=limit=0.98:attack=5:release=50:level=false:latency=true"

#: The most a shifted stem's level is moved back to its source's: Rubber Band lost 0.7-1.2 dB on every song.
SHIFT_GAIN_LIMIT_DB = 3.0


def shift_argv(source: str, out_path: str, semitones: int, ffmpeg_bin: str = "ffmpeg") -> list[str]:
    """A stem (or the 4-channel guide mix) in another key at the same length and channel order (#4514), as
    32-bit float WAV, so a peak the shift overshoots is kept for `shift_level_argv`.

    Rubber Band's quality mode, every channel shifted together so the guide's pairs stay in phase. Measured on
    the benchmark songs in docs/arch/05-worker.md §2.7."""
    ratio = 2 ** (semitones / 12)
    rubberband = f"rubberband=pitch={ratio:.6f}:pitchq=quality:transients=crisp:channels=together"
    return ffmpeg_argv(ffmpeg_bin, source, ["-af", rubberband, "-c:a", "pcm_f32le", "-f", "wav"], out_path)


def shift_level_argv(
    shifted: str,
    out_path: str,
    gain_db: float,
    ffmpeg_bin: str = "ffmpeg",
    level: int = DEFAULT_COMPRESSION_LEVEL,
) -> list[str]:
    """The shifted WAV back at its source's level, then limited, so a stem that peaks near full scale comes
    out unclipped, as FLAC s16 like every stem (docs/arch/05-worker.md §2.5)."""
    return ffmpeg_argv(
        ffmpeg_bin,
        shifted,
        [
            "-af",
            f"volume={gain_db:.2f}dB,{SHIFT_LIMITER}",
            "-c:a",
            "flac",
            "-compression_level",
            str(level),
            "-sample_fmt",
            "s16",
            "-f",
            "flac",
        ],
        out_path,
    )


class FfmpegEncoder:
    """Runs the recipes above. The only part of this module that touches a process."""

    def __init__(self, ffmpeg_bin: str = "ffmpeg", level: int = DEFAULT_COMPRESSION_LEVEL) -> None:
        self._bin = ffmpeg_bin
        self._level = level

    def stem(self, source: str, out_path: str) -> str:
        """Encode one stem, returning `out_path`. A FLAC source is re-encoded too, not copied: a copy kept a
        mono or 24-bit FLAC as it was, and the guide mix's join needs two 16-bit channels per input."""
        argv = encode_stem_argv(source, out_path, self._bin, self._level)
        self._must_produce(argv, out_path, f"encode stem from {source}")
        return out_path

    def guide_mix(self, instrumental: str, vocals: str, out_path: str) -> str:
        argv = encode_guide_mix_argv(instrumental, vocals, out_path, self._bin, self._level)
        self._must_produce(argv, out_path, "build the guide mix")
        return out_path

    def shifted(self, source: str, out_path: str, semitones: int) -> str:
        """Shift, then put the level back where the source had it (RMS) and limit (`shift_level_argv`)."""
        raw = f"{out_path}.shift.wav"
        try:
            what = f"shift {source} by {semitones:+d}"
            self._must_produce(shift_argv(source, raw, semitones, self._bin), raw, what)
            probe = FfmpegProbe(self._bin)
            was, now = probe.mean_dbfs(source), probe.mean_dbfs(raw)
            off = 0.0 if was is None or now is None else was - now
            gain = max(-SHIFT_GAIN_LIMIT_DB, min(SHIFT_GAIN_LIMIT_DB, off))
            argv = shift_level_argv(raw, out_path, gain, self._bin, self._level)
            self._must_produce(argv, out_path, f"level {source} shifted by {semitones:+d}")
        finally:
            if os.path.exists(raw):
                os.remove(raw)
        return out_path

    def _must_produce(self, argv: Sequence[str], out_path: str, what: str) -> None:
        """Run, then CHECK THE FILE EXISTS AND IS NON-EMPTY.

        ffmpeg can exit 0 having written nothing — a filter that produced no frames is the usual way — and
        a zero-byte artifact published as ready is worse than a failure, because core records the row and
        the room gets a decode error with nothing pointing back here.
        """
        try:
            run(list(argv), timeout_sec=1800.0)
        except ToolFailed as exc:
            raise EncodeFailed(f"could not {what}: {exc}") from exc
        if not os.path.isfile(out_path) or os.path.getsize(out_path) == 0:
            raise EncodeFailed(f"ffmpeg exited 0 but produced no bytes when asked to {what}")


class EncodeFailed(RuntimeError):
    """An encode did not produce a usable file.

    RETRYABLE: the usual causes are a truncated scratch file or a transient resource limit, and the cost of
    one more attempt is far below the cost of abandoning a completed 40-minute separation.
    """

    retryable = True
