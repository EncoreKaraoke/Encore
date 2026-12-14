#!/usr/bin/env python
"""Qwen3-ForcedAligner as a RE-TIMING arm over the shipped pipeline (LOG.md, "W11: Qwen3-ForcedAligner re-times the
accepted words"). Bench-only: nothing here reaches the worker.

Arm A is `e2e.py` unchanged. Arm B keeps everything A decided — which text, which lines, the gates, the line-sync
rung — and replaces only the word times of a word-timed published document with Qwen's. Qwen needs
transformers 4.57 and the worker 5.x, so the arm is three steps in two environments:

    # 1. worker env: arm A, plus every case's (song, claims, published doc) and the Qwen request
    .venv/bin/python ../docs/benchmarks/forced-alignment/scripts/qwen_arm.py export -- --level run_align --tag A
    # 2. Qwen env: align the request (qwen_align.py)
    python qwen_align.py <run>/qwen-request.json <run>/qwen-<model>.json --model <id>
    # 3. worker env: re-score the same cases with Qwen's word times -> <run>/<arm>/rows.jsonl
    .venv/bin/python ../docs/benchmarks/forced-alignment/scripts/qwen_arm.py rescore <run> qwen-<model>.json B

CHUNKING (`QWEN_WINDOW`, or `request <run> <window> <name>`). Qwen aligns at most 5 minutes. Windows are cut at
A's own published line boundaries: consecutive lines are grouped while the window (first line start - 1 s .. last
line end + 1 s) stays within `window` s (capped at 290), each window is aligned alone and its times are offset
back. `window` 0 is one line per window (the default: W11 measured a whole sung song in one window collapsing);
`window` 290 on a song of 290 s or less is one chunk, the whole stem from 0. A's line boundaries are the arm's
premise anyway (B keeps A's lines).

MAPPING. Qwen tokenises English by whitespace and drops every character but letters, digits and "'", so each
published word is one Qwen token or none (`clean`). A word with no token keeps A's time and A's `aligned` flag.
A re-timed word is published `aligned=True` (Qwen timed it against the audio); the line's start and end become its
first and last word's, as `as_doc` publishes them.
"""

from __future__ import annotations

import dataclasses
import json
import os
import pickle
import sys
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

#: Qwen's limit is 300 s; 10 s of headroom for the 1 s pads and the processor's own rounding.
CHUNK_SEC = 290.0
PAD_SEC = 1.0
QWEN_LANGUAGE = {"en": "English", "zh": "Chinese", "ja": "Japanese", "ko": "Korean"}


def clean(word: str) -> str:
    """Qwen's `clean_token`: letters, digits and the apostrophe."""
    return "".join(ch for ch in word if ch == "'" or unicodedata.category(ch)[0] in "LN")


def _duration(path: Path) -> float:
    import soundfile  # noqa: PLC0415 - the worker image has it; only export needs it

    return float(soundfile.info(str(path)).duration)


def chunks_of(doc: list, duration: float, window: float = CHUNK_SEC) -> list[dict]:
    """The Qwen windows for one published document: [(t0, t1, [(line, word, token)])]. `window` 0 is one line per
    window (`QWEN_WINDOW`, LOG.md W11: a whole sung song in one window collapses)."""
    timed = [(i, line) for i, line in enumerate(doc) if line.words]
    if not timed:
        return []
    tokens = lambda i, line: [(i, k, clean(w.text)) for k, w in enumerate(line.words) if clean(w.text)]  # noqa: E731
    if window >= CHUNK_SEC and duration <= CHUNK_SEC:
        words = [t for i, line in timed for t in tokens(i, line)]
        return [{"t0": 0.0, "t1": duration, "words": words}] if words else []
    out: list[dict] = []
    group: list = []
    for i, line in timed:
        start = max(0.0, (group[0][1].start if group else line.start) - PAD_SEC)
        if group and min(duration, line.end + PAD_SEC) - start > min(window, CHUNK_SEC):
            out.append(_window(group, duration, tokens))
            group = []
        group.append((i, line))
    out.append(_window(group, duration, tokens))
    return [c for c in out if c["words"]]


def _window(group: list, duration: float, tokens) -> dict:  # noqa: ANN001
    t0 = max(0.0, group[0][1].start - PAD_SEC)
    t1 = min(duration, group[-1][1].end + PAD_SEC)
    return {"t0": t0, "t1": t1, "words": [t for i, line in group for t in tokens(i, line)]}


