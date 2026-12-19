"""The overlapping-vocals bench (#5819 phase 0): `scripts/overlap.py` and the pure half of overlap_decode.py.

Hermetic: JSON and fake decodes only, no audio and no model. The round-2 test re-scores the COMMITTED truth
and predictions, so the round-2 numbers in the bench LOG.md, "Overlapping vocals", stay reproducible.
"""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any

BENCH = Path(__file__).resolve().parents[2] / "docs" / "benchmarks" / "forced-alignment"
SCRIPTS = BENCH / "scripts"


def _load(name: str) -> ModuleType:
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


ov: Any = _load("overlap")
dec: Any = _load("overlap_decode")


def _song() -> Any:
    leads = (ov.Lead(0, 1.0, (1.0, 3.0)), ov.Lead(1, 5.0, (5.0, 7.0)))
    backing = (
        ov.Backing("L0.0", 2.0, 2.8, "jamendo", "jamendo", True),  # human, under line 0
        ov.Backing("L0.1", 3.5, 4.0, "jamendo", "eye", False),  # solo, but one edge was read by eye
    )
    return ov.Song("s", leads, backing)


def test_timing_uses_human_edges_and_concurrency_is_split_by_label_source() -> None:
    pred = {
        "s": {
            "backing": {"P0": {"L0.0": [2.1, 2.9], "L0.1": [3.6, 4.5]}},
            "leads": {"P0": {"0": [1.0, 2.0], "1": [5.0, 7.0]}, "P2s": {"0": [1.0, 3.0], "1": [5.2, 7.0]}},
        }
    }
    report = ov.score([_song()], pred)
    assert [round(e, 3) for e in report.onsets["P0"]] == [0.1, 0.1]
    assert [round(e, 3) for e in report.offsets["P0"]] == [0.1], "the eye offset is not scored"
    every, human = report.concurrency["P0@P2s"]
    assert (every.hit, every.missed, every.false, every.solo) == (1, 0, 0, 1)
    assert (human.hit, human.false, human.solo) == (1, 0, 0), "the eye-edged label is left out"
    today, _ = report.concurrency["P0"]
    assert (today.hit, today.missed) == (0, 1), "P0's own lead span ends at 2.0, before the backing"


def test_a_lead_arm_worse_than_p0_is_named_and_gates(tmp_path: Path) -> None:
    pred = {"song": "s", "leads": {"P0": {"0": [1.0, 3.0]}, "P2s": {"0": [1.3, 3.0]}}, "backing": {}}
    preds = tmp_path / "pred"
    preds.mkdir()
    (preds / "s.json").write_text(json.dumps(pred), encoding="utf-8")
    truth = {"songs": {"s": {"leads": [{"line": 0, "onset": 1.0, "span": [1.0, 3.0]}], "backing": []}}}
    (tmp_path / "truth.json").write_text(json.dumps(truth), encoding="utf-8")
    report = ov.score(ov.load_round2(tmp_path / "truth.json"), ov.load_predictions(preds))
    assert ov.regressions(report) == ["P2s s 0.000 -> 0.300 s"]
    args = ["--truth", str(tmp_path / "truth.json"), "--pred", str(preds)]
    assert ov.main(args) == 0 and ov.main([*args, "--gate"]) == 1


def test_voice_lines_over_another_agent_are_scored_as_concurrency(tmp_path: Path) -> None:
    song = tmp_path / "amll-zh-x"
    song.mkdir()
    voices = {
        "agents": ["v1", "v2"],
        "lines": [
            {"agent": "v1", "start": 1.0, "end": 3.0},
            {"agent": "v2", "start": 2.0, "end": 4.0},  # sung over v1
            {"agent": "v1", "start": 6.0, "end": 7.0},
        ],
        "backing": [{"line": 2, "k": 0, "start": 6.5, "end": 6.9}],
    }
    (song / "truth-voices.json").write_text(json.dumps(voices), encoding="utf-8")
    (one,) = ov.load_voices(tmp_path)
    assert one.backing[0].concurrent is True and one.backing[0].human_label
    pv = {"0": [1.0, 3.0], "1": [2.1, 4.0], "2": [6.0, 7.0]}
    pred = {"amll-zh-x": {"backing": {}, "leads": {"PV": pv}}}
    report = ov.score([one], pred)
    confusion = report.voice_concurrency["PV"]
    assert (confusion.hit, confusion.missed, confusion.false, confusion.solo) == (2, 0, 0, 1)
    assert set(report.agents["PV"]) == {"v1", "v2"}


