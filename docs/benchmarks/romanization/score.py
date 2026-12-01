#!/usr/bin/env python
"""The romanization accuracy bench (proposal 46, #1479): Encore's display reading against fan-written sheets.

    cd worker && python ../docs/benchmarks/romanization/score.py fetch     # once, needs the network
    cd worker && python ../docs/benchmarks/romanization/score.py score     # offline, prints the table

`pairs.json` pins each song to two LRCLIB sheet ids: a synced sheet in the native script, and an all-Latin
synced sheet of the same recording written by a fan. The sheets are fetched into
`$ENCORE_BENCH_ROOT/romanization` (default `~/encore-bench/romanization`), never into the repo: they are other
people's lyrics.

The unit is a segment (`score_pair`), EXACT when Encore's reading and the fan's words agree after
`normalize`. A pair whose lines do not hold the same words (an English version, a different cut) is excluded
by `RULE`, not by eye. The method and the latest results are in this directory's README.
"""

from __future__ import annotations

import argparse
import difflib
import functools
import json
import os
import re
import statistics
import sys
import time
import urllib.request
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

HERE = Path(__file__).resolve().parent
PAIRS = HERE / "pairs.json"
TOLERANCE_S = 0.6
#: A pair is excluded when the median similarity of its paired lines is under this, or it pairs fewer lines
#: than `MIN_LINES`: the two sheets are then not the same words at the same times.
MIN_SIMILARITY = 0.5
MIN_LINES = 10
RULE = f"median paired-line similarity >= {MIN_SIMILARITY} and >= {MIN_LINES} paired lines"
_STAMP = re.compile(r"^\[(\d+):(\d+(?:\.\d+)?)\](.*)$")
_NATIVE = re.compile(r"[぀-ヿ㐀-鿿가-힯]")
_TOKEN = re.compile(r"[a-z]+")
_BRACKETED = re.compile(r"[(（\[【][^)）\]】]*[)）\]】]")
_SPACES = re.compile(r"\s+")
#: A sheet's credit or metadata line: `作詞: …`, `Composer：…`. Sung lyrics carry no colon.
_CREDIT = re.compile(r"[:：]")
#: Japanese spellings fans and Hepburn variants write interchangeably: っち as tch or cch, づ as dzu or zu,
#: long vowels, and the particles は/を/へ written by sound or by kana.
_JA_LONG = (
    ("tch", "cch"),
    ("dz", "z"),
    ("ou", "o"),
    ("oo", "o"),
    ("uu", "u"),
    ("aa", "a"),
    ("ii", "i"),
    ("ee", "e"),
)
_JA_PARTICLES = {"ha": "wa", "wo": "o", "he": "e"}


def cache_dir() -> Path:
    return Path(os.environ.get("ENCORE_BENCH_ROOT") or Path.home() / "encore-bench") / "romanization"


def load_pairs() -> list[dict[str, object]]:
    return json.loads(PAIRS.read_text(encoding="utf-8"))["pairs"]


def sheet_lines(synced: str) -> list[tuple[float, str]]:
    """`[mm:ss.xx] text` lines, timed, without empty ones. A second line on the same timestamp is a
    translation riding under the lyric (#1582), so only the first line at each timestamp is kept."""
    out: list[tuple[float, str]] = []
    for raw in synced.splitlines():
        m = _STAMP.match(raw.strip())
        at = int(m[1]) * 60 + float(m[2]) if m else None
        if m and m[3].strip() and not (out and out[-1][0] == at):
            out.append((at, m[3].strip()))
    return out


def normalize(text: str, language: str) -> str:
    """Letters only, lowercased, word boundaries dropped; Japanese long vowels and particles folded."""
    tokens = _TOKEN.findall(text.lower())
    if language == "ja":
        tokens = [_JA_PARTICLES.get(t, t) for t in tokens]
        joined = "".join(tokens)
        for long, short in _JA_LONG:
            joined = joined.replace(long, short)
        return joined
    return "".join(tokens)


@dataclass(frozen=True)
class Line:
    native: str
    fan: str
    ours: str
    exact: bool
    similarity: float


def _sung(text: str) -> str:
    """The sung words: bracketed ad-libs and speaker tags (`(hey)`, `[Daesung]`) dropped, on both sides."""
    return _SPACES.sub(" ", _BRACKETED.sub(" ", text)).strip()