def export(argv: list[str]) -> int:
    import e2e  # noqa: PLC0415
    import e2e_lib as lib  # noqa: PLC0415

    captured: list[dict] = []
    original = lib.row_of

    def row_of(**kwargs):  # noqa: ANN003, ANN202
        row = original(**kwargs)
        captured.append({**kwargs, "row": row})
        return row

    lib.row_of = row_of
    # A bench root holding only the Jamendo set: `discover` reads every YouTube song's truth eagerly, so a song
    # whose truth is absent lists with none (it is never selected: `--songs jamendo`).
    load = lib.load_truth_lines
    lib.load_truth_lines = lambda path: load(path) if path.is_file() else ()
    code = e2e.main(argv)
    if code != 0:
        return code
    tag = argv[argv.index("--tag") + 1]
    run = lib.bench_root() / "_runs" / tag
    with open(run / "cases.pkl", "wb") as f:
        pickle.dump(captured, f)
    return write_request(run, float(os.environ.get("QWEN_WINDOW", "0")), "qwen-request.json")


def write_request(run: Path, window: float, name: str) -> int:
    """The Qwen request for every word-timed published case of `run`, at `window` seconds (0: one line each)."""
    import e2e_lib as lib  # noqa: PLC0415

    with open(run / "cases.pkl", "rb") as f:
        captured = pickle.load(f)  # noqa: S301 - our own file, written by `export`
    request = []
    for n, case in enumerate(captured):
        song = case["song"]
        if case["outcome"] != lib.PUBLISHED or not any(line.words for line in case["doc"]):
            continue
        language = lib.nonlatin_language_of(song.slug) or "en"
        chunks = chunks_of(list(case["doc"]), _duration(song.vocals), window)
        request.append(
            {
                "case": n,
                "song": song.slug,
                "vocals": str(song.vocals),
                "language": QWEN_LANGUAGE[language],
                "chunks": chunks,
            }
        )
    (run / name).write_text(json.dumps(request), encoding="utf-8")
    print(f"cases: {len(captured)}, qwen requests: {len(request)}, window {window} s -> {run / name}")
    return 0


def rescore(run: Path, response_name: str, arm: str) -> int:
    import e2e_lib as lib  # noqa: PLC0415

    with open(run / "cases.pkl", "rb") as f:
        captured = pickle.load(f)  # noqa: S301 - our own file, written by `export` above
    response = json.loads((run / response_name).read_text(encoding="utf-8"))
    timed = {int(r["case"]): {(w[0], w[1]): (w[2], w[3]) for w in r["words"]} for r in response["cases"]}
    out = run / arm
    out.mkdir(exist_ok=True)
    with open(out / "rows.jsonl", "w", encoding="utf-8") as f:
        for n, case in enumerate(captured):
            doc = list(case["doc"])
            times = timed.get(n)
            if times is not None:
                doc = [_retimed(i, line, times) for i, line in enumerate(doc)]
            args = {k: case[k] for k in ("song", "mode", "variant", "claims", "outcome")}
            extra = dict(case.get("extra") or {})
            extra["qwen_seconds"] = response["seconds"].get(str(n)) if times is not None else None
            row = lib.row_of(**args, doc=doc, extra=extra)
            f.write(json.dumps(row) + "\n")
    print(f"rows: {out / 'rows.jsonl'}")
    return 0


def _retimed(i: int, line, times: dict):  # noqa: ANN001, ANN202
    if not line.words:
        return line
    words = []
    for k, w in enumerate(line.words):
        hit = times.get((i, k))
        words.append(w if hit is None else dataclasses.replace(w, start=hit[0], end=hit[1], aligned=True))
    return dataclasses.replace(line, start=words[0].start, end=words[-1].end, words=tuple(words))


if __name__ == "__main__":
    if sys.argv[1] == "export":
        sys.exit(export(sys.argv[3:] if sys.argv[2] == "--" else sys.argv[2:]))
    if sys.argv[1] == "request":
        sys.exit(write_request(Path(sys.argv[2]), float(sys.argv[3]), sys.argv[4]))
    sys.exit(rescore(Path(sys.argv[2]), sys.argv[3], sys.argv[4]))
