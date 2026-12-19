#!/usr/bin/env python
"""Overlapping vocals: decode the #5819 arms with the shipped aligner and write `overlap.py`'s predictions.

    cd worker && uv run python ../docs/benchmarks/forced-alignment/scripts/overlap_decode.py \\
        --voices --out <dir>            # every AMLL song with truth-voices.json (amll.py), by agent
    cd worker && uv run python ../docs/benchmarks/forced-alignment/scripts/overlap_decode.py \\
        --round2 --out <dir>            # <bench>/overlap/<song>/{vocals.wav, lines.txt}

Arms over the song's one vocals emission matrix: `P0` (today's single path over every line), `P2s` (lead
lines only, `<star>` absorbing the rest; decides concurrency) and, with `--voices`, `PV` (one starred path
per agent). `--backing`: round 2's arms on AMLL sheets, each lead with its `x-bg` text in brackets.
Only timings are written. Method: README.md and LOG.md, "Overlapping vocals".
"""

from __future__ import annotations

import argparse
import functools
import json
import pathlib
import re
import sys
from collections.abc import Callable, Sequence
from typing import Any

HERE = pathlib.Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import e2e_lib as lib  # noqa: E402 - after the path setup above

Spans = dict[str, list[float] | None]
Decode = Callable[[Sequence[str], bool], list[Any]]


def tok_groups(text: str) -> list[tuple[str, int | None]]:
    """Each whitespace token of a line and the parenthesised group it sits in (None = the lead's words)."""
    out: list[tuple[str, int | None]] = []
    group, inside = -1, False
    for token in text.split():
        if token.startswith("("):
            group += 1
            inside = True
        out.append((token, group if inside else None))
        if ")" in token:
            inside = False
    return out


def strip_backing(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\([^)]*\)", " ", text)).strip()


def _has_letters(text: str) -> bool:
    return any(ch.isalpha() for ch in text)


def _span(line: Any) -> list[float] | None:
    return None if line is None else [round(line.start, 3), round(line.end, 3)]


def round2_arms(texts: Sequence[str], decode: Decode) -> dict[str, dict[str, Spans]]:
    """`P0` backing and lead spans out of one path over whole lines, and the starred lead-only `P2s` path.

    A backing group's span is its own words' extent inside the P0 line; a line written wholly in brackets
    (an echo line) is one backing span `L<i>.0`.
    """
    p0 = decode(texts, False)
    backing: Spans = {}
    lead: Spans = {}
    for index, (text, line) in enumerate(zip(texts, p0, strict=True)):
        if line is None:
            continue
        if text.startswith("(") and text.rstrip().endswith(")") and text.count("(") == 1:
            backing[f"L{index}.0"] = _span(line)
            continue
        groups = [g for token, g in tok_groups(text) if _has_letters(token)]
        words = list(line.words)
        if len(words) != len(groups):
            continue  # a token the decoder split or merged: no span claimed rather than a wrong one
        lead_words = [w for w, g in zip(words, groups, strict=True) if g is None]
        if lead_words:
            lead[str(index)] = [round(lead_words[0].start, 3), round(lead_words[-1].end, 3)]
        for k in sorted({g for g in groups if g is not None}):
            own = [w for w, g in zip(words, groups, strict=True) if g == k]
            backing[f"L{index}.{k}"] = [round(own[0].start, 3), round(own[-1].end, 3)]
    lead_index = [i for i, text in enumerate(texts) if _has_letters(strip_backing(text))]
    starred = decode([strip_backing(texts[i]) for i in lead_index], True)
    return {
        "backing": {"P0": backing},
        "leads": {
            "P0": lead,
            "P2s": {str(i): _span(line) for i, line in zip(lead_index, starred, strict=True)},
        },
    }


def voice_arms(texts: Sequence[str], agents: Sequence[str], decode: Decode) -> dict[str, dict[str, Spans]]:
    """`P0` over every line, and `PV`: each agent's lines as their own starred path."""
    p0 = decode(texts, False)
    pv: Spans = {}
    for agent in sorted(set(agents)):
        mine = [i for i, a in enumerate(agents) if a == agent]
        for i, line in zip(mine, decode([texts[i] for i in mine], True), strict=True):
            pv[str(i)] = _span(line)
    return {"backing": {}, "leads": {"P0": {str(i): _span(line) for i, line in enumerate(p0)}, "PV": pv}}