def score_pair(
    native: Sequence[tuple[float, str]],
    fan: Sequence[tuple[float, str]],
    language: str,
    read: Callable[[str], str | None],
) -> list[Line]:
    """One `Line` per SEGMENT: the native lines between two starts both sheets share (within `TOLERANCE_S`),
    against the fan lines in the same span, each side joined. The two sheets rarely break a verse at the same
    places, and a segment is the smallest span both agree on. Credit lines (`作詞: …`) are skipped."""
    native = [(at, _sung(text)) for at, text in native if not _CREDIT.search(text)]
    fan = [(at, _sung(text)) for at, text in fan]
    shared = [at for at, _ in native if any(abs(at - f) <= TOLERANCE_S for f, _ in fan)]
    out = []
    for start, end in zip(shared, [*shared[1:], float("inf")], strict=True):
        ours_text = " ".join(t for at, t in native if start <= at < end and t)
        fan_text = " ".join(t for at, t in fan if start - TOLERANCE_S <= at < end - TOLERANCE_S and t)
        if not _NATIVE.search(ours_text) or not fan_text:
            continue
        ours = read(ours_text) or ""
        a, b = normalize(ours, language), normalize(fan_text, language)
        similarity = difflib.SequenceMatcher(None, a, b).ratio()
        out.append(Line(ours_text, fan_text, ours, a == b and bool(a), similarity))
    return out


def excluded(lines: Sequence[Line]) -> str | None:
    """Why a pair is out of the score, by `RULE`, or None."""
    if len(lines) < MIN_LINES:
        return f"{len(lines)} paired lines"
    median = statistics.median(line.similarity for line in lines)
    return f"median similarity {median:.2f}" if median < MIN_SIMILARITY else None


def fetch() -> int:
    """Download every pinned sheet that is not cached yet, at about one request a second."""
    target = cache_dir()
    target.mkdir(parents=True, exist_ok=True)
    agent = {"User-Agent": "encore-romanization-bench (https://github.com/OnlyOneByte/Encore)"}
    for pair in load_pairs():
        for key in ("native", "fan"):
            sheet_id = pair[key]
            path = target / f"{sheet_id}.json"
            if path.is_file():
                continue
            url = f"https://lrclib.net/api/get/{sheet_id}"
            with urllib.request.urlopen(urllib.request.Request(url, headers=agent), timeout=30) as response:
                path.write_bytes(response.read())
            print(f"fetched {sheet_id} ({pair['title']}, {key})", flush=True)
            time.sleep(1)
    return 0


def score(misses: int) -> int:
    """Print each song's paired and exact lines and each language's total, from the cache only."""
    from encore_worker.domain.lyrics import romanize  # noqa: PLC0415 - the worker's own reading

    totals: dict[str, list[int]] = {}
    shown: dict[str, list[Line]] = {}
    for pair in load_pairs():
        language = str(pair["language"])
        sheets = []
        for key in ("native", "fan"):
            path = cache_dir() / f"{pair[key]}.json"
            if not path.is_file():
                print(f"missing {path}: run `score.py fetch` first", file=sys.stderr)
                return 2
            sheets.append(sheet_lines(json.loads(path.read_text(encoding="utf-8")).get("syncedLyrics") or ""))
        show = romanize.build_romanizer(language)
        read = functools.partial(romanize.romanization_of, romanizer=show)
        lines = score_pair(sheets[0], sheets[1], language, read)
        why = excluded(lines)
        exact = sum(line.exact for line in lines)
        state = f"EXCLUDED ({why})" if why else f"{exact}/{len(lines)}"
        print(f"{language}  {pair['title']}: {state}")
        if not why:
            total = totals.setdefault(language, [0, 0])
            total[0] += exact
            total[1] += len(lines)
            shown.setdefault(language, []).extend(line for line in lines if not line.exact)
    for language, (exact, paired) in sorted(totals.items()):
        print(f"{language}  ALL: {exact}/{paired} exact ({100 * exact / paired:.1f}%)")
    for language, lines in sorted(shown.items()):
        for line in sorted(lines, key=lambda line: -line.similarity)[:misses]:
            print(f"  miss {language}: ours {line.ours!r} | fan {line.fan!r}")
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("fetch", help="download the pinned sheets into the bench cache")
    scored = sub.add_parser("score", help="score the cached sheets")
    scored.add_argument("--misses", type=int, default=0, help="print this many near-miss lines per language")
    args = parser.parse_args(argv)
    return fetch() if args.command == "fetch" else score(args.misses)


if __name__ == "__main__":
    sys.exit(main())
