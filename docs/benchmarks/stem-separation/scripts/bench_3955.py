#!/usr/bin/env python
"""#3955: MLX `melband-kim-vocal-2` against the roformer pick (`bs-roformer-1297`) on the 3 fixed songs.

Run by `bench-3955.sh` in the worker venv. `machine` records the box, `stage` fills core's library,
`separate` times the worker's own separator on each song and checks its stems, `align` runs the shipped
lyric alignment on each engine's vocals and scores it against the songs' truth timings, `pick` times each
song through a running core to ready, and `report` writes the table and the GO/NO-GO line. Each writes JSON
under `--out`. The input is the stem-built `reference-mix.wav`, so the same run scores each instrumental
against the artist's stems (README, "The #3955 re-measure, through the worker").
"""

from __future__ import annotations

import argparse
import http.cookiejar
import json
import math
import os
import platform
import re
import shutil
import statistics
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from collections.abc import Callable, Iterable, Mapping
from typing import Any

import numpy as np
import songs as catalogue
import soundfile as sf

ENGINES = ("roformer", "melband")
MODEL = {"roformer": "bs-roformer-1297", "melband": "melband-kim-vocal-2"}
#: Library file names, `Artist - Title`, so core parses the artist and title the way a drop-in folder would.
LIBRARY_NAME = {
    "tfr-chosen": "TheFatRat - Chosen.wav",
    "tfr-flyaway": "TheFatRat - Fly Away.wav",
    "tfr-mayday": "TheFatRat - Mayday.wav",
}
SONG_IDS = tuple(LIBRARY_NAME)

#: A stem quieter than this is silence. #1177's instrumentals read -16 to -26 dB; an all-zero stem is -inf.
SILENT_DBFS = -50.0
#: How far a stem's length may drift from the input's before the guide mix would refuse it.
LENGTH_TOLERANCE_SEC = 0.05
#: GO needs melband at most this share of roformer's median separation time ("clearly faster").
GO_SPEED_SHARE = 0.5
#: ...and its median instrumental SI-SDR no more than this far below roformer's ("matching quality").
GO_QUALITY_DB = 0.5
# ...and its vocals aligning equal or better (`alignment_worse`).

#: The alignment harness, run at `--level run_align`: the worker's own alignment job, end to end.
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))
E2E = os.path.join(REPO, "docs", "benchmarks", "forced-alignment", "scripts", "e2e.py")


class BenchError(SystemExit):
    """A one-line, loud failure: the message is what the owner reads."""

    def __init__(self, message: str) -> None:
        super().__init__(f"bench-3955: {message}")


# ── checks (pure) ──────────────────────────────────────────────────────────────────────────────────


def rms_dbfs(audio: np.ndarray) -> float:
    if audio.size == 0:
        return -math.inf
    rms = float(np.sqrt(np.mean(np.square(audio, dtype=np.float64))))
    return 20.0 * math.log10(rms) if rms > 0 else -math.inf


def si_sdr(reference: np.ndarray, estimate: np.ndarray) -> float:
    """Scale-invariant SDR in dB, as bench.py scores it."""
    n = min(len(reference), len(estimate))
    ref, est = reference[:n].reshape(-1).astype(np.float64), estimate[:n].reshape(-1).astype(np.float64)
    energy = float((ref**2).sum())
    if energy == 0:
        return math.nan
    target = (float((est * ref).sum()) / energy) * ref
    noise = float(((est - target) ** 2).sum())
    if noise == 0:
        return math.inf
    return 10.0 * math.log10(float((target**2).sum()) / noise)


