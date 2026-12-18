#!/usr/bin/env python
"""Overlapping vocals: score backing, concurrency, per-voice onsets and the lead (#5819 phase 0).

    python3 docs/benchmarks/forced-alignment/scripts/overlap.py \\
        --truth docs/benchmarks/forced-alignment/overlap/truth.json \\
        --pred docs/benchmarks/forced-alignment/results/overlap-round2 [--gate]
    python3 .../overlap.py --voices <bench>/amll --pred <predictions dir>        # AMLL agents and x-bg

Pure JSON in, no audio or model; `overlap_decode.py` writes the predictions. Prints backing edge error
(human edges only), concurrency on all and on human-only labels, per-agent onsets and voice concurrency,
and the LEAD REGRESSION line (`--gate` exits 1 on any). File formats, method, round-2 numbers: README.md
and LOG.md, "Overlapping vocals".
"""

from __future__ import annotations

import argparse
import json
import pathlib
import statistics
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field

#: Edge sources a person set: Jam-ALT and JamendoLyrics annotations, authored captions, an AMLL TTML.
HUMAN = frozenset({"jamalt", "jamendo", "jamalt-edge", "captions", "ttml"})
#: Two spans are concurrent when they overlap by at least this much (the round-2 truth's own rule).
OVERLAP_SEC = 0.2
#: A lead arm regresses a song when its onset MAE is worse than the baseline's by more than this.
LEAD_TOLERANCE = 0.05
#: Which lead path decides concurrency for each backing arm. `None` = the arm is always concurrent (backing
#: drawn inside its host line). `P0@P2s` is the #5819 rule: today's backing times, the starred lead path.
PAIRS: dict[str, tuple[str, str | None]] = {
    "P0": ("P0", "P0"),
    "P0@P2s": ("P0", "P2s"),
    "P2": ("P2", "P2"),
    "P2s": ("P2s", "P2"),
    "H0": ("H0", "P0"),
    "INLINE": ("INLINE", None),
    "PV": ("PV", "PV"),
}

Span = tuple[float, float]


@dataclass(frozen=True, slots=True)
class Lead:
    line: int
    onset: float
    span: Span | None
    agent: str = ""


@dataclass(frozen=True, slots=True)
class Backing:
    id: str
    on: float | None
    off: float | None
    on_src: str | None
    off_src: str | None
    concurrent: bool | None

    @property
    def human_label(self) -> bool:
        """The concurrency label rests on human edges only (both edges are needed to label it)."""
        return self.on_src in HUMAN and self.off_src in HUMAN


@dataclass(frozen=True, slots=True)
class Song:
    name: str
    leads: tuple[Lead, ...]
    backing: tuple[Backing, ...]


def overlaps(a: Span, spans: Iterable[Span]) -> bool:
    return any(min(a[1], b[1]) - max(a[0], b[0]) >= OVERLAP_SEC for b in spans)


def _span(value: Sequence[float] | None) -> Span | None:
    return None if value is None else (float(value[0]), float(value[1]))


def load_round2(path: pathlib.Path) -> list[Song]:
    """The round-2 truth file: per song, lead lines (onset + span) and backing spans with edge sources."""
    data = json.loads(path.read_text(encoding="utf-8"))
    songs = []
    for name, song in data["songs"].items():
        leads = tuple(Lead(lead["line"], lead["onset"], _span(lead["span"])) for lead in song["leads"])
        backing = tuple(
            Backing(f"L{b['line']}.{b['k']}", b["on"], b["off"], b["on_src"], b["off_src"], b["concurrent"])
            for b in song["backing"]
        )
        songs.append(Song(name, leads, backing))
    return songs


def label(on: float | None, off: float | None, leads: Iterable[Lead]) -> bool | None:
    """Truth concurrency: both edges known and the span overlaps some lead span."""
    if on is None or off is None:
        return None
    return overlaps((on, off), (lead.span for lead in leads if lead.span))


