"""Re-clock a truth sheet that was timed on another master of the same recording, from the vocal stem alone.

    uv run python docs/benchmarks/forced-alignment/scripts/reclock.py rap-god [--write | --apply]

A sheet timed on a slightly faster or slower master drifts across the song, so a correct aligner scores
badly late in it (rap-god, #6159). The map is affine: an OFFSET at the first sung onset after the stem's
silence, and a SCALE in a narrow band, where the stem's energy rises at the re-clocked starts. It reads no
decode, so the truth never comes from the engine under test. `--write` fits and writes it; `--apply` writes
the map committed in reclocks.json. LOG.md, "rap-god: a sheet on another clock".
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import e2e_lib as lib  # noqa: E402

#: Envelope level the stem must stay under before the first line (SILENCE) and that marks the first sung
#: frame. Lower than truth_displacement's singing level on purpose: the anchor wants where sound starts.
QUIET_LEVEL = 0.05
#: Silence must hold over [first - BEFORE_SEC, first - GAP_SEC]; the onset is searched to first + AFTER_SEC.
BEFORE_SEC, GAP_SEC, AFTER_SEC = 2.0, 0.5, 2.0
#: The scale band and step. Narrow on purpose: on continuous rap an energy rise sits under almost any start,
#: so a free fit aliases; within the band a different master's clock is what is left (0.23% on rap-god).
SCALE_LOW, SCALE_HIGH, SCALE_STEP = 0.998, 1.004, 0.0001
#: Frames either side of a re-clocked start searched for the stem's rise.
RISE_REACH = 3
UNCLOCKED = "truth-lines.unclocked.json"
#: The committed maps, so a fresh truth build gets the same clock without a re-fit (`--apply`).
COMMITTED = HERE.parent / "reclocks.json"


@dataclass(frozen=True, slots=True)
class Clock:
    """t' = anchor + (t - first) * scale, with the sheet's first start `first`."""

    first: float
    anchor: float
    scale: float

    def at(self, t: float) -> float:
        return round(self.anchor + (t - self.first) * self.scale, 3)

    def as_json(self) -> dict[str, object]:
        return {
            "method": "stem first onset after silence + scale fitted on stem energy rises (no decode)",
            "first_start": self.first,
            "anchor": round(self.anchor, 3),
            "offset": round(self.anchor - self.first, 3),
            "scale": round(self.scale, 5),
            "band": [SCALE_LOW, SCALE_HIGH],
            "doc": "docs/benchmarks/forced-alignment/LOG.md, rap-god: a sheet on another clock",
        }


def first_onset(envelope: np.ndarray, first: float, hop: float) -> float | None:
    """The first frame at `QUIET_LEVEL` near the sheet's first start; None unless the stem is silent first."""
    lo = max(int((first - BEFORE_SEC) / hop), 0)
    before = envelope[lo : int((first - GAP_SEC) / hop)]
    if not len(before) or float(before.max()) >= QUIET_LEVEL:
        return None
    loud = np.flatnonzero(envelope[lo : int((first + AFTER_SEC) / hop)] >= QUIET_LEVEL)
    return (lo + int(loud[0])) * hop if len(loud) else None


def fit_scale(envelope: np.ndarray, starts: Sequence[float], anchor: float, hop: float) -> float | None:
    """The band's scale whose re-clocked starts sit on the steepest stem rises, or None at the band's edge."""
    rise = np.clip(np.convolve(np.diff(envelope, prepend=envelope[0]), np.ones(5) / 5, mode="same"), 0, None)
    grid = np.arange(SCALE_LOW, SCALE_HIGH + SCALE_STEP / 2, SCALE_STEP)
    first = starts[0]

    def score(scale: float) -> float:
        at = [int(round((anchor + (t - first) * scale) / hop)) for t in starts]
        peaks = [rise[max(i - RISE_REACH, 0) : i + RISE_REACH + 1].max() for i in at if 0 <= i < len(rise)]
        return float(np.mean(peaks))

    scores = np.array([score(s) for s in grid])
    tied = np.flatnonzero(scores >= scores.max() - 1e-9)
    if tied[0] == 0 or tied[-1] == len(grid) - 1:
        return None
    return float(grid[tied[len(tied) // 2]])  # the centre of a plateau of equal scores, not its low end


def fit(envelope: np.ndarray, starts: Sequence[float], hop: float) -> Clock | str:
    """The sheet's clock on this stem, or why it cannot be read."""
    anchor = first_onset(envelope, starts[0], hop)
    if anchor is None:
        return "the stem is not silent before the first line: no anchor"
    scale = fit_scale(envelope, starts, anchor, hop)
    if scale is None:
        return f"the best scale sits on the band's edge ({SCALE_LOW}-{SCALE_HIGH}): not a clock difference"
    return Clock(first=starts[0], anchor=anchor, scale=scale)


def reclocked(lines: Sequence[dict[str, object]], clock: Clock) -> list[dict[str, object]]:
    """Every line's start and end through the clock, text and any other field unchanged."""
    out = []
    for line in lines:
        start, end = line["start"], line["end"]
        assert isinstance(start, int | float) and isinstance(end, int | float)
        out.append({**line, "start": clock.at(float(start)), "end": clock.at(float(end))})
    return out


def main(argv: list[str] | None = None) -> int:
    from encore_worker.domain.audio import activity, wav

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("song", help="a YouTube corpus slug under the bench root")
    how = parser.add_mutually_exclusive_group()
    how.add_argument("--write", action="store_true", help=f"fit, write truth-lines.json, keep {UNCLOCKED}")
    how.add_argument("--apply", action="store_true", help="write the map committed in reclocks.json, no fit")
    args = parser.parse_args(argv)
    directory = lib.bench_root() / args.song
    source = directory / UNCLOCKED if (directory / UNCLOCKED).is_file() else directory / "truth-lines.json"
    sheet = json.loads(source.read_text(encoding="utf-8"))
    starts = [float(x["start"]) for x in sheet["lines"]]
    clock: Clock | str
    if args.apply:
        known = json.loads(COMMITTED.read_text(encoding="utf-8")).get(args.song)
        clock = f"no map committed in {COMMITTED.name}"
        if known is not None:
            clock = Clock(first=known["first_start"], anchor=known["anchor"], scale=known["scale"])
    else:
        signal, rate = wav.read_wav_mono(str(directory / "mix" / "vocals.wav"))
        clock = fit(activity.envelope(signal, rate), starts, activity.HOP_SEC)
    if isinstance(clock, str):
        print(f"{args.song}: {clock}")
        return 1
    print(
        f"{args.song}: offset {clock.anchor - clock.first:+.2f} s, scale {clock.scale:.4f}, "
        f"last start moves {clock.at(starts[-1]) - starts[-1]:+.2f} s"
    )
    if args.write or args.apply:
        if source.name != UNCLOCKED:
            (directory / UNCLOCKED).write_text(json.dumps(sheet, indent=1), encoding="utf-8")
        record = clock.as_json()
        out = {**sheet, "lines": reclocked(sheet["lines"], clock), "reclock": record}
        (directory / "truth-lines.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
        meta = directory / "source.json"
        if meta.is_file():
            known = json.loads(meta.read_text(encoding="utf-8"))
            meta.write_text(json.dumps({**known, "reclock": record}, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