def stem_problems(role: str, audio: np.ndarray | None, rate: int, frames: int, input_rate: int) -> list[str]:
    """What is wrong with one stem, against the input it was separated from. Empty means it passes."""
    if audio is None:
        return [f"{role}: no file"]
    problems = []
    if not np.isfinite(audio).all():
        problems.append(f"{role}: NaN or inf samples")
    level = rms_dbfs(np.nan_to_num(audio))
    if level <= SILENT_DBFS:
        problems.append(f"{role}: silent ({level:.1f} dBFS, needs > {SILENT_DBFS:.0f})")
    if rate != input_rate:
        problems.append(f"{role}: {rate} Hz, input {input_rate} Hz")
    drift = abs(len(audio) - frames) / input_rate
    if drift > LENGTH_TOLERANCE_SEC:
        problems.append(f"{role}: length off by {drift:.3f} s")
    return problems


def check_stems(input_path: str, vocals: str | None, instrumental: str) -> dict[str, Any]:
    """The #3955 correctness checks for one separation: both stems non-silent, finite, input-length."""
    info = sf.info(input_path)
    out: dict[str, Any] = {"problems": []}
    for role, path in (("vocals", vocals), ("instrumental", instrumental)):
        audio, rate = (None, 0)
        if path and os.path.isfile(path):
            audio, rate = sf.read(path, dtype="float32", always_2d=True)
        out["problems"] += stem_problems(role, audio, rate, info.frames, info.samplerate)
        out[f"{role}_dbfs"] = None if audio is None else round(rms_dbfs(np.nan_to_num(audio)), 2)
    return out


def median(values: Iterable[float | None]) -> float | None:
    kept = [v for v in values if v is not None and math.isfinite(v)]
    return statistics.median(kept) if kept else None


Runs = Mapping[str, list[dict[str, Any]]]


def _song(runs: Iterable[Mapping[str, Any]], song: str) -> Mapping[str, Any]:
    return next((r for r in runs if r["song"] == song), {})


def scored_songs(align: Runs) -> list[str]:
    """The songs alignment is judged on: those the truth scores (`corpus-truth.json` takes out a song whose
    truth is displaced from its audio, tfr-chosen today). Their rows still show, marked."""
    rows = [r for runs in align.values() for r in runs]
    return [s for s in SONG_IDS if not any(r.get("excluded") for r in rows if r["song"] == s)]


def alignment_worse(align: Runs) -> list[str]:
    """Where melband's vocals align WORSE than roformer's, per scored song: fewer lines within ±500 ms of the
    truth, more gross misses (over 2 s), or more lines left untimed. Empty: equal or better everywhere."""
    worse = []
    for song in scored_songs(align):
        mel, rof = _song(align["melband"], song), _song(align["roformer"], song)
        m_hit, r_hit = mel.get("lines_500") or 0, rof.get("lines_500") or 0
        lines = rof.get("lines") or 0
        if m_hit < r_hit:
            worse.append(f"melband {song}: {m_hit}/{lines} lines within ±500 ms vs roformer {r_hit}/{lines}")
        if (mel.get("gross") or 0) > (rof.get("gross") or 0):
            worse.append(f"melband {song}: {mel.get('gross')} gross misses vs roformer {rof.get('gross')}")
        # A gross miss turned untimed would lower `gross` with the hits unchanged, so count those too.
        m_miss, r_miss = mel.get("missing") or 0, rof.get("missing") or 0
        if m_miss > r_miss:
            worse.append(f"melband {song}: {m_miss} untimed lines vs roformer {r_miss}")
    return worse


