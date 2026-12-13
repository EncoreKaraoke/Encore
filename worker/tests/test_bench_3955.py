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


def test_go_when_melband_is_clearly_faster_at_matching_quality() -> None:
    ok, line = bench.verdict(
        {"roformer": _sep("roformer", 400), "melband": _sep("melband", 100, 17.3)},
        {"roformer": _pick("roformer"), "melband": _pick("melband")},
    )
    assert ok and line.startswith("GO: melband separates in 25%"), line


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
    )
    assert not ok and line.startswith("NO-GO") and expect in line, line


def test_a_missing_engine_is_no_go_not_a_crash() -> None:
    ok, line = bench.verdict({"roformer": _sep("roformer", 400)}, {"roformer": _pick("roformer")})
    assert not ok and "melband: 0/3 songs separated" in line


def test_the_report_has_the_verdict_every_row_and_the_medians() -> None:
    text = bench.render(
        {"chip": "Apple M1 Pro"},
        {"roformer": _sep("roformer", 400), "melband": _sep("melband", 100)},
        {"roformer": _pick("roformer"), "melband": _pick("melband")},
    )
    assert "**GO:" in text and "- chip: Apple M1 Pro" in text
    assert text.count("| tfr-") == 6
    assert "| **median** |  | melband | picks on cpu | 0.50x | 1.50x |" in text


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
