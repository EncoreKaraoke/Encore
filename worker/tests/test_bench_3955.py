"""#3955's bench (`docs/benchmarks/stem-separation/scripts/bench_3955.py`): the correctness checks, the
GO/NO-GO verdict, and the pick driver against a fake core. The melband separation runs only on a Mac."""

from __future__ import annotations

import importlib.util
import json
import sys
import threading
import time
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import ModuleType
from typing import Any

import numpy as np
import pytest
import soundfile as sf

SCRIPTS = Path(__file__).resolve().parents[2] / "docs" / "benchmarks" / "stem-separation" / "scripts"
RATE = 44100
#: The pick tests talk to a fake core on an ephemeral 127.0.0.1 port, nothing off the box.
loopback = pytest.mark.allow_network


def _load() -> ModuleType:
    if "bench_3955" in sys.modules:
        return sys.modules["bench_3955"]
    sys.path.insert(0, str(SCRIPTS))  # for its `import songs`
    spec = importlib.util.spec_from_file_location("bench_3955", SCRIPTS / "bench_3955.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["bench_3955"] = module
    spec.loader.exec_module(module)
    return module


bench: Any = _load()


def _noise(seconds: float, level: float = 0.1) -> np.ndarray:
    return (np.random.default_rng(7).standard_normal((int(seconds * RATE), 2)) * level).astype(np.float32)


def test_a_loud_input_length_stem_passes() -> None:
    assert bench.stem_problems("vocals", _noise(2), RATE, 2 * RATE, RATE) == []


@pytest.mark.parametrize(
    ("audio", "rate", "expect"),
    [
        (np.zeros((2 * RATE, 2), np.float32), RATE, "silent"),
        (np.full((2 * RATE, 2), np.nan, np.float32), RATE, "NaN"),
        (_noise(1.5), RATE, "length off by 0.500 s"),
        (_noise(2), 48000, "48000 Hz"),
        (None, 0, "no file"),
    ],
)
def test_each_broken_stem_is_named(audio: np.ndarray | None, rate: int, expect: str) -> None:
    problems = bench.stem_problems("instrumental", audio, rate, 2 * RATE, RATE)
    assert any(expect in p for p in problems), problems


def test_check_stems_reads_the_files_and_flags_melbands_known_silence(tmp_path: Path) -> None:
    """The whole-song failure #3955 guards: vocals all zero, so the instrumental is the mix itself."""
    mix = _noise(3)
    paths = {name: str(tmp_path / f"{name}.wav") for name in ("mix", "vocals", "instrumental")}
    sf.write(paths["mix"], mix, RATE, subtype="PCM_16")
    sf.write(paths["vocals"], np.zeros_like(mix), RATE, subtype="PCM_16")
    sf.write(paths["instrumental"], mix, RATE, subtype="PCM_16")
    got = bench.check_stems(paths["mix"], paths["vocals"], paths["instrumental"])
    assert [p for p in got["problems"] if p.startswith("vocals: silent")], got
    assert not [p for p in got["problems"] if p.startswith("instrumental")], got
    assert got["instrumental_dbfs"] == pytest.approx(-20.0, abs=0.5)


def test_si_sdr_is_high_for_a_scaled_copy_and_low_for_noise() -> None:
    ref = _noise(1)
    assert bench.si_sdr(ref, ref * 0.5) > 100
    assert bench.si_sdr(ref, np.random.default_rng(1).standard_normal(ref.shape)) < 0


def _sep(engine: str, sec: float, sdr: float = 17.4, problems: list[str] | None = None) -> list[Any]:
    return [
        {"song": s, "engine": engine, "device": "cpu", "length_sec": 200.0, "separate_sec": sec,
         "inst_si_sdr": sdr, "vocals_dbfs": -25.0, "instrumental_dbfs": -20.0, "problems": problems or []}
        for s in bench.SONG_IDS
    ]  # fmt: skip


def _pick(engine: str, ready: bool = True) -> list[dict[str, Any]]:
    return [
        {"song": s, "engine": engine, "worker_device": "cpu", "length_sec": 200.0, "ready": ready,
         "ready_sec": 300.0}
        for s in bench.SONG_IDS
    ]  # fmt: skip


def _align(engine: str, hits: int = 70, gross: float = 0, **per_song: dict[str, Any]) -> list[dict[str, Any]]:
    """One alignment row a song, shaped as `alignment_rows` writes them; tfr-chosen is the excluded song."""
    return [
        {"song": s, "engine": engine, "published": True, "excluded": s == "tfr-chosen", "lines": 75,
         "lines_500": hits, "text_pm500": hits / 0.75, "gross": gross, "bias_ms": 70.0, "mad_ms": 100.0,
         **per_song.get(s.replace("-", "_"), {})}
        for s in bench.SONG_IDS
    ]  # fmt: skip


SAME = {"roformer": _align("roformer"), "melband": _align("melband")}


def test_go_when_melband_is_clearly_faster_at_matching_quality() -> None:
    ok, line = bench.verdict(
        {"roformer": _sep("roformer", 400), "melband": _sep("melband", 100, 17.3)},
        {"roformer": _pick("roformer"), "melband": _pick("melband")},
        SAME,
    )
    assert ok and line.startswith("GO: melband separates in 25%"), line
    assert "alignment equal or better (140 vs 140 lines within ±500 ms)" in line, "the 2 scored songs"


@pytest.mark.parametrize(
    ("melband", "expect"),
    [
        (_align("melband", tfr_mayday={"lines_500": 69}), "melband tfr-mayday: 69/75 lines within ±500 ms"),
        (_align("melband", tfr_flyaway={"gross": 1}), "melband tfr-flyaway: 1 gross misses vs roformer 0"),
        (_align("melband", tfr_flyaway={"missing": 2}), "melband tfr-flyaway: 2 untimed lines vs roformer 0"),
        (_align("melband", tfr_chosen={"published": False}), "melband: 2/3 songs aligned and published"),
        (_align("melband")[:2], "melband: 2/3 songs aligned and published"),
    ],
)
def test_alignment_worse_on_a_scored_song_is_no_go(melband: list[dict[str, Any]], expect: str) -> None:
    ok, line = bench.verdict(
        {"roformer": _sep("roformer", 400), "melband": _sep("melband", 100)},
        {"roformer": _pick("roformer"), "melband": _pick("melband")},
        {"roformer": _align("roformer"), "melband": melband},
    )
    assert not ok and line.startswith("NO-GO") and expect in line, line


def test_alignment_better_or_worse_only_on_the_excluded_song_stays_go() -> None:
    """tfr-chosen's truth leads its audio by ~half a second, so its score says nothing about the stems."""
    for melband in (_align("melband", 72), _align("melband", tfr_chosen={"lines_500": 10, "gross": 9})):
        ok, line = bench.verdict(
            {"roformer": _sep("roformer", 400), "melband": _sep("melband", 100)},
            {"roformer": _pick("roformer"), "melband": _pick("melband")},
            {"roformer": _align("roformer"), "melband": melband},
        )
        assert ok, line


def test_alignment_rows_read_the_harness_summary(tmp_path: Path) -> None:
    truth: dict[str, dict[str, Any]] = {
        "tfr-chosen": {"published": 1.0, "scored": 32.0, "missing": 5.0, "text_pm500": 64.86, "pm500": 75.0,
                       "gross": 0.0, "bias_ms": 390.0, "mad_ms": 160.0, "accuracy_excluded": "displaced"},
        "tfr-flyaway": {"published": 1.0, "scored": 75.0, "missing": 0.0, "text_pm500": 94.67, "gross": 2.0},
        "tfr-mayday": {"published": 0.0, "scored": 0.0, "missing": 40.0, "text_pm500": None},
    }  # fmt: skip
    got = bench.alignment_rows({"songs": {"truth": truth}}, "melband", bench.SONG_IDS)
    chosen, flyaway, mayday = got
    assert chosen["excluded"] and (chosen["lines"], chosen["lines_500"]) == (37, 24), "missing lines count"
    assert not flyaway["excluded"] and flyaway["lines_500"] == 71 and flyaway["gross"] == 2.0
    assert mayday["published"] is False and mayday["lines_500"] is None
    # #3955 on the M5 Pro: melband's tfr-chosen published the text's own line timings, which the harness
    # counts as `line_sync`, not `published`. It read as "2/3 songs aligned and published".
    synced = {**truth["tfr-chosen"], "published": 0.0, "line_sync": 1.0}
    [row] = bench.alignment_rows({"songs": {"truth": {"tfr-chosen": synced}}}, "melband", ["tfr-chosen"])
    assert row["published"] is True and row["line_sync"] is True and row["lines_500"] == 24
    partial = {"songs": {"truth": {"tfr-chosen": truth["tfr-chosen"]}}}
    with pytest.raises(SystemExit, match="no result for tfr-flyaway"):
        bench.alignment_rows(partial, "melband", bench.SONG_IDS)


def test_stage_vocals_lays_out_what_tfr_vocals_reads(tmp_path: Path) -> None:
    wav, flac = tmp_path / "a.wav", tmp_path / "b.flac"
    sf.write(wav, _noise(1), RATE, subtype="PCM_16")
    sf.write(flac, _noise(1), RATE)
    rows = [{"song": "tfr-chosen", "vocals_path": str(wav)}, {"song": "tfr-mayday", "vocals_path": str(flac)}]
    bench.stage_vocals(rows, ["tfr-chosen", "tfr-mayday"], str(tmp_path / "v"))
    for song in ("tfr-chosen", "tfr-mayday"):
        assert sf.info(str(tmp_path / "v" / song / "vocals.wav")).format == "WAV"
    with pytest.raises(SystemExit, match="no separated vocals for tfr-flyaway"):
        bench.stage_vocals(rows, ["tfr-flyaway"], str(tmp_path / "v"))


FAKE_E2E = """
import json, os, sys
args = sys.argv[1:]
out = args[args.index("--out") + 1]
os.makedirs(out)
row = {"published": 1.0, "scored": 2.0, "missing": 0.0, "text_pm500": 50.0, "gross": 0.0}
seen = {"argv": args, "root": os.environ["ENCORE_BENCH_ROOT"], "cwd": os.getcwd()}
with open(os.path.join(out, "summary.json"), "w") as f:
    json.dump({"songs": {"truth": {"tfr-chosen": row}}, "seen": seen}, f)
"""


def test_run_align_drives_the_harness_on_this_engines_vocals(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """The flags are the measurement: the shipped job (`run_align`), real lyrics (`truth`), the reference mix
    the stems came from, and THIS engine's vocals, under a bench root of its own."""
    fake = tmp_path / "e2e.py"
    fake.write_text(FAKE_E2E)
    monkeypatch.setattr(bench, "E2E", str(fake))
    out = tmp_path / "out"
    vocals = tmp_path / "v.wav"
    sf.write(vocals, _noise(1), RATE, subtype="PCM_16")
    bench._write(str(out / "sep-melband.json"), [{"song": "tfr-chosen", "vocals_path": str(vocals)}])
    [row] = bench.run_align("melband", str(out), ["tfr-chosen"])
    assert row == {**row, "song": "tfr-chosen", "published": True, "lines": 2, "lines_500": 1}
    seen = json.loads((out / "align-melband" / "run" / "summary.json").read_text())["seen"]
    staged = str(out / "align-melband" / "vocals")
    assert seen["argv"] == [
        "--level", "run_align", "--modes", "truth", "--songs", "tfr-chosen", "--tfr-audio", "reference",
        "--tfr-vocals", staged, "--out", str(out / "align-melband" / "run"),
    ]  # fmt: skip
    assert (out / "align-melband" / "vocals" / "tfr-chosen" / "vocals.wav").is_file()
    assert seen["root"] == str(out / "align-melband" / "root")
    assert seen["cwd"] == str(Path(bench.REPO) / "worker")
    with pytest.raises(SystemExit, match="run the separate phase for roformer first"):
        bench.run_align("roformer", str(out), ["tfr-chosen"])


@pytest.mark.parametrize(
    ("mel_sec", "mel_sdr", "mel_ready", "problems", "expect"),
    [
        (300, 17.4, True, None, "in 75% of roformer's time, needs 50%"),
        (100, 15.0, True, None, "SI-SDR 15.00"),
        (100, 17.4, False, None, "melband: 0/3 songs ready"),
        (100, 17.4, True, ["vocals: silent (-inf dBFS, needs > -50)"], "vocals: silent"),
    ],
)
def test_no_go_names_why(
    mel_sec: float, mel_sdr: float, mel_ready: bool, problems: list[str] | None, expect: str
) -> None:
    ok, line = bench.verdict(
        {"roformer": _sep("roformer", 400), "melband": _sep("melband", mel_sec, mel_sdr, problems)},
        {"roformer": _pick("roformer"), "melband": _pick("melband", mel_ready)},
        SAME,
    )
    assert not ok and line.startswith("NO-GO") and expect in line, line


def test_a_missing_engine_is_no_go_not_a_crash() -> None:
    ok, line = bench.verdict({"roformer": _sep("roformer", 400)}, {"roformer": _pick("roformer")}, {})
    assert not ok and "melband: 0/3 songs separated" in line and "melband: 0/3 songs aligned" in line


def test_the_report_has_the_verdict_every_row_and_the_medians() -> None:
    text = bench.render(
        {"chip": "Apple M1 Pro"},
        {"roformer": _sep("roformer", 400), "melband": _sep("melband", 100)},
        {"roformer": _pick("roformer"), "melband": _pick("melband")},
        {
            "roformer": _align("roformer"),
            "melband": _align(
                "melband", 70, 0.0, tfr_mayday={"published": False}, tfr_chosen={"line_sync": True}
            ),  # the harness's floats
        },
    )
    assert "| tfr-chosen | melband | yes, lines only (line-sync) | 70/75 (93.3%) |" in text
    assert "**NO-GO:" in text and "- chip: Apple M1 Pro" in text
    assert text.count("| tfr-") == 12, "6 timing rows, 6 alignment rows"
    assert "| **median** |  | melband | picks on cpu | 0.50x | 1.50x |" in text
    assert "| tfr-flyaway | melband | yes | 70/75 (93.3%) | 0 | +70 ms | 100 ms | yes |" in text
    assert "| tfr-mayday | melband | **no** |" in text
    assert "| tfr-chosen | roformer | yes | 70/75 (93.3%) | 0 | +70 ms | 100 ms | no: truth displaced" in text


# ── the pick driver, against a fake core ─────────────────────────────────────────────────────────


class FakeCore(BaseHTTPRequestHandler):
    """Just the routes the driver calls. A picked song is `processing` for one poll, then `ready`, or back
    in `results` when `fail` is set, as a failed process settles."""

    state: dict[str, Any] = {}

    def log_message(self, *args: Any) -> None:
        pass

    def _send(self, status: int, body: Any, cookie: str | None = None) -> None:
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        if cookie:
            self.send_header("set-cookie", f"{cookie}; Path=/; HttpOnly")
        self.end_headers()
        self.wfile.write(raw)

    def _admin(self) -> bool:
        return "encore_admin=yes" in (self.headers.get("cookie") or "")

    def do_GET(self) -> None:
        s = self.state
        if self.path == "/health":
            return self._send(200, {"ok": True})
        if not self._admin():
            return self._send(401, {"ok": False})
        if self.path == "/api/admin/workers":
            does = {"stems": s["profile"] == {"engine": "melband", "model": "melband-kim-vocal-2"}}
            worker = {"status": "idle", "does": does, "device": {"kind": "gpu"}}
            return self._send(200, {"ok": True, "data": [worker]})
        if self.path == "/api/admin/snapshot":
            return self._send(200, {"ok": True, "data": {"room": {"code": "ABCD12"}}})
        if self.path.startswith("/api/search"):
            part = s["parts"].get("m1", "results")
            if part == "processing":
                s["parts"]["m1"] = "results" if s["fail"] else "ready"
            song = {"id": "m1", "source": "local", "sourceRef": "library/TheFatRat - Chosen.wav"}
            parts = ("ready", "processing", "results")
            return self._send(200, {p: [song] if p == part else [] for p in parts})
        self._send(404, {})

    def do_POST(self) -> None:
        self.do_PUT()

    def do_PUT(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or b"{}")
        s = self.state
        if self.path == "/api/admin/session":
            ok = body.get("key") == "k" * 24
            return self._send(200 if ok else 401, {"ok": ok}, "encore_admin=yes" if ok else None)
        if self.path == "/api/admin/profile" and self._admin():
            s["profile"] = body["stems"]
            return self._send(200, {"ok": True})
        if self.path == "/api/join":
            s["joined"] = body["code"]
            return self._send(200, {"ok": True}, "encore_singer=1")
        if self.path == "/api/process" and "encore_singer=1" in (self.headers.get("cookie") or ""):
            s["parts"]["m1"] = "processing"
            return self._send(200, {"job": {"id": "j1"}})
        self._send(401, {"ok": False})


@pytest.fixture
def core(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[tuple[str, dict[str, Any]]]:
    FakeCore.state = {"profile": None, "parts": {}, "fail": False}
    monkeypatch.setattr(bench.time, "sleep", lambda _s: None)
    mix = tmp_path / "reference-mix.wav"
    sf.write(mix, _noise(2), RATE, subtype="PCM_16")
    monkeypatch.setattr(bench.catalogue.Song, "reference_mix", property(lambda _self: str(mix)))
    server = ThreadingHTTPServer(("127.0.0.1", 0), FakeCore)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}", FakeCore.state
    server.shutdown()


@loopback
def test_a_pick_signs_in_routes_the_engine_joins_and_times_to_ready(core: tuple[str, dict[str, Any]]) -> None:
    base, state = core
    [row] = bench.run_pick("melband", base, "k" * 24, 60, ["tfr-chosen"])
    assert row["ready"] is True and row["worker_device"] == "gpu" and row["length_sec"] == pytest.approx(2.0)
    assert state["profile"] == {"engine": "melband", "model": "melband-kim-vocal-2"}
    assert state["joined"] == "ABCD12"


@loopback
def test_a_process_that_settles_back_is_a_failed_pick_not_a_hang(core: tuple[str, dict[str, Any]]) -> None:
    base, state = core
    state["fail"] = True
    started = time.monotonic()
    [row] = bench.run_pick("melband", base, "k" * 24, 600, ["tfr-chosen"])
    assert row["ready"] is False and "stopped before ready" in row["error"]
    assert time.monotonic() - started < 30, "it waited out the grace period instead of reading the settle"


@loopback
def test_a_worker_that_cannot_run_the_engine_fails_loudly(core: tuple[str, dict[str, Any]]) -> None:
    base, _ = core
    with pytest.raises(SystemExit, match="no connected worker can run roformer stems"):
        bench.run_pick("roformer", base, "k" * 24, 60, ["tfr-chosen"])


@loopback
def test_a_wrong_key_fails_loudly(core: tuple[str, dict[str, Any]]) -> None:
    base, _ = core
    with pytest.raises(SystemExit, match="/api/admin/session answered 401"):
        bench.run_pick("melband", base, "wrong", 60, ["tfr-chosen"])