def verdict(sep: Runs, pick: Runs, align: Runs) -> tuple[bool, str]:
    """GO only when every check passed on both engines and all 3 songs, every pick reached ready, every
    alignment published, melband is clearly faster (at most `GO_SPEED_SHARE` of roformer's median
    separation) at matching quality, and its vocals align equal or better (`alignment_worse`)."""
    reasons = []
    for engine in ENGINES:
        runs = sep.get(engine, [])
        if len(runs) < len(SONG_IDS):
            reasons.append(f"{engine}: {len(runs)}/{len(SONG_IDS)} songs separated")
        reasons += [f"{engine} {r['song']}: {p}" for r in runs for p in r["problems"]]
        aligned = align.get(engine, [])
        published = sum(1 for a in aligned if a.get("published"))
        if published < len(SONG_IDS):
            reasons.append(f"{engine}: {published}/{len(SONG_IDS)} songs aligned and published")
        picks = pick.get(engine, [])
        ready = sum(1 for p in picks if p.get("ready"))
        if ready < len(SONG_IDS):
            reasons.append(f"{engine}: {ready}/{len(SONG_IDS)} songs ready")
    if reasons:
        return False, "NO-GO: " + "; ".join(reasons)
    mel, rof = (median(r["separate_sec"] for r in sep[e]) for e in ("melband", "roformer"))
    assert mel is not None and rof is not None
    share = mel / rof
    mel_q, rof_q = (median(r.get("inst_si_sdr") for r in sep[e]) for e in ("melband", "roformer"))
    if share > GO_SPEED_SHARE:
        need = f"{GO_SPEED_SHARE:.0%}"
        return False, f"NO-GO: melband separates in {share:.0%} of roformer's time, needs {need}"
    if mel_q is not None and rof_q is not None and mel_q < rof_q - GO_QUALITY_DB:
        return False, f"NO-GO: melband instrumental SI-SDR {mel_q:.2f} dB vs roformer {rof_q:.2f} dB"
    worse = alignment_worse(align)
    if worse:
        return False, "NO-GO: alignment worse: " + "; ".join(worse)
    quality = "" if mel_q is None or rof_q is None else f", SI-SDR {mel_q:.2f} vs {rof_q:.2f} dB"
    hits = {e: sum(_song(align[e], s).get("lines_500") or 0 for s in scored_songs(align)) for e in ENGINES}
    lyrics = f"alignment equal or better ({hits['melband']} vs {hits['roformer']} lines within ±500 ms)"
    speed = f"melband separates in {share:.0%} of roformer's time"
    return True, f"GO: {speed}{quality}, {lyrics}, every check passed"


def _fmt(sec: float | None, length: float | None) -> str:
    if sec is None:
        return "-"
    return f"{sec:.1f} s ({sec / length:.2f}x)" if length else f"{sec:.1f} s"


def _row(cells: Iterable[object]) -> str:
    return "| " + " | ".join(str(c) for c in cells) + " |"


def _x(value: float | None) -> str:
    return "-" if value is None else f"{value:.2f}x"


def _ms(value: float | None) -> str:
    return "-" if value is None else f"{value:+.0f} ms"


def render_alignment(align: Runs) -> list[str]:
    """One row per song and engine: the shipped alignment on that engine's vocals, against the truth."""
    columns = "song,engine,published,lines within ±500 ms,gross misses,median offset,spread (MAD),judged"
    head = columns.split(",")
    rows = [_row(head), _row(["---"] * len(head))]
    scored = scored_songs(align)
    for song in SONG_IDS:
        for engine in ENGINES:
            a = _song(align.get(engine, []), song)
            if not a:
                rows.append(_row((song, engine, "-", "-", "-", "-", "-", "not run")))
                continue
            judged = "yes" if song in scored else "no: truth displaced from its audio (corpus-truth.json)"
            pct = a.get("text_pm500")
            hits = f"{a.get('lines_500')}/{a.get('lines')} ({pct:.1f}%)" if pct is not None else "-"
            mad, gross = a.get("mad_ms"), a.get("gross")
            gross_cell = "-" if gross is None else str(int(gross))
            shown = "**no**" if not a.get("published") else "yes"
            shown = "yes, lines only (line-sync)" if a.get("line_sync") else shown
            rows.append(
                _row((
                    song, engine, shown, hits, gross_cell,
                    _ms(a.get("bias_ms")), "-" if mad is None else f"{mad:.0f} ms", judged,
                ))
            )  # fmt: skip
    return rows


