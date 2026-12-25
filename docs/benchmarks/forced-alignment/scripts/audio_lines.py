"""Audio-grounded line starts for a truth sheet, from a Whisper transcript of the vocal stem alone.

    uv run python docs/benchmarks/forced-alignment/scripts/audio_lines.py SONG_DIR LANG [--model base]
        [--write WHY]

A line is grounded when its first `N` words are unique in the sheet AND said exactly once in the transcript,
each of those words heard at probability `PROB` or more. Encore's output is never read. `--write` marks the
sheet `another_cut` with these lines, which `wreck_score.py` scores against. LOG.md, "Three wrecks were
truth sheets for another cut".
"""

from __future__ import annotations

import argparse
import collections
import difflib
import json
import re
from collections.abc import Sequence
from pathlib import Path

#: Words a line opens with, and the least probability any of them may be heard at.
N, PROB = 3, 0.5
#: A CJK character is a word on its own; elsewhere a run of letters, with one inner apostrophe.
TOKEN = re.compile(r"[\u3400-\u9fff]|[^\W\d_]+(?:'[^\W\d_]+)?", re.UNICODE)


def tokens(text: str) -> list[str]:
    return [t.lower() for t in TOKEN.findall(text)]


def grounded(
    sheet: Sequence[str], words: Sequence[tuple[str, float, float]], n: int = N, prob: float = PROB
) -> dict[int, float]:
    """{line index: heard start} from `words` as (text, start, probability), in transcript order."""
    heard = [(t, start, p) for text, start, p in words for t in tokens(text)]
    said: dict[tuple[str, ...], list[tuple[float, float]]] = collections.defaultdict(list)
    for j in range(len(heard) - n + 1):
        run = heard[j : j + n]
        said[tuple(h[0] for h in run)].append((run[0][1], min(h[2] for h in run)))
    opens = [tuple(tokens(line)[:n]) for line in sheet]
    count = collections.Counter(opens)
    out = {}
    for i, key in enumerate(opens):
        hits = said.get(key, [])
        if len(key) == n and count[key] == 1 and len(hits) == 1 and hits[0][1] >= prob:
            out[i] = round(hits[0][0], 3)
    return out


#: Letters of a line's opening compared with a segment's, and the least difflib ratio that pairs them.
HEAD, MIN_RATIO = 6, 0.67


def in_order(
    sheet: Sequence[str], segments: Sequence[tuple[str, float]], head: int = HEAD, least: float = MIN_RATIO
) -> dict[int, float]:
    """{line index: segment start} from `segments` as (text, start of its first word), for a transcript with
    segment times only: the max-weight pairing that keeps both orders, a pair being a line and a segment
    whose first `head` letters agree at `least`. A line whose opening another line shares, or that more than
    one segment matches, pairs with nothing."""

    def opening(text: str) -> str:
        return "".join(tokens(text))[:head]

    heads = [opening(line) for line in sheet]
    ratio = [[difflib.SequenceMatcher(None, h, opening(s)).ratio() for s, _ in segments] for h in heads]
    for i, row in enumerate(ratio):
        if heads.count(heads[i]) > 1 or sum(x >= least for x in row) > 1:
            ratio[i] = [0.0] * len(row)
    n, m = len(sheet), len(segments)
    best = [[0.0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            take = ratio[i][j] + best[i + 1][j + 1] if ratio[i][j] >= least else 0.0
            best[i][j] = max(take, best[i + 1][j], best[i][j + 1])
    out, i, j = {}, 0, 0
    while i < n and j < m:
        if ratio[i][j] >= least and best[i][j] == ratio[i][j] + best[i + 1][j + 1]:
            out[i] = round(segments[j][1], 3)
            i, j = i + 1, j + 1
        elif best[i][j] == best[i + 1][j]:
            i += 1
        else:
            j += 1
    return out


def main(argv: list[str] | None = None) -> int:
    from faster_whisper import WhisperModel  # bench only: the worker never imports this script

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("song_dir", type=Path)
    parser.add_argument("language")
    parser.add_argument("--model", default="base")
    parser.add_argument("--write", metavar="WHY", help="mark the sheet another_cut with these lines")
    args = parser.parse_args(argv)
    path = args.song_dir / "truth-lines.json"
    truth = json.loads(path.read_text(encoding="utf-8"))
    model = WhisperModel(args.model, device="cpu", compute_type="int8")
    segments, _ = model.transcribe(
        str(args.song_dir / "mix" / "vocals.wav"),
        language=args.language,
        word_timestamps=True,
        condition_on_previous_text=False,
    )
    words = [(w.word, w.start, w.probability) for s in segments for w in s.words or []]
    lines = grounded([str(line["text"]) for line in truth["lines"]], words)
    print(f"{args.song_dir.name}: {len(lines)} of {len(truth['lines'])} lines grounded ({args.model})")
    if args.write:
        source = f"faster-whisper {args.model}, audio_lines.py (N={N}, p>={PROB})"
        truth["another_cut"] = {"why": args.write, "source": source, "audio_lines": lines}
        path.write_text(json.dumps(truth, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
