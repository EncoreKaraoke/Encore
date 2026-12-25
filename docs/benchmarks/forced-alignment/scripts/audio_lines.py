"""Audio-grounded line starts for a truth sheet, from a Whisper transcript of the vocal stem alone.

    uv run python docs/benchmarks/forced-alignment/scripts/audio_lines.py SONG_DIR LANG [--model base]
        [--write WHY]

A line is grounded when its first `N` words occur nowhere else in the sheet AND are said exactly once in the
transcript,
each of those words heard at probability `PROB` or more. Encore's output is never read. `--write` marks the
sheet `another_cut` with these lines, which `wreck_score.py` scores against. LOG.md, "Three wrecks were
truth sheets for another cut".
"""

from __future__ import annotations

import argparse
import collections
import json
import re
from collections.abc import Sequence
from pathlib import Path

#: Words a line opens with, and the least probability any of them may be heard at.
N, PROB = 3, 0.5
#: Scripts written without spaces: each character is a token on its own.
NO_SPACE = "\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f"
TOKEN = re.compile(rf"[{NO_SPACE}]|[^\W\d_{NO_SPACE}]+(?:'[^\W\d_{NO_SPACE}]+)?", re.UNICODE)
#: A kana or Thai character is a syllable, not a word as a Han character is, so a line opening with one
#: is grounded on this many tokens instead of `N`.
SYLLABIC, N_SYLLABIC = re.compile("[\u3040-\u30ff\u0e00-\u0e7f]"), 4


def tokens(text: str) -> list[str]:
    return [t.lower() for t in TOKEN.findall(text)]


def grounded(
    sheet: Sequence[str], words: Sequence[tuple[str, float, float]], n: int = N, prob: float = PROB
) -> dict[int, float]:
    """{line index: heard start} from `words` as (text, start, probability), in transcript order. The
    opening must occur nowhere else in the sheet, inside a line included: sung inside another line, it would
    be heard as this line's start."""
    heard = [(t, start, p) for text, start, p in words for t in tokens(text)]
    lines = [tokens(line) for line in sheet]
    widths = [N_SYLLABIC if any(SYLLABIC.match(t) for t in toks[:n]) else n for toks in lines]
    said: dict[tuple[str, ...], list[tuple[float, float]]] = collections.defaultdict(list)
    count: collections.Counter[tuple[str, ...]] = collections.Counter()
    for w in set(widths):
        for j in range(len(heard) - w + 1):
            run = heard[j : j + w]
            said[tuple(h[0] for h in run)].append((run[0][1], min(h[2] for h in run)))
        count.update(tuple(toks[j : j + w]) for toks in lines for j in range(len(toks) - w + 1))
    out = {}
    for i, (toks, w) in enumerate(zip(lines, widths, strict=True)):
        key = tuple(toks[:w])
        hits = said.get(key, [])
        if len(key) == w and count[key] == 1 and len(hits) == 1 and hits[0][1] >= prob:
            out[i] = round(hits[0][0], 3)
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
