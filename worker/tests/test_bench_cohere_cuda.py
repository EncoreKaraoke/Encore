"""#4679's card bench (`docs/benchmarks/asr-cuda/bench_cohere_cuda.py`): the lyrics scoring, the batch
and gate it names, and the GO/NO-GO verdict. The measurements themselves need an NVIDIA card."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any

HERE = Path(__file__).resolve().parents[2] / "docs" / "benchmarks" / "asr-cuda"


def _load() -> ModuleType:
    if "bench_cohere_cuda" in sys.modules:
        return sys.modules["bench_cohere_cuda"]
    spec = importlib.util.spec_from_file_location("bench_cohere_cuda", HERE / "bench_cohere_cuda.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["bench_cohere_cuda"] = module
    spec.loader.exec_module(module)
    return module


bench: Any = _load()


def _line(text: str, start: float) -> Any:
    return SimpleNamespace(text=text, start=start)


def _doc(*words: tuple[str, float]) -> dict[str, Any]:
    return {"lines": [{"words": [{"word": w, "start": s} for w, s in words]}]}


def test_a_truth_line_is_on_time_when_its_first_word_is_published_near_its_start() -> None:
    truth = [_line("Hold on tight", 10.0), _line("We fly away", 20.0), _line("Never down", 30.0)]
    doc = _doc(("Hold", 10.3), ("on", 10.6), ("tight", 11.0), ("we", 23.0), ("fly", 23.4), ("away", 23.8))
    got = bench.score_lines(doc, truth)
    assert got == {"lines": 3, "on_time": 1, "gross": 1, "missing": 1, "wer": round(2 / 8, 4)}
    assert bench.score_lines(None, truth)["missing"] == 3, "no lyrics published: every line missing"


def test_the_gate_is_the_peak_plus_headroom_up_to_a_half_gib() -> None:
    assert bench.gate_for(7.2) == 8.5
    assert bench.gate_for(7.5) == 8.5
    assert bench.gate_for(7.6) == 9.0


def test_the_batch_is_the_fastest_that_fits_beside_the_whisper_worker() -> None:
    vram = [
        {"batch": 1, "peak_gib": 4.0, "seconds": 30.0},
        {"batch": 2, "peak_gib": 5.0, "seconds": 20.0},
        {"batch": 4, "peak_gib": 7.0, "seconds": 18.0},
    ]
    assert bench.pick_batch(vram, whisper_peak=2.0, card=9.5) == 2, "4 would leave under the headroom"
    assert bench.pick_batch(vram, whisper_peak=2.0, card=10.0) == 4
    oom = [{"batch": 1, "error": "out of memory"}]
    assert bench.pick_batch(oom, 2.0, 10.0) == 1, "none fits: one at a time"


def _pick(song: str, **kw: Any) -> dict[str, Any]:
    base = {"song": song, "ready": True, "published": True, "silent_stems": [], "on_time": 20, "gross": 1,
            "missing": 2, "excluded": None, "peak_gib": 7.2, "batch": 2}  # fmt: skip
    return base | kw


def _runs(cohere_wer: float = 0.2, **cohere: Any) -> dict[str, Any]:
    songs = bench.SONG_IDS
    return {
        "wer": {"whisper": {"wer": 0.38}, "cohere": {"wer": cohere_wer}},
        "pick": {"whisper": [_pick(s) for s in songs], "cohere": [_pick(s, **cohere) for s in songs]},
    }


def test_go_names_the_gate_and_batch_only_when_cohere_is_better_and_aligns_no_worse() -> None:
    ok, line = bench.verdict(_runs(), card=10.0)
    assert ok and "COHERE_CUDA_VRAM_GB = 8.5" in line and "COHERE_CUDA_BATCH = 2" in line
    assert not bench.verdict(_runs(cohere_wer=0.38), 10.0)[0], "WER not below whisper's"
    assert not bench.verdict(_runs(on_time=19), 10.0)[0], "fewer lines on time"
    assert not bench.verdict(_runs(gross=2), 10.0)[0], "more lines grossly off"
    assert not bench.verdict(_runs(missing=3), 10.0)[0], "more truth lines never published"
    assert not bench.verdict(_runs(ready=False), 10.0)[0]
    assert not bench.verdict(_runs(silent_stems=["x-vocals.flac"]), 10.0)[0]
    assert not bench.verdict(_runs(), card=8.0)[0], "the gate is over the card"


def test_a_song_whose_truth_is_excluded_does_not_judge_the_alignment() -> None:
    runs = _runs()
    runs["pick"]["cohere"][0] |= {"on_time": 0, "excluded": "truth displaced from its audio"}
    assert bench.verdict(runs, 10.0)[0]
    runs["pick"]["cohere"][1] |= {"excluded": "truth displaced from its audio"}
    ok, line = bench.verdict(runs, 10.0)
    assert not ok and "judged on 1 songs" in line, "one scored song is too few for GO"