def render(machine: Mapping[str, Any], sep: Runs, pick: Runs, align: Runs) -> str:
    """The markdown the owner pastes on #3955."""
    _ok, line = verdict(sep, pick, align)
    head = "song,length,engine,device,separation,pick-to-ready,inst SI-SDR,vocals/inst dBFS,checks".split(",")
    rows = [_row(head), _row(["---"] * len(head))]
    for song in SONG_IDS:
        for engine in ENGINES:
            s = next((r for r in sep.get(engine, []) if r["song"] == song), {})
            p = next((r for r in pick.get(engine, []) if r["song"] == song), {})
            length = (s or p).get("length_sec")
            checks = "-" if not s else ("; ".join(s["problems"]) or "pass")
            if p and not p.get("ready"):
                checks += f"; pick: {p.get('error', 'not ready')}"
            q = s.get("inst_si_sdr")
            levels = f"{s['vocals_dbfs']} / {s['instrumental_dbfs']}" if s else "-"
            rows.append(
                _row((
                    song, f"{length:.1f} s" if length else "-", engine, s.get("device", "-"),
                    _fmt(s.get("separate_sec"), length), _fmt(p.get("ready_sec"), length),
                    "-" if q is None else f"{q:.2f} dB", levels, checks,
                ))
            )  # fmt: skip
    for engine in ENGINES:
        runs, picks = sep.get(engine, []), pick.get(engine, [])
        x_sep = median(r["separate_sec"] / r["length_sec"] for r in runs)
        x_pick = median(p["ready_sec"] / p["length_sec"] for p in picks if p.get("ready"))
        on = next((p["worker_device"] for p in picks if p.get("worker_device")), None)
        device = f"picks on {on}" if on else ""
        rows.append(_row(("**median**", "", engine, device, _x(x_sep), _x(x_pick), "", "", "")))
    chunk = next((r.get("chunk_size") for r in sep.get("melband", []) if r.get("chunk_size")), None)
    facts = [f"- {k}: {v}" for k, v in machine.items()]
    if chunk:
        facts.append(f"- melband chunk_size: {chunk} samples (the worker's own, from the model config)")
    note = (
        "Separation is the worker's own adapter on each song's stem-built reference mix, warm (the model "
        "ran on a clip first). Pick-to-ready is each song picked alone through core, from the pick to ready. "
        "SI-SDR is the instrumental against the artist's stems."
    )
    align_note = (
        "Alignment is the worker's own alignment job (the forced-alignment harness at `--level run_align`) "
        "on each engine's vocals stem with the same reference mix, scored against each song's truth line "
        "starts. GO needs melband equal or better on every judged song: no fewer lines within ±500 ms, no "
        "more gross misses (over 2 s), no more untimed lines."
    )
    title = "## #3955 re-measure: melband-kim-vocal-2 (MLX) vs bs-roformer-1297"
    return "\n".join([
        title, "", f"**{line}**", "", *rows, "", note, "", "### Lyric alignment on each engine's vocals", "",
        *render_alignment(align), "", align_note, "", *facts, "",
    ])  # fmt: skip


# ── machine ────────────────────────────────────────────────────────────────────────────────────────


def _cmd(*argv: str) -> str:
    try:
        return subprocess.run(argv, capture_output=True, text=True, timeout=20).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def _version(dist: str) -> str:
    from importlib import metadata

    try:
        return metadata.version(dist)
    except metadata.PackageNotFoundError:
        return "not installed"


def machine_facts() -> dict[str, Any]:
    darwin = sys.platform == "darwin"
    if darwin:
        chip = _cmd("sysctl", "-n", "machdep.cpu.brand_string")
        ram = int(_cmd("sysctl", "-n", "hw.memsize") or 0) / 2**30
        os_name = f"macOS {_cmd('sw_vers', '-productVersion')}"
    else:
        with open("/proc/cpuinfo") as f:
            model = re.search(r"model name\s*:\s*(.+)", f.read())
        chip = model.group(1) if model else platform.processor() or platform.machine()
        ram = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30
        os_name = platform.platform()
    versions = ", ".join(
        f"{d} {_version(d)}" for d in ("mlx", "mlx-audio", "torch", "bs-roformer-infer", "numpy", "soundfile")
    )
    return {
        "machine": f"{platform.machine()}, {os.cpu_count()} cores",
        "chip": chip or "unknown",
        "RAM": f"{ram:.0f} GiB",
        "OS": os_name,
        "python": platform.python_version(),
        "versions": versions,
        "encore": _cmd("git", "rev-parse", "--short", "HEAD") or "unknown",
        "load at start (1/5/15 min)": " / ".join(f"{x:.2f}" for x in os.getloadavg()),
    }


