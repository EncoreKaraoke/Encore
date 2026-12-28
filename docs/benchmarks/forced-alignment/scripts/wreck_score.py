"""Wrecked songs from `e2e.py` rows, over sung lines: `wrong` timing shown (the only wreck), a `missing` line,
`no-timing` (a refusal or the ASR transcript), `no-truth` (a sheet for another cut, scored only on its
audio-grounded lines), or `ok`. `--reclocked` subtracts a truth file's audio-grounded shift, except one
marked `in_file` (its starts were moved, so a run made after it already measured against them). LOG.md,
"Three wrecks were truth sheets for another cut" and "A smeared last word is not a silent line".

Usage: wreck_score.py ROOT MODE RUN_DIR... [--reclocked] [--json OUT]
"""

from __future__ import annotations

import json
import pathlib
import sys
from collections.abc import Mapping, Sequence
from typing import Any

#: The owner's bar for a wreck: one line this far off, or this share of lines past `OFF_SEC`.
GROSS_SEC = 5.0
OFF_SEC = 2.0
OFF_SHARE = 0.10
#: A sheet for another cut is scored against the audio only on at least this many audio-grounded lines.
MIN_AUDIO_LINES = 10
CLASSES = ("wrong", "missing", "no-timing", "no-truth", "ok")
_KINDS = ("amll", "jamendo")


def _song_file(root: pathlib.Path, slug: str, name: str) -> pathlib.Path | None:
    for kind in _KINDS:
        path = root / kind / slug / name
        if path.is_file():
            return path
    return None


def unsung_of(root: pathlib.Path, slug: str) -> set[int]:
    path = _song_file(root, slug, "unsung.json")
    return set(json.loads(path.read_text(encoding="utf-8"))["unsung"]) if path else set()


def truth_of(root: pathlib.Path, slug: str) -> dict[str, Any]:
    path = _song_file(root, slug, "truth-lines.json")
    return json.loads(path.read_text(encoding="utf-8")) if path else {}


def reclock_of(truth: Mapping[str, Any]) -> dict[int, float]:
    """Each line's audio-grounded shift: one for the whole sheet, or one per span of lines. None for a record
    marked `in_file`, whose starts already hold the shift: subtracting it again counts it twice."""
    clock = truth.get("reclocked") or {}
    if clock.get("in_file"):
        return {}
    lines = range(len(truth.get("lines") or []))
    if "spans" not in clock:
        return {i: float(clock.get("shift_sec", 0.0)) for i in lines}
    shift: dict[int, float] = {}
    for span in clock["spans"]:
        for i in (i for i in lines if span["lines"][0] <= i <= span["lines"][1]):
            if i in shift:
                raise ValueError(f"line {i} is in two re-clocked spans")
            shift[i] = float(span["shift_sec"])
    return shift


def _wrong(errs: Sequence[float], lines: int) -> bool:
    return max(errs, default=0.0) > GROSS_SEC or (
        lines > 0 and sum(e > OFF_SEC for e in errs) / lines > OFF_SHARE
    )


def classify(
    row: Mapping[str, Any],
    unsung: set[int],
    shift: Mapping[int, float] | None = None,
    truth: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """One song's class and counts. `shift[i]` is subtracted from line i's error (the truth moved by it).
    A truth sheet for another cut (`another_cut`) is `no-truth` unless its audio-grounded lines show it
    wrong: any one past `GROSS_SEC`, or the share rule on at least `MIN_AUDIO_LINES` of them."""
    cut = (truth or {}).get("another_cut")
    shift = {} if cut is not None else (shift or {})  # the cut branch rebuilds the published time from raw
    errs = {
        int(e[0]): (e[1] - shift.get(int(e[0]), 0.0) if e[1] is not None else None)
        for e in row["line_errors"]
    }
    sung = [i for i in range(int(row["truth_lines"])) if i not in unsung]
    placed = [abs(e) for i in sung if (e := errs.get(i)) is not None]
    missing = len(sung) - len(placed)
    shows = row["outcome"] in ("published", "line-sync")
    if cut is not None:  # scored only against the audio, on the lines it grounds
        starts = [ln["start"] for ln in (truth or {}).get("lines") or []]
        audio = {int(i): t for i, t in cut.get("audio_lines", {}).items() if int(i) not in unsung}
        placed = [abs(starts[i] + e - t) for i, t in audio.items() if (e := errs.get(i)) is not None]
        sung, missing = list(audio), len(audio) - len(placed)
    off = sum(e > OFF_SEC for e in placed)
    if not shows:
        cls = "no-timing"
    elif cut is not None:
        gross = max(placed, default=0.0) > GROSS_SEC  # one grounded line is decisive, however few there are
        cls = "wrong" if gross or (len(sung) >= MIN_AUDIO_LINES and _wrong(placed, len(sung))) else "no-truth"
    elif _wrong(placed, len(sung)):
        cls = "wrong"
    elif missing:
        cls = "missing"
    else:
        cls = "ok"
    worst = round(max(placed, default=0.0), 2)
    over5 = sum(e > GROSS_SEC for e in placed)
    return {
        "song": row["song"],
        "outcome": row["outcome"],
        "class": cls,
        "lines": len(sung),
        "missing": missing,
        "over2": off,
        "over5": over5,
        "worst": worst,
    }


def tally(scored: Sequence[Mapping[str, Any]]) -> dict[str, int]:
    return {cls: sum(s["class"] == cls for s in scored) for cls in CLASSES}


def main(argv: Sequence[str]) -> int:
    args = [a for a in argv if a != "--reclocked"]
    out = None
    if "--json" in args:
        k = args.index("--json")
        out, args = args[k + 1], args[:k] + args[k + 2 :]
    root, mode, runs = pathlib.Path(args[0]), args[1], args[2:]
    scored = []
    for run in runs:
        for line in (pathlib.Path(run) / "rows.jsonl").open(encoding="utf-8"):
            row = json.loads(line)
            if row["mode"] == mode:
                truth = truth_of(root, row["song"])
                shift = reclock_of(truth) if "--reclocked" in argv else None
                scored.append(classify(row, unsung_of(root, row["song"]), shift, truth))
    scored.sort(key=lambda s: s["song"])
    for s in scored:
        print(
            f"{s['song'][:28]:28} {s['outcome'][:10]:10} {s['lines']:5} {s['over2']:4} {s['over5']:4} "
            f"{s['missing']:4} {s['worst']:7.2f}  {s['class']}"
        )
    counts = tally(scored)
    split = ", ".join(f"{k} {v}" for k, v in counts.items())
    no_truth = f"+{counts['no-truth']} with no trustworthy truth (sheet for another cut)"
    print(f"\nwrecked (wrong timing) {counts['wrong']}/{len(scored)}, {no_truth}; {split}")
    if out:
        pathlib.Path(out).write_text(json.dumps({"mode": mode, "songs": scored, "classes": counts}, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