def load_voices(root: pathlib.Path) -> list[Song]:
    """Every `<root>/<slug>/truth-voices.json` (`amll.py`): agent lines and `x-bg` spans, all TTML-timed."""
    songs = []
    for path in sorted(root.glob("*/truth-voices.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        leads = tuple(
            Lead(index, line["start"], (line["start"], line["end"]), line["agent"])
            for index, line in enumerate(data["lines"])
        )
        backing = tuple(
            Backing(
                f"L{b['line']}.{b['k']}",
                b["start"],
                b["end"],
                "ttml",
                "ttml",
                label(b["start"], b["end"], leads),
            )
            for b in data["backing"]
        )
        songs.append(Song(path.parent.name, leads, backing))
    return songs


def stats(errors: Sequence[float]) -> str:
    if not errors:
        return "n=0"
    n = len(errors)
    return (
        f"n={n} median={statistics.median(errors):.2f}s mean={statistics.mean(errors):.2f}s "
        f"<=0.3s={sum(e <= 0.3 for e in errors) / n:.0%} <=1s={sum(e <= 1 for e in errors) / n:.0%}"
    )


@dataclass(slots=True)
class Confusion:
    hit: int = 0
    missed: int = 0
    false: int = 0
    solo: int = 0

    def add(self, truth: bool, predicted: bool) -> None:
        if truth and predicted:
            self.hit += 1
        elif truth:
            self.missed += 1
        elif predicted:
            self.false += 1
        else:
            self.solo += 1

    def __str__(self) -> str:
        flagged = self.hit + self.false
        precision = f"{self.hit / flagged:.0%}" if flagged else "-"
        return (
            f"hit {self.hit}/{self.hit + self.missed}  false {self.false}/{self.false + self.solo}  "
            f"precision {precision}"
        )


@dataclass(slots=True)
class Report:
    onsets: dict[str, list[float]] = field(default_factory=dict)
    offsets: dict[str, list[float]] = field(default_factory=dict)
    concurrency: dict[str, tuple[Confusion, Confusion]] = field(default_factory=dict)
    lead: dict[str, dict[str, list[float]]] = field(default_factory=dict)
    agents: dict[str, dict[str, list[float]]] = field(default_factory=dict)
    voice_concurrency: dict[str, Confusion] = field(default_factory=dict)


def _pred(table: Mapping[str, Sequence[float] | None], key: str) -> Span | None:
    return _span(table.get(key))


def score(
    songs: Sequence[Song], predictions: Mapping[str, Mapping[str, Mapping[str, Mapping[str, object]]]]
) -> Report:
    """Every metric for every song that has predictions."""
    report = Report()
    for song in songs:
        pred = predictions.get(song.name)
        if pred is None:
            continue
        backing: Mapping[str, Mapping[str, Sequence[float] | None]] = pred.get("backing", {})  # type: ignore[assignment]
        leads: Mapping[str, Mapping[str, Sequence[float] | None]] = pred.get("leads", {})  # type: ignore[assignment]
        for arm, table in backing.items():
            for b in song.backing:
                p = _pred(table, b.id)
                if p is None:
                    continue
                if b.on is not None and b.on_src in HUMAN:
                    report.onsets.setdefault(arm, []).append(abs(p[0] - b.on))
                if b.off is not None and b.off_src in HUMAN:
                    report.offsets.setdefault(arm, []).append(abs(p[1] - b.off))
        for name, (b_arm, l_arm) in PAIRS.items():
            if b_arm not in backing or (l_arm is not None and l_arm not in leads):
                continue
            lead_spans = [] if l_arm is None else [s for s in map(_span, leads[l_arm].values()) if s]
            every, human = report.concurrency.setdefault(name, (Confusion(), Confusion()))
            for b in song.backing:
                p = _pred(backing[b_arm], b.id)
                if b.concurrent is None or p is None:
                    continue
                predicted = l_arm is None or overlaps(p, lead_spans)
                every.add(b.concurrent, predicted)
                if b.human_label:
                    human.add(b.concurrent, predicted)
        for arm, table in leads.items():
            for lead in song.leads:
                p = _pred(table, str(lead.line))
                if p is None:
                    continue
                err = abs(p[0] - lead.onset)
                report.lead.setdefault(arm, {}).setdefault(song.name, []).append(err)
                if lead.agent:
                    report.agents.setdefault(arm, {}).setdefault(lead.agent, []).append(err)
            if any(lead.agent for lead in song.leads):
                _voice_concurrency(report.voice_concurrency.setdefault(arm, Confusion()), song.leads, table)
    return report


def _voice_concurrency(
    confusion: Confusion, leads: Sequence[Lead], table: Mapping[str, Sequence[float] | None]
) -> None:
    """A line is concurrent when it overlaps a line of ANOTHER agent: in the truth, and in the arm's spans."""
    predicted = {lead.line: _pred(table, str(lead.line)) for lead in leads}
    for lead in leads:
        p = predicted[lead.line]
        if lead.span is None or p is None:
            continue
        others = [other for other in leads if other.agent and other.agent != lead.agent]
        truth = overlaps(lead.span, (o.span for o in others if o.span))
        guess = overlaps(p, (s for s in (predicted[o.line] for o in others) if s))
        confusion.add(truth, guess)


def regressions(report: Report, baseline: str = "P0") -> list[str]:
    """`arm song baseline_mae -> arm_mae` for every song where a lead arm is worse than the baseline."""
    base = report.lead.get(baseline, {})
    out = []
    for arm, by_song in sorted(report.lead.items()):
        if arm == baseline:
            continue
        for song, errors in sorted(by_song.items()):
            if song in base and statistics.mean(errors) > statistics.mean(base[song]) + LEAD_TOLERANCE:
                out.append(
                    f"{arm} {song} {statistics.mean(base[song]):.3f} -> {statistics.mean(errors):.3f} s"
                )
    return out


def render(report: Report) -> str:
    lines = ["backing onset / offset (human edges):"]
    for arm in sorted(report.onsets):
        lines.append(f"  {arm:<10} onset {stats(report.onsets[arm])}")
        lines.append(f"  {'':<10} offset {stats(report.offsets.get(arm, []))}")
    lines.append("concurrency (all labels | human-only labels):")
    for name, (every, human) in report.concurrency.items():
        lines.append(f"  {name:<10} {every}  |  {human}")
    lines.append("lead onset:")
    for arm, by_song in sorted(report.lead.items()):
        lines.append(f"  {arm:<10} {stats([e for errors in by_song.values() for e in errors])}")
        for song, errors in sorted(by_song.items()):
            lines.append(
                f"    {song:<24} MAE {statistics.mean(errors):.3f}s median {statistics.median(errors):.3f}s"
            )
    for arm, by_agent in sorted(report.agents.items()):
        lines.append(f"voice onset, {arm}:")
        for agent, errors in sorted(by_agent.items()):
            lines.append(f"  {agent:<10} {stats(errors)}")
        if arm in report.voice_concurrency:
            lines.append(f"  lines over another voice: {report.voice_concurrency[arm]}")
    worse = regressions(report)
    lines.append("LEAD REGRESSION vs P0: " + ("; ".join(worse) if worse else "none"))
    return "\n".join(lines)


def load_predictions(directory: pathlib.Path) -> dict[str, dict[str, dict[str, dict[str, object]]]]:
    out = {}
    for path in sorted(directory.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        out[data["song"]] = data
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    truth = parser.add_mutually_exclusive_group(required=True)
    truth.add_argument("--truth", type=pathlib.Path, help="the round-2 truth file")
    truth.add_argument("--voices", type=pathlib.Path, help="a directory of <slug>/truth-voices.json")
    parser.add_argument("--pred", type=pathlib.Path, required=True, help="a directory of <song>.json")
    parser.add_argument("--gate", action="store_true", help="exit 1 on any lead regression")
    args = parser.parse_args(argv)
    songs = load_round2(args.truth) if args.truth else load_voices(args.voices)
    report = score(songs, load_predictions(args.pred))
    print(render(report))
    return 1 if args.gate and regressions(report) else 0


if __name__ == "__main__":
    raise SystemExit(main())