# ── separate ───────────────────────────────────────────────────────────────────────────────────────


def build(engine: str, device: str) -> Any:
    from encore_worker.adapters import separate
    from encore_worker.host.hardware import beside_python

    built = separate.build_separator(
        "torch", engine=engine, model=MODEL[engine], device=device,
        mlx_bin=beside_python("demucs-mlx"), ffmpeg_bin="ffmpeg",
    )  # fmt: skip
    if built is None:
        need = "mlx_audio (an Apple Silicon Mac)" if engine == "melband" else "bs-roformer-infer in the venv"
        raise BenchError(f"the worker cannot build the {engine} separator here: it needs {need}")
    return built


def warm(separator: Any, src: str, work: str) -> None:
    """Separate a 10 s clip first, so the timed runs never include a download or the first model load."""
    audio, rate = sf.read(src, dtype="float32", always_2d=True, frames=10 * 44100)
    clip = os.path.join(work, "warm", "clip.wav")
    os.makedirs(os.path.dirname(clip), exist_ok=True)
    sf.write(clip, audio, rate, subtype="PCM_16")
    separator.separate(clip, os.path.join(work, "warm", "out"))


def run_separate(engine: str, device: str, out: str, song_ids: Iterable[str]) -> list[dict[str, Any]]:
    separator = build(engine, device)
    songs = [catalogue.get(s) for s in song_ids]
    for song in songs:
        if not os.path.isfile(song.reference_mix):
            raise BenchError(f"missing {song.reference_mix}: run prepare.py --skip-download {song.song_id}")
    work = os.path.join(out, f"sep-{engine}")
    shutil.rmtree(work, ignore_errors=True)
    print(f"[{engine}] warming up on a 10 s clip (downloads the model the first time)", flush=True)
    warm(separator, songs[0].reference_mix, work)
    results = []
    for song in songs:
        load = os.getloadavg()[0]
        started = time.monotonic()
        stems = separator.separate(song.reference_mix, os.path.join(work, song.song_id))
        took = time.monotonic() - started
        info = sf.info(song.reference_mix)
        row = {
            "song": song.song_id, "engine": engine, "device": "metal" if engine == "melband" else device,
            "length_sec": info.frames / info.samplerate, "separate_sec": round(took, 2), "load_1min": load,
            "vocals_path": stems.vocals_path,
            **check_stems(song.reference_mix, stems.vocals_path, stems.instrumental_path),
        }  # fmt: skip
        if os.path.isfile(song.reference_instrumental) and os.path.isfile(stems.instrumental_path):
            truth, _ = sf.read(song.reference_instrumental, dtype="float32", always_2d=True)
            est, _ = sf.read(stems.instrumental_path, dtype="float32", always_2d=True)
            row["inst_si_sdr"] = round(si_sdr(truth, est), 2)
        if engine == "melband":
            from encore_worker.adapters import melband

            row["chunk_size"] = melband._models[MODEL["melband"]][1]
        print(f"[{engine}] {song.song_id}: {took:.1f} s, problems: {row['problems'] or 'none'}", flush=True)
        results.append(row)
    return results


# ── align ──────────────────────────────────────────────────────────────────────────────────────────