def test_round2_numbers_reproduce_from_the_committed_files() -> None:
    songs = ov.load_round2(BENCH / "overlap" / "truth.json")
    for song in songs:  # every committed label is recomputable from the committed lead spans
        for b in song.backing:
            assert ov.label(b.on, b.off, song.leads) == b.concurrent, (song.name, b.id)
    report = ov.score(songs, ov.load_predictions(BENCH / "results" / "overlap-round2"))
    every, human = report.concurrency["P0@P2s"]
    assert (every.hit, every.missed, every.false, every.solo) == (19, 10, 15, 34)
    assert (human.hit, human.missed, human.false, human.solo) == (13, 2, 10, 32)
    p0 = sorted(report.onsets["P0"])
    assert len(p0) == 61 and round((p0[30]), 2) == 0.16
    assert ov.regressions(report) == [
        "P2 hila 0.057 -> 0.129 s",
        "P2 ridgway 0.033 -> 1.709 s",
        "P2s ridgway 0.033 -> 0.217 s",
    ]


def test_the_dense_voice_measurement_reproduces_from_the_committed_files() -> None:
    songs = ov.load_voices(BENCH / "overlap" / "amll-voices")
    report = ov.score(songs, ov.load_predictions(BENCH / "results" / "overlap-amll-pv"))
    pv = report.voice_concurrency["PV"]
    assert len(songs) == 7 and (pv.hit, pv.missed, pv.false, pv.solo) == (35, 5, 240, 82)
    assert len(ov.regressions(report)) == 7, "PV regresses the lead on every song"


def test_the_held_out_concurrency_check_reproduces_and_fails_its_gate() -> None:
    """Phase 1's gate (LOG.md, "the held-out concurrency check"): ~87 % found, <= ~24 % of solo called."""
    songs = ov.load_voices(BENCH / "overlap" / "amll-backing")
    report = ov.score(songs, ov.load_predictions(BENCH / "results" / "overlap-amll-bg"))
    every, human = report.concurrency["P0@P2s"]
    assert len(songs) == 9 and (every.hit, every.missed, every.false, every.solo) == (79, 65, 31, 68)
    assert human == every, "every AMLL edge is from the TTML"
    assert every.hit / (every.hit + every.missed) < 0.87 or every.false / (every.false + every.solo) > 0.24


def test_backing_text_is_appended_to_its_host_line_in_brackets() -> None:
    texts = dec.with_backing(["hold me", "go", "now"], [(0, "(hold me)"), (0, "oh"), (2, "( )")])
    assert texts == ["hold me (hold me) (oh)", "go", "now"], "an empty span adds nothing"


def _fake_decode(calls: list[tuple[tuple[str, ...], bool]]) -> Any:
    """Each line placed at its index (start i, end i + 0.9), one word per letter-bearing token."""

    def decode(texts: Any, stars: bool) -> list[Any]:
        calls.append((tuple(texts), stars))
        out = []
        for i, text in enumerate(texts):
            tokens = [t for t in text.split() if any(c.isalpha() for c in t)]
            words = [SimpleNamespace(start=i + j * 0.1, end=i + j * 0.1 + 0.1) for j in range(len(tokens))]
            out.append(SimpleNamespace(start=float(i), end=i + 0.9, words=words))
        return out

    return decode


def test_round2_arms_split_backing_out_of_todays_path_and_star_the_lead() -> None:
    calls: list[tuple[tuple[str, ...], bool]] = []
    texts = ["hold me (hold me) now", "(is anybody there?)", "go"]
    arms = dec.round2_arms(texts, _fake_decode(calls))
    assert arms["backing"]["P0"] == {"L0.0": [0.2, 0.4], "L1.0": [1.0, 1.9]}
    assert arms["leads"]["P0"] == {"0": [0.0, 0.5], "2": [2.0, 2.1]}
    assert calls[1] == (("hold me now", "go"), True), "the lead alone, starred"
    assert arms["leads"]["P2s"] == {"0": [0.0, 0.9], "2": [1.0, 1.9]}


def test_voice_arms_decode_each_agent_alone_with_the_star() -> None:
    calls: list[tuple[tuple[str, ...], bool]] = []
    arms = dec.voice_arms(["a", "b", "c"], ["v1", "v2", "v1"], _fake_decode(calls))
    assert calls[1:] == [(("a", "c"), True), (("b",), True)]
    assert arms["leads"]["PV"] == {"0": [0.0, 0.9], "2": [1.0, 1.9], "1": [0.0, 0.9]}
    assert arms["leads"]["P0"]["2"] == [2.0, 2.9]
