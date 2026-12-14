#!/usr/bin/env python
"""The W11 readings of a `rows.jsonl`, per mode and pooled: word onset |error| median and p90, the share
within 40 ms (the onset band) and 100 ms, line-start gross (> 2 s), and seconds per case. Over EVERY paired
word the document publishes (`errors` + `unaligned_errors`), so an arm timing more words is not read as worse.
Accuracy-excluded songs (`corpus-truth.json`) are left out, as the summary does.

    python3 qwen_metrics.py <rows.jsonl> [<rows.jsonl> ...]
    python3 qwen_metrics.py --json <out.json> <label>=<rows.jsonl> [...]
"""

from __future__ import annotations

import json
import statistics
import sys
from collections import defaultdict


def paired(row: dict) -> list[float]:
    """Every paired word's signed onset error: aligned and not."""
    return row["words"]["errors"] + row["words"]["unaligned_errors"]


def pct(values: list[float], q: float) -> float:
    s = sorted(values)
    return s[min(len(s) - 1, int(round(q * (len(s) - 1))))]


def readings(path: str) -> dict[str, dict[str, float]]:
    """The same numbers as `read` prints, per mode, as a JSON-able dict (results/w11-qwen-*.json)."""
    out: dict[str, dict[str, float]] = {}
    rows = [json.loads(line) for line in open(path, encoding="utf-8")]
    for mode in ("truth", "jit", "blind", "all"):
        rs = [r for r in rows if not r.get("accuracy_excluded") and mode in ("all", r["mode"])]
        words = [abs(e) for r in rs if r["words"] for e in paired(r)]
        lines = [abs(e[1]) for r in rs for e in r["line_errors"]]
        qwen = [r["qwen_seconds"] for r in rs if r.get("qwen_seconds") is not None]
        out[mode] = {
            "cases": len(rs),
            "words": len(words),
            "word_median_ms": round(statistics.median(words) * 1000, 1),
            "word_p90_ms": round(pct(words, 0.9) * 1000, 1),
            "word_pm40": round(100 * sum(w <= 0.04 for w in words) / len(words), 2),
            "word_pm100": round(100 * sum(w <= 0.1 for w in words) / len(words), 2),
            "lines": len(lines),
            "line_gross": sum(e > 2 for e in lines),
            "align_seconds_mean": round(statistics.mean([r["seconds"] for r in rs]), 1),
            "qwen_seconds_mean": round(statistics.mean(qwen), 1) if qwen else None,
        }
    return out


def read(path: str) -> None:
    rows = [json.loads(line) for line in open(path, encoding="utf-8")]
    by: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        if r.get("accuracy_excluded"):
            continue
        by[r["mode"]].append(r)
        by["all"].append(r)
    print(path)
    print(
        f"  {'mode':6} {'cases':>5} {'words':>6} {'med ms':>6} {'p90 ms':>6} {'<=40':>6} {'<=100':>6} "
        f"{'lines':>5} {'gross':>5} {'s/case':>6} {'qwen s':>6}"
    )
    for mode, rs in by.items():
        words = [abs(e) for r in rs if r["words"] for e in paired(r)]
        lines = [abs(e[1]) for r in rs for e in r["line_errors"]]
        secs = [r["seconds"] for r in rs if r.get("seconds") is not None]
        qwen = [r["qwen_seconds"] for r in rs if r.get("qwen_seconds") is not None]
        print(
            f"  {mode:6} {len(rs):>5} {len(words):>6} {statistics.median(words) * 1000:>6.0f} "
            f"{pct(words, 0.9) * 1000:>6.0f} {sum(w <= 0.04 for w in words) / len(words):>6.1%} "
            f"{sum(w <= 0.1 for w in words) / len(words):>6.1%} {len(lines):>5} "
            f"{sum(e > 2 for e in lines):>5} "
            f"{statistics.mean(secs) if secs else 0:>6.1f} {statistics.mean(qwen) if qwen else 0:>6.1f}"
        )


if __name__ == "__main__":
    if sys.argv[1] == "--json":  # --json OUT LABEL=ROWS ...
        arms = dict(a.split("=", 1) for a in sys.argv[3:])
        doc = {label: readings(rows) for label, rows in arms.items()}
        open(sys.argv[2], "w", encoding="utf-8").write(json.dumps(doc, indent=1) + "\n")
    else:
        for p in sys.argv[1:]:
            read(p)