def stage_vocals(sep_rows: Iterable[Mapping[str, Any]], song_ids: Iterable[str], into: str) -> None:
    """Each song's separated vocals as `<into>/<song>/vocals.wav`, the layout `e2e.py --tfr-vocals` reads."""
    by_song = {r["song"]: r for r in sep_rows}
    for song in song_ids:
        src = (by_song.get(song) or {}).get("vocals_path")
        if not src or not os.path.isfile(src):
            raise BenchError(f"no separated vocals for {song}: run the separate phase for this engine first")
        dest = os.path.join(into, song, "vocals.wav")
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        if src.lower().endswith(".wav"):
            shutil.copyfile(src, dest)
        else:
            audio, rate = sf.read(src, dtype="float32", always_2d=True)
            sf.write(dest, audio, rate, subtype="PCM_16")


def alignment_rows(summary: Mapping[str, Any], engine: str, song_ids: Iterable[str]) -> list[dict[str, Any]]:
    """The harness's `summary.json`, one row per song: its `truth` mode, the real lyrics on the real audio.
    A line-synced document is published too: the harness counts it apart (`line_sync`), the TV shows it."""
    truth = (summary.get("songs") or {}).get("truth") or {}
    rows = []
    for song in song_ids:
        s = truth.get(song)
        if s is None:
            raise BenchError(f"the alignment run wrote no result for {song} (see its output above)")
        lines = int((s.get("scored") or 0) + (s.get("missing") or 0))
        pct = s.get("text_pm500")
        line_sync = bool(s.get("line_sync"))
        rows.append({
            "song": song, "engine": engine, "published": bool(s.get("published")) or line_sync,
            "line_sync": line_sync,
            "excluded": bool(s.get("accuracy_excluded")), "lines": lines,
            "lines_500": None if pct is None else round(pct * lines / 100),
            **{k: s.get(k) for k in ("text_pm500", "pm500", "gross", "missing", "bias_ms", "mad_ms")},
        })  # fmt: skip
    return rows


def run_align(engine: str, out: str, song_ids: list[str]) -> list[dict[str, Any]]:
    """The shipped alignment job on `engine`'s vocals for each song, through the forced-alignment harness.
    Its bench root is this engine's own folder, so no cache crosses engines and no other run is touched."""
    sep_json = os.path.join(out, f"sep-{engine}.json")
    if not os.path.isfile(sep_json):
        raise BenchError(f"missing {sep_json}: run the separate phase for {engine} first")
    work = os.path.join(out, f"align-{engine}")
    shutil.rmtree(work, ignore_errors=True)
    vocals, run = os.path.join(work, "vocals"), os.path.join(work, "run")
    stage_vocals(_read(sep_json), song_ids, vocals)
    argv = [
        sys.executable, E2E, "--level", "run_align", "--modes", "truth", "--songs", ",".join(song_ids),
        "--tfr-audio", "reference", "--tfr-vocals", vocals, "--out", run,
    ]  # fmt: skip
    env = {**os.environ, "ENCORE_BENCH_ROOT": os.path.join(work, "root")}
    print(f"[{engine}] aligning {', '.join(song_ids)} on its vocals", flush=True)
    code = subprocess.run(argv, cwd=os.path.join(REPO, "worker"), env=env).returncode
    summary = os.path.join(run, "summary.json")
    if code != 0 or not os.path.isfile(summary):
        raise BenchError(f"the {engine} alignment run exited {code}; its output is above")
    return alignment_rows(_read(summary), engine, song_ids)


# ── pick ───────────────────────────────────────────────────────────────────────────────────────────


class Core:
    """A singer and an admin on one cookie jar, talking JSON to a local core."""

    def __init__(self, base: str) -> None:
        self.base = base.rstrip("/")
        jar = urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        self._http = urllib.request.build_opener(jar)

    def call(self, method: str, path: str, body: Any = None) -> tuple[int, Any]:
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method)
        if data is not None:
            req.add_header("content-type", "application/json")
        try:
            with self._http.open(req, timeout=60) as r:
                raw = r.read()
                status = r.status
        except urllib.error.HTTPError as e:
            raw, status = e.read(), e.code
        try:
            return status, json.loads(raw or b"null")
        except ValueError:
            return status, raw.decode(errors="replace")

    def ok(self, method: str, path: str, body: Any = None) -> Any:
        status, data = self.call(method, path, body)
        if status >= 300:
            raise BenchError(f"{method} {path} answered {status}: {str(data)[:300]}")
        return data


