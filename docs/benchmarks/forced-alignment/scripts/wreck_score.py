"""Wrecked songs from `e2e.py` rows, over sung lines: `wrong` timing shown (the only wreck), a `missing` line,
`no-timing` (a refusal or the ASR transcript), or `ok`. `--reclocked` subtracts a truth file's audio-grounded
shift, for runs made before it. LOG.md, "A compound claim map grades nothing high".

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
CLASSES = ("wrong", "missing", "no-timing", "ok")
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


def reclock_of(root: pathlib.Path, slug: str) -> float:
    path = _song_file(root, slug, "truth-lines.json")
    if path is None:
        return 0.0
    return float((json.loads(path.read_text(encoding="utf-8")).get("reclocked") or {}).get("shift_sec", 0.0))


def classify(row: Mapping[str, Any], unsung: set[int], shift: float = 0.0) -> dict[str, Any]:
    """One song's class and counts. `shift` is subtracted from every line error (the truth moved by it)."""
    errs = {int(e[0]): (e[1] - shift if e[1] is not None else None) for e in row["line_errors"]}
    sung = [i for i in range(int(row["truth_lines"])) if i not in unsung]
    placed = [abs(e) for i in sung if (e := errs.get(i)) is not None]
    missing = len(sung) - len(placed)
    off = sum(e > OFF_SEC for e in placed)
    shows = row["outcome"] in ("published", "line-sync")
    if not shows:
        cls = "no-timing"
    elif max(placed, default=0.0) > GROSS_SEC or (sung and off / len(sung) > OFF_SHARE):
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
                shift = reclock_of(root, row["song"]) if "--reclocked" in argv else 0.0
                scored.append(classify(row, unsung_of(root, row["song"]), shift))
    scored.sort(key=lambda s: s["song"])
    for s in scored:
        print(
            f"{s['song'][:28]:28} {s['outcome'][:10]:10} {s['lines']:5} {s['over2']:4} {s['over5']:4} "
            f"{s['missing']:4} {s['worst']:7.2f}  {s['class']}"
        )
    counts = tally(scored)
    split = ", ".join(f"{k} {v}" for k, v in counts.items())
    print(f"\nwrecked (wrong timing) {counts['wrong']}/{len(scored)}; {split}")
    if out:
        pathlib.Path(out).write_text(json.dumps({"mode": mode, "songs": scored, "classes": counts}, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