def with_backing(texts: Sequence[str], spans: Sequence[tuple[int, str]]) -> list[str]:
    """Each lead line with its `x-bg` spans appended in brackets, in order: the sheet shape round 2 decodes."""
    out = list(texts)
    for line, text in spans:
        words = text.replace("(", " ").replace(")", " ").split()
        if words:
            out[line] = f"{out[line]} ({' '.join(words)})"
    return out


def main(argv: list[str] | None = None) -> int:  # pragma: no cover - needs the models and the bench audio
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    which = parser.add_mutually_exclusive_group(required=True)
    which.add_argument("--voices", action="store_true")
    which.add_argument("--round2", action="store_true")
    which.add_argument("--backing", action="store_true")
    parser.add_argument("--out", type=pathlib.Path, required=True)
    parser.add_argument("--songs", default=None, help="comma-separated slugs")
    args = parser.parse_args(argv)

    import e2e  # noqa: PLC0415 - loads torch

    from encore_worker.adapters.ml import forced_align_decoder, starred  # noqa: PLC0415
    from encore_worker.domain.lyrics import units  # noqa: PLC0415
    from encore_worker.domain.lyrics.generate import generate  # noqa: PLC0415
    from encore_worker.host.config import Config  # noqa: PLC0415

    root = lib.bench_root()
    config = Config.from_env()
    device = "cpu"
    chosen = set(args.songs.split(",")) if args.songs else None
    args.out.mkdir(parents=True, exist_ok=True)

    def run(slug: str, vocals: pathlib.Path, language: str, arms: Callable[[Decode], dict[str, Any]]) -> None:
        # The bundle the lane ships for THIS language, and a cache keyed on it (line_gate.model_name).
        model = e2e.nonlatin_routes(config).get(language) or e2e.default_model(language, device)
        store = lib.EmissionStore(root / "_emissions", model=model, emitter=e2e.emitter_fingerprint(config))
        aligner = e2e.BenchAligner(
            device=device, model=None, nonlatin_routes=e2e.nonlatin_routes(config), store=store
        )
        emissions = aligner.emissions(str(vocals), language)
        rules = units.rules_for(language, config.align_experiments)

        def decode(texts: Sequence[str], stars: bool) -> list[Any]:
            if not texts:
                return []
            matrix = starred(emissions) if stars else emissions
            made = generate(
                list(texts), matrix, decoder=forced_align_decoder, language=language, stars=stars, units=rules
            )
            by_index = {line.index: line for line in made.lines}
            return [by_index.get(i) for i in range(len(texts))]

        data = {"song": slug, **arms(decode)}
        (args.out / f"{slug}.json").write_text(
            json.dumps(data, indent=1, sort_keys=True) + "\n", encoding="utf-8"
        )
        print(f"{slug}: {', '.join(sorted(data['leads']))}", flush=True)

    if args.backing:
        import amll  # noqa: PLC0415

        for song in lib.discover(root, corpus=lib.NONLATIN_CORPUS):
            ttml = song.vocals.parent.parent / "lyrics.ttml"
            if (chosen and song.slug not in chosen) or song.missing_files() or not ttml.is_file():
                continue
            spans = amll.parse(ttml.read_text(encoding="utf-8")).backing
            if not spans:
                continue
            texts = with_backing([line.text for line in song.truth], [(b.line, b.text) for b in spans])
            language = lib.nonlatin_language_of(song.slug) or "en"
            run(song.slug, song.vocals, language, functools.partial(round2_arms, texts))
        return 0
    if args.voices:
        for song in lib.discover(root, corpus=lib.NONLATIN_CORPUS):
            voices_path = song.vocals.parent.parent / "truth-voices.json"
            if (chosen and song.slug not in chosen) or not voices_path.is_file() or song.missing_files():
                continue
            voices = json.loads(voices_path.read_text(encoding="utf-8"))
            agents = [line["agent"] for line in voices["lines"]]
            if len(set(agents)) < 2:
                continue  # one singer: nothing for a per-voice path to separate
            texts = [line.text for line in song.truth]
            language = lib.nonlatin_language_of(song.slug) or "en"
            run(song.slug, song.vocals, language, functools.partial(voice_arms, texts, agents))
        return 0
    for directory in sorted((root / "overlap").glob("*/lines.txt")):
        slug = directory.parent.name
        if chosen and slug not in chosen:
            continue
        texts = [t.strip() for t in directory.read_text(encoding="utf-8").splitlines() if t.strip()]
        run(slug, directory.parent / "vocals.wav", "en", functools.partial(round2_arms, texts))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