def wait_for(what: str, probe: Callable[[], Any], timeout: float, every: float = 2.0) -> Any:
    deadline = time.monotonic() + timeout
    while True:
        try:
            got = probe()
        except (OSError, urllib.error.URLError):
            got = None
        if got:
            return got
        if time.monotonic() > deadline:
            raise BenchError(f"timed out after {timeout:.0f} s waiting for {what}")
        time.sleep(every)


def find_local(core: Core, file_name: str) -> dict[str, Any] | None:
    """The catalogue song for one library file, with the partition it sits in (`ready`, `processing`, ...)."""
    title = re.sub(r"^.* - |\.wav$", "", file_name)
    _, body = core.call("GET", "/api/search?q=" + urllib.request.quote(title))
    if not isinstance(body, dict):
        return None
    for part in ("ready", "processing", "results"):
        for m in body.get(part) or []:
            if m.get("source") == "local" and file_name in (m.get("sourceRef") or ""):
                return {**m, "partition": part}
    return None


def stage(media_dir: str, song_ids: Iterable[str]) -> None:
    """Each song's reference mix into core's library folder, before core boots and scans it."""
    library = os.path.join(media_dir, "library")
    os.makedirs(library, exist_ok=True)
    for song_id in song_ids:
        src = catalogue.get(song_id).reference_mix
        if not os.path.isfile(src):
            raise BenchError(f"missing {src}: run prepare.py --skip-download {song_id}")
        shutil.copy2(src, os.path.join(library, LIBRARY_NAME[song_id]))


def prepare_core(core: Core, key: str, engine: str) -> str:
    """Signs in, waits for the worker, points the profile's stems at `engine`. Returns the worker's device."""
    wait_for("core's /health", lambda: core.call("GET", "/health")[0] == 200, 600)
    core.ok("POST", "/api/admin/session", {"key": key})

    def workers() -> list[dict[str, Any]]:
        data = core.ok("GET", "/api/admin/workers").get("data") or []
        return [w for w in data if w.get("status") in ("idle", "working")]

    wait_for("a connected worker (see dev-<engine>.log)", workers, 900)
    core.ok("PUT", "/api/admin/profile", {"stems": {"engine": engine, "model": MODEL[engine]}})
    able = [w for w in workers() if (w.get("does") or {}).get("stems")]
    if not able:
        raise BenchError(f"no connected worker can run {engine} stems (it did not advertise the engine)")
    device = able[0].get("device") or {}
    return str(device.get("gpu") or device.get("kind") or "unknown")


def room_code(core: Core) -> str:
    snap = core.ok("GET", "/api/admin/snapshot").get("data") or {}
    code = (snap.get("room") or {}).get("code")
    if not code:
        _, html = core.call("GET", "/tv")
        found = re.search(r"/join/([A-Z]{4}[0-9]{2})", str(html))
        code = found.group(1) if found else None
    if not code:
        raise BenchError("core has no room code (admin snapshot and /tv both had none)")
    return str(code)


