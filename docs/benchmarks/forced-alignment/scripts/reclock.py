"""Re-clock a truth sheet that was timed on another master of the same recording, from the vocal stem alone.

    uv run python docs/benchmarks/forced-alignment/scripts/reclock.py rap-god [--free] [--write | --apply]

A sheet timed on a slightly faster or slower master drifts across the song, so a correct aligner scores
badly late in it (rap-god, #6159). The map is affine: an OFFSET at the first sung onset after the stem's
silence, and a SCALE in a narrow band, where the stem's energy rises at the re-clocked starts. `--free`, for
a stem with no silence first, fits both on the most starts landing on a stem onset after a breath. Neither
reads a decode, so the truth never comes from the engine under test. `--write` fits and writes; `--apply`
writes the map in reclocks.json. LOG.md, "rap-god: a sheet on another clock" and "Line-sync wrecks were
sheets on another clock".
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
#: `--free`: a stem onset is the first frame at BREATH_LEVEL after BREATH_SEC under it, and a start lands on
#: one within MATCH_SEC. Offsets within ±OFFSET_REACH s, scales in FREE_BAND. Sung phrases repeat, so a map is
#: kept only when it lands MARGIN times the starts of the best map more than 1 s away from it.
BREATH_LEVEL, BREATH_SEC, MATCH_SEC = 0.6, 0.3, 0.3
OFFSET_REACH, OFFSET_STEP, FREE_STEP = 20.0, 0.1, 0.0005
FREE_BAND = (0.98, 1.02)
MARGIN = 1.25
LINE_SYNC_DOC = "Line-sync wrecks were sheets on another clock"
UNCLOCKED = "truth-lines.unclocked.json"
#: The committed maps, so a fresh truth build gets the same clock without a re-fit (`--apply`).
COMMITTED = HERE.parent / "reclocks.json"


@dataclass(frozen=True, slots=True)
class Clock:
    """t' = anchor + (t - first) * scale, with the sheet's first start `first`."""

    first: float
    anchor: float
    scale: float
    free: bool = False

    def at(self, t: float) -> float:
        return round(self.anchor + (t - self.first) * self.scale, 3)

    def as_json(self) -> dict[str, object]:
        method, band, doc = (
            ("offset + scale fitted on stem onsets after a breath (no decode)", FREE_BAND, LINE_SYNC_DOC)
            if self.free
            else (
                "stem first onset after silence + scale fitted on stem energy rises (no decode)",
                (SCALE_LOW, SCALE_HIGH),
                "rap-god: a sheet on another clock",
            )
        )
        return {
            "method": method,
            "first_start": self.first,
            "anchor": round(self.anchor, 3),
            "offset": round(self.anchor - self.first, 3),
            "scale": round(self.scale, 5),
            "band": list(band),
            "doc": f"docs/benchmarks/forced-alignment/LOG.md, {doc}",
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


def breath_onsets(envelope: np.ndarray, hop: float) -> np.ndarray:
    """Seconds of every frame at `BREATH_LEVEL` after at least `BREATH_SEC` under it."""
    loud = np.flatnonzero(envelope >= BREATH_LEVEL)
    quiet_before = np.diff(loud, prepend=-1) - 1  # frames under the level since the last loud one
    return loud[quiet_before * hop >= BREATH_SEC] * hop


def fit_free(envelope: np.ndarray, starts: Sequence[float], hop: float) -> Clock | str:
    """Offset and scale together where the stem has no silence first, or why the map is not clear."""
    onsets = breath_onsets(envelope, hop)
    if not len(onsets):
        return "the stem has no onset after a breath"
    t = np.asarray(starts) - starts[0]
    offsets = np.arange(-OFFSET_REACH, OFFSET_REACH + OFFSET_STEP / 2, OFFSET_STEP)
    scales = np.arange(FREE_BAND[0], FREE_BAND[1] + FREE_STEP / 2, FREE_STEP)

    def nearest(at: np.ndarray) -> np.ndarray:
        j = np.clip(np.searchsorted(onsets, at), 1, len(onsets) - 1)
        return np.where(abs(onsets[j - 1] - at) <= abs(onsets[j] - at), onsets[j - 1], onsets[j])

    grid = []  # (landed starts, offset, scale)
    for scale in scales:
        at = starts[0] + offsets[:, None] + t[None, :] * scale
        landed = (abs(nearest(at) - at) <= MATCH_SEC).sum(axis=1)
        grid += [(int(n), float(o), float(scale)) for n, o in zip(landed, offsets, strict=True)]
    best = max(grid)
    rival = max(g[0] for g in grid if abs(g[1] - best[1]) > 1.0)
    if best[0] < MARGIN * rival:
        return f"{best[0]} starts land against {rival} on a map more than 1 s away: no clear clock"
    at = starts[0] + best[1] + t * best[2]
    hit = abs(nearest(at) - at) <= MATCH_SEC
    scale, intercept = np.polyfit(np.asarray(starts)[hit], nearest(at)[hit], 1)
    return Clock(first=starts[0], anchor=float(scale * starts[0] + intercept), scale=float(scale), free=True)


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
    parser.add_argument("--free", action="store_true", help="no silence first: fit offset and scale together")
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
            free = known["band"] == list(FREE_BAND)
            clock = Clock(first=known["first_start"], anchor=known["anchor"], scale=known["scale"], free=free)
    else:
        signal, rate = wav.read_wav_mono(str(directory / "mix" / "vocals.wav"))
        clock = (fit_free if args.free else fit)(activity.envelope(signal, rate), starts, activity.HOP_SEC)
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