def run_pick(engine: str, base: str, key: str, timeout: float, song_ids: Iterable[str]) -> list[Any]:
    core = Core(base)
    device = prepare_core(core, key, engine)
    join = {"code": room_code(core), "opId": str(uuid.uuid4()), "name": "Bench", "slot": 1}
    core.ok("POST", "/api/join", join)
    results = []
    for song_id in song_ids:
        name = LIBRARY_NAME[song_id]
        media = wait_for(f"core to index library/{name}", lambda n=name: find_local(core, n), 120)
        if media["partition"] != "results":
            raise BenchError(f"{name} is already {media['partition']} here: start from an empty --home")
        info = sf.info(catalogue.get(song_id).reference_mix)
        length = info.frames / info.samplerate
        load = os.getloadavg()[0]
        started = time.monotonic()
        core.ok("POST", "/api/process", {"mediaId": media["id"]})
        row: dict[str, Any] = {
            "song": song_id, "engine": engine, "worker_device": device, "length_sec": length,
            "load_1min": load,
        }  # fmt: skip
        seen_processing = False
        while True:
            time.sleep(2)
            now = find_local(core, name)
            part = (now or {}).get("partition")
            seen_processing |= part == "processing"
            waited = time.monotonic() - started
            if part == "ready":
                row.update(ready=True, ready_sec=round(waited, 2))
                break
            if part == "results" and (seen_processing or waited > 60):
                row.update(ready=False, error="processing stopped before ready (see the worker log)")
                break
            if waited > timeout:
                row.update(ready=False, error=f"not ready after {timeout:.0f} s")
                break
        print(f"[{engine}] {song_id}: {row.get('ready_sec', row.get('error'))}", flush=True)
        results.append(row)
    return results


# ── cli ────────────────────────────────────────────────────────────────────────────────────────────


def _read(path: str) -> Any:
    with open(path) as f:
        return json.load(f)


def _write(path: str, data: Any) -> None:
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, indent=2)


def main(argv: list[str] | None = None) -> None:
    sys.stdout.reconfigure(line_buffering=True)  # type: ignore[union-attr]
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("machine", "stage", "separate", "align", "pick", "report"):
        p = sub.add_parser(name)
        p.add_argument("--out", required=True, help="the results folder (for stage: core's media folder)")
        if name in ("stage", "separate", "align", "pick"):
            p.add_argument("--songs", nargs="+", default=list(SONG_IDS), choices=SONG_IDS)
        if name in ("separate", "align", "pick"):
            p.add_argument("--engine", choices=ENGINES, required=True)
        if name == "separate":
            p.add_argument("--device", default="cpu", help="roformer's torch device (melband is Metal)")
        if name == "pick":
            p.add_argument("--base", required=True, help="core's URL; the admin key is read from BENCH_KEY")
            p.add_argument("--timeout", type=float, default=3600, help="seconds one song may take")
    args = ap.parse_args(argv)
    out = args.out
    if args.cmd == "stage":
        stage(out, args.songs)
    elif args.cmd == "machine":
        _write(os.path.join(out, "machine.json"), machine_facts())
    elif args.cmd == "separate":
        rows = run_separate(args.engine, args.device, out, args.songs)
        _write(os.path.join(out, f"sep-{args.engine}.json"), rows)
    elif args.cmd == "align":
        rows = run_align(args.engine, out, args.songs)
        _write(os.path.join(out, f"align-{args.engine}.json"), rows)
    elif args.cmd == "pick":
        key = os.environ.get("BENCH_KEY") or ""
        if not key:
            raise BenchError("pick needs core's admin key in BENCH_KEY")
        rows = run_pick(args.engine, args.base, key, args.timeout, args.songs)
        _write(os.path.join(out, f"pick-{args.engine}.json"), rows)
    else:
        sep, pick, align = (_runs(out, kind) for kind in ("sep", "pick", "align"))
        machine_json = os.path.join(out, "machine.json")
        machine = _read(machine_json) if os.path.isfile(machine_json) else {}
        machine["load at end (1/5/15 min)"] = " / ".join(f"{x:.2f}" for x in os.getloadavg())
        text = render(machine, sep, pick, align)
        with open(os.path.join(out, "results-3955.md"), "w") as f:
            f.write(text)
        print(text)
        if not verdict(sep, pick, align)[0]:
            sys.exit(1)


def _runs(out: str, kind: str) -> dict[str, list[dict[str, Any]]]:
    """Each engine's `<kind>-<engine>.json`, for the engines that ran."""
    paths = {e: os.path.join(out, f"{kind}-{e}.json") for e in ENGINES}
    return {e: _read(p) for e, p in paths.items() if os.path.isfile(p)}


if __name__ == "__main__":
    main()
