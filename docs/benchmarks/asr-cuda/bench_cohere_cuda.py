#!/usr/bin/env python
"""#4679: Cohere Transcribe in float16 on a CUDA card against whisper base, to set the worker's VRAM gate.

Run by `bench-cohere-cuda.sh` in the worker venv, from `worker/`. `machine` records the card, `vram` times
the worker's own Cohere on the 3 fixed songs' vocals at each batch and reads the card's peak, `wer` scores an
engine's transcript of the Jamendo 20 vocals against their truth, `pick` times each song through a running
core to ready and scores the lyrics it published against the songs' truth lines, and `report` writes the
tables and the GO/NO-GO line with the numbers to set (`COHERE_CUDA_VRAM_GB`, `COHERE_CUDA_BATCH`).
"""

from __future__ import annotations

import argparse
import difflib
import glob
import json
import math
import os
import platform
import subprocess
import sys
import threading
import time
import unicodedata
import uuid
from collections.abc import Callable, Iterable, Mapping
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[3]
for sub in ("stem-separation", "forced-alignment"):
    path = str(REPO / "docs" / "benchmarks" / sub / "scripts")
    if path not in sys.path:
        sys.path.insert(0, path)

import bench_3955 as b3  # noqa: E402 - the 3 fixed songs' library, core client and stem checks
import e2e_lib as lib  # noqa: E402 - the songs' truth
import songs as catalogue  # noqa: E402

ENGINES = ("whisper", "cohere")
BATCHES = (1, 2, 4)
SONG_IDS = b3.SONG_IDS
#: Card VRAM kept free beside the worker's measured peak: the desktop, the driver, a browser on the same card.
GATE_HEADROOM_GIB = 1.0
#: A truth line is on time when its first word lands this close to the truth's start, as #3955 scores it.
ON_TIME_SEC = 0.5
#: ...and a gross miss beyond this.
GROSS_SEC = 2.0
#: GO needs the alignment judged on at least this many songs, so excluded truth cannot leave one or none.
MIN_SCORED_SONGS = 2


class BenchError(SystemExit):
    def __init__(self, message: str) -> None:
        super().__init__(f"bench-cohere-cuda: {message}")


# ── the card ──────────────────────────────────────────────────────────────────────────────────────


def _smi(query: str) -> list[str]:
    out = subprocess.run(
        ["nvidia-smi", f"--query-gpu={query}", "--format=csv,noheader,nounits", "-i", "0"],
        capture_output=True, text=True, check=True, timeout=30,
    )  # fmt: skip
    return [cell.strip() for cell in out.stdout.strip().splitlines()[0].split(",")]


def card_used_gib() -> float:
    """The card's used memory, every process on it counted: CTranslate2's whisper is not torch's to report."""
    return float(_smi("memory.used")[0]) / 1024


class Peak:
    """The card's used memory sampled every 0.2 s while open, above `idle` (what it held when opened, unless
    given: a pick's worker starts before the sampling does)."""

    def __init__(self, idle: float | None = None) -> None:
        self.base = card_used_gib() if idle is None else idle
        self.top = self.base
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)

    def _run(self) -> None:
        while not self._stop.wait(0.2):
            try:
                self.top = max(self.top, card_used_gib())
            except (OSError, subprocess.SubprocessError, ValueError):
                pass

    def __enter__(self) -> Peak:
        self._thread.start()
        return self

    def __exit__(self, *_: object) -> None:
        self._stop.set()
        self._thread.join()

    @property
    def gib(self) -> float:
        return round(self.top - self.base, 2)


def machine_facts() -> dict[str, Any]:
    import torch  # noqa: PLC0415

    name, total, driver = _smi("name,memory.total,driver_version")
    vram = round(torch.cuda.get_device_properties(0).total_memory / 2**30, 2)
    return {
        "card": name, "card VRAM (GiB, torch)": vram, "card VRAM (MiB, nvidia-smi)": total,
        "driver": driver, "torch": torch.__version__, "cuda": torch.version.cuda,
        "platform": platform.platform(), "commit": _git("rev-parse", "--short", "HEAD"),
    }  # fmt: skip


def _git(*argv: str) -> str:
    return subprocess.run(["git", *argv], cwd=REPO, capture_output=True, text=True).stdout.strip()


# ── text ──────────────────────────────────────────────────────────────────────────────────────────


def tokens(text: str) -> list[str]:
    """asr_swap.py's tokens: NFKC, lower case, letters, digits and apostrophes."""
    folded = unicodedata.normalize("NFKC", text).lower()
    return "".join(ch if ch == "'" or unicodedata.category(ch)[0] in "LN" else " " for ch in folded).split()


def edits(ref: list[str], hyp: list[str]) -> int:
    row = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        prev, row[0] = row[0], i
        for j, h in enumerate(hyp, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (r != h))
    return row[-1]


def score_lines(doc: Mapping[str, Any] | None, truth: Iterable[Any]) -> dict[str, Any]:
    """A published lyrics document against a song's truth lines: WER over the words, and per truth line
    whether its first word was published (matched in order) and how far from the truth's start it landed."""
    lines = [(tokens(t.text), float(t.start)) for t in truth]
    ref = [w for said, _ in lines for w in said]
    hyp: list[tuple[str, float]] = []
    for line in (doc or {}).get("lines") or []:
        for w in line.get("words") or []:
            hyp += [(t, float(w["start"])) for t in tokens(str(w["word"]))[:1]]
    match: dict[int, int] = {}
    blocks = difflib.SequenceMatcher(None, ref, [w for w, _ in hyp], autojunk=False).get_matching_blocks()
    for a, b, size in blocks:
        match.update({a + k: b + k for k in range(size)})
    on_time = gross = missing = 0
    at = 0
    for said, start in lines:
        if said:
            got = match.get(at)
            if got is None:
                missing += 1
            else:
                off = abs(hyp[got][1] - start)
                on_time += off <= ON_TIME_SEC
                gross += off > GROSS_SEC
        at += len(said)
    scored = sum(1 for said, _ in lines if said)
    return {
        "lines": scored, "on_time": on_time, "gross": gross, "missing": missing,
        "wer": round(edits(ref, [w for w, _ in hyp]) / max(1, len(ref)), 4),
    }  # fmt: skip


# ── engines ───────────────────────────────────────────────────────────────────────────────────────


def transcriber(engine: str, batch: int) -> Any:
    from encore_worker.adapters import ml  # noqa: PLC0415

    whisper = ml.build_transcriber(device="cuda", checkpoint="base", compute="float16")
    if engine == "whisper":
        return whisper
    return ml.build_cohere_transcriber(whisper, batch=batch, device="cuda")


def text_of(heard: Any) -> str:
    return " ".join(str(s["text"]) for s in heard.segments)


def run_vram() -> list[dict[str, Any]]:
    """The worker's Cohere at each batch on the 3 songs' reference vocals: seconds and the card's peak, the
    first batch's pass paying the load. A batch that runs out of memory is a row saying so."""
    import torch  # noqa: PLC0415

    rows = []
    for batch in BATCHES:
        row: dict[str, Any] = {"batch": batch}
        try:
            with Peak() as peak:
                t = transcriber("cohere", batch)
                t.warm()
                took, texts = 0.0, {}
                for song in SONG_IDS:
                    began = time.perf_counter()
                    texts[song] = text_of(t.transcribe(catalogue.get(song).reference_vocals, language="en"))
                    took += time.perf_counter() - began
            row.update(peak_gib=peak.gib, seconds=round(took, 1), texts=texts)
        except torch.cuda.OutOfMemoryError as oom:
            row.update(error=f"out of memory: {str(oom)[:160]}")
        print(f"[vram] batch {batch}: {row.get('peak_gib', row.get('error'))} GiB, {row.get('seconds')} s")
        rows.append(row)
        _release()
    return rows


def _release() -> None:
    """Free every loaded model, so the next measurement starts from an empty card."""
    import gc  # noqa: PLC0415

    import torch  # noqa: PLC0415

    from encore_worker.adapters import ml  # noqa: PLC0415

    ml._MODELS.clear()
    gc.collect()
    torch.cuda.empty_cache()


def run_wer(engine: str, batch: int, root: Path) -> dict[str, Any]:
    """`engine`'s transcript of each Jamendo vocals stem, in English as the corpus is, against its truth."""
    songs = [s for s in lib.discover(root) if s.group == lib.JAMENDO]
    if len(songs) < 20:
        raise BenchError(f"{len(songs)} Jamendo songs with vocals under {root}/jamendo, expected 20")
    t = transcriber(engine, batch)
    t.transcribe(str(songs[0].vocals), language="en")  # warm: the first call pays the load
    errors = words = 0
    took = 0.0
    for song in songs:
        began = time.perf_counter()
        heard = t.transcribe(str(song.vocals), language="en")
        took += time.perf_counter() - began
        ref = [w for line in song.truth for w in tokens(line.text)]
        errors += edits(ref, tokens(text_of(heard)))
        words += len(ref)
    _release()
    wer = round(errors / max(1, words), 4)
    print(f"[wer] {engine}: {100 * wer:.1f}% over {words} words, {took:.0f} s")
    return {"engine": engine, "batch": batch, "songs": len(songs), "words": words, "wer": wer,
            "seconds": round(took, 1)}  # fmt: skip


def run_pick(
    engine: str, base: str, key: str, home: str, timeout: float, idle: float
) -> list[dict[str, Any]]:
    """Each song picked alone through core to ready, the card's peak above `idle` read throughout, and the
    lyrics it published scored against the song's truth lines."""
    core = b3.Core(base)
    with Peak(idle) as peak:
        b3.wait_for("core's /health", lambda: core.call("GET", "/health")[0] == 200, 600)
        core.ok("POST", "/api/admin/session", {"key": key})

        def workers() -> list[dict[str, Any]]:
            data = core.ok("GET", "/api/admin/workers").get("data") or []
            return [w for w in data if w.get("status") in ("idle", "working")]

        b3.wait_for("a connected worker (see dev-<engine>.log)", workers, 900)
        core.ok("POST", "/api/join", {"code": b3.room_code(core), "opId": str(uuid.uuid4()), "name": "Bench",
                                      "slot": 1})  # fmt: skip
        truth = {s.slug: s for s in lib.discover(lib.bench_root()) if s.slug in SONG_IDS}
        rows = []
        for song in SONG_IDS:
            name = b3.LIBRARY_NAME[song]
            media = b3.wait_for(f"core to index library/{name}", lambda n=name: b3.find_local(core, n), 120)
            started = time.monotonic()
            core.ok("POST", "/api/process", {"mediaId": media["id"]})
            row: dict[str, Any] = {"song": song, "engine": engine, "load_1min": os.getloadavg()[0]}
            while True:
                time.sleep(2)
                part = (b3.find_local(core, name) or {}).get("partition")
                waited = time.monotonic() - started
                if part == "ready":
                    row.update(ready=True, ready_sec=round(waited, 1))
                    break
                if waited > timeout or (part == "results" and waited > 60):
                    row.update(ready=False, error="not ready (see the worker log)")
                    break
            row.update(_published(home, media["id"], truth[song]))
            print(f"[pick {engine}] {song}: {row.get('ready_sec', row.get('error'))} s, {row.get('on_time')}"
                  f"/{row.get('lines')} lines on time, WER {row.get('wer')}")  # fmt: skip
            rows.append(row)
    for row in rows:
        row["peak_gib"] = peak.gib
    return rows


def _published(home: str, media_id: str, song: Any) -> dict[str, Any]:
    import soundfile as sf  # noqa: PLC0415

    derived = os.path.join(home, "media", "derived")
    found = sorted(glob.glob(os.path.join(derived, "lyrics", f"{media_id}-*.json")))
    doc = json.loads(Path(found[0]).read_text(encoding="utf-8")) if found else None
    stems = sorted(glob.glob(os.path.join(derived, "stems", f"{media_id}-*.flac")))
    level = {p: b3.rms_dbfs(sf.read(p, dtype="float32")[0]) for p in stems}
    quiet = [os.path.basename(p) for p in stems if level[p] < b3.SILENT_DBFS]
    return {**score_lines(doc, song.truth), "published": doc is not None, "excluded": song.accuracy_excluded,
            "stems": len(stems), "silent_stems": quiet}  # fmt: skip


# ── verdict ───────────────────────────────────────────────────────────────────────────────────────


def pick_batch(vram: list[dict[str, Any]], whisper_peak: float, card: float) -> int:
    """The fastest measured batch whose Cohere peak, with the whisper worker's beside it, leaves the
    headroom."""
    room = card - whisper_peak - GATE_HEADROOM_GIB
    fits = [r for r in vram if "error" not in r and r["peak_gib"] <= room]
    return min(fits, key=lambda r: r["seconds"])["batch"] if fits else 1


def gate_for(peak: float) -> float:
    """The VRAM gate: the Cohere worker's measured peak plus the headroom, up to the next half GiB."""
    return math.ceil(2 * (peak + GATE_HEADROOM_GIB)) / 2


def worse(pick: Mapping[str, list[dict[str, Any]]]) -> list[str]:
    """Where Cohere's lyrics align WORSE than whisper's on a song the truth scores: fewer lines on time, more
    gross misses, or more truth lines it never published. Empty: equal or better everywhere."""
    found = []
    for c in pick["cohere"]:
        w = next(r for r in pick["whisper"] if r["song"] == c["song"])
        if c.get("excluded"):
            continue
        for key, more in (("on_time", False), ("gross", True), ("missing", True)):
            if (c[key] > w[key]) if more else (c[key] < w[key]):
                found.append(f"{c['song']}: {key} {c[key]} vs whisper {w[key]}")
    return found


def verdict(runs: Mapping[str, Any], card: float) -> tuple[bool, str]:
    pick, wer = runs["pick"], runs["wer"]
    reasons = []
    for engine in ENGINES:
        rows = pick.get(engine) or []
        ready = sum(1 for r in rows if r.get("ready") and r.get("published"))
        if ready < len(SONG_IDS):
            reasons.append(f"{engine}: {ready}/{len(SONG_IDS)} songs ready with lyrics")
        for r in rows:
            if r.get("silent_stems"):
                reasons.append(f"{engine} {r['song']}: silent {', '.join(r['silent_stems'])}")
        if engine not in wer:
            reasons.append(f"{engine}: no Jamendo WER")
    if reasons:
        return False, "NO-GO: " + "; ".join(reasons)
    cohere_wer, whisper_wer = wer["cohere"]["wer"], wer["whisper"]["wer"]
    if cohere_wer >= whisper_wer:
        return False, f"NO-GO: Cohere's Jamendo WER {cohere_wer:.1%} is not below whisper's {whisper_wer:.1%}"
    scored = sum(1 for r in pick["cohere"] if not r.get("excluded"))
    if scored < MIN_SCORED_SONGS:
        return False, f"NO-GO: alignment judged on {scored} songs, GO needs {MIN_SCORED_SONGS}"
    if bad := worse(pick):
        return False, "NO-GO: Cohere's lyrics align worse: " + "; ".join(bad)
    gate = gate_for(pick["cohere"][0]["peak_gib"])
    if gate > card:
        return False, f"NO-GO: the gate {gate:.1f} GiB is over this card's {card:.1f} GiB"
    batch = pick["cohere"][0]["batch"]
    return True, (f"GO: set COHERE_CUDA_VRAM_GB = {gate:.1f} and COHERE_CUDA_BATCH = {batch} in "
                  f"worker/encore_worker/host/hardware.py (Jamendo WER {cohere_wer:.1%} vs "
                  f"{whisper_wer:.1%}, alignment equal or better on every scored song)")  # fmt: skip


def render(machine: Mapping[str, Any], runs: Mapping[str, Any]) -> str:
    card = float(machine.get("card VRAM (GiB, torch)") or 0)
    _, line = verdict(runs, card)
    out = ["# #4679: Cohere on CUDA against whisper base", "", "| | |", "| --- | --- |"]
    out += [f"| {k} | {v} |" for k, v in machine.items()]
    out += ["", "## Cohere alone, the 3 songs' vocals", "",
            "| batch | card peak (GiB) | seconds | text as batch 1 |",
            "| --- | --- | --- | --- |"]  # fmt: skip
    first: Mapping[str, Any] = next((r for r in runs["vram"] if "texts" in r), {})
    for r in runs["vram"]:
        same = "-" if "texts" not in r else ("yes" if r["texts"] == first.get("texts") else "NO")
        peak = r.get("peak_gib", r.get("error"))
        out.append(f"| {r['batch']} | {peak} | {r.get('seconds', '-')} | {same} |")
    out += ["", "## Jamendo 20, ASR text alone", "",
            "| engine | batch | WER | words | seconds |", "| --- | --- | --- | --- | --- |"]  # fmt: skip
    for w in runs["wer"].values():
        out.append(f"| {w['engine']} | {w['batch']} | {w['wer']:.1%} | {w['words']} | {w['seconds']} |")
    out += ["", "## Pick to ready, each song alone", "",
            "| engine | song | ready | x length | lines on time | gross | missing | WER | card peak (GiB) |",
            "| --- | --- | --- | --- | --- | --- | --- | --- | --- |"]  # fmt: skip
    for engine in ENGINES:
        for r in runs["pick"].get(engine) or []:
            length = _length(r["song"])
            x = f"{r['ready_sec'] / length:.3f}" if r.get("ready_sec") else "-"
            mark = " (truth excluded)" if r.get("excluded") else ""
            ready = r.get("ready_sec", r.get("error"))
            out.append(f"| {engine} | {r['song']}{mark} | {ready} | {x} | {r['on_time']}/{r['lines']} | "
                       f"{r['gross']} | {r['missing']} | {r['wer']:.1%} | {r['peak_gib']} |")  # fmt: skip
    out += ["", f"**{line}**", ""]
    return "\n".join(out)


def _length(song: str) -> float:
    import soundfile as sf  # noqa: PLC0415

    info = sf.info(catalogue.get(song).reference_mix)
    return float(info.frames) / float(info.samplerate)


# ── cli ───────────────────────────────────────────────────────────────────────────────────────────


def _read(path: str) -> Any:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _write(path: str, data: Any) -> None:
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(data, indent=2), encoding="utf-8")


def main(argv: list[str] | None = None) -> None:
    sys.stdout.reconfigure(line_buffering=True)  # type: ignore[union-attr]
    ap = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    ap.add_argument("cmd", choices=("machine", "card", "vram", "batch", "wer", "pick", "report"))
    ap.add_argument("--out", required=True)
    ap.add_argument("--engine", choices=ENGINES)
    ap.add_argument("--batch", type=int, default=1)
    ap.add_argument("--base", help="core's URL for pick; the admin key is read from BENCH_KEY")
    ap.add_argument("--home", help="the dev.sh --home the pick's core and worker run in")
    ap.add_argument("--timeout", type=float, default=3600)
    ap.add_argument("--idle", type=float, help="GiB the card held before the pick's worker started")
    a = ap.parse_args(argv)
    at: Callable[[str], str] = lambda name: os.path.join(a.out, name)  # noqa: E731
    if a.cmd == "machine":
        _write(at("machine.json"), machine_facts())
    elif a.cmd == "card":
        print(f"{card_used_gib():.3f}")
    elif a.cmd == "vram":
        _write(at("vram.json"), run_vram())
    elif a.cmd == "batch":
        # For the Cohere pick: the batch that fits beside the whisper worker's measured peak.
        whisper_peak = _read(at("pick-whisper.json"))[0]["peak_gib"]
        card = float(_read(at("machine.json"))["card VRAM (GiB, torch)"])
        print(pick_batch(_read(at("vram.json")), whisper_peak, card))
    elif a.cmd == "wer":
        _write(at(f"wer-{a.engine}.json"), run_wer(a.engine, a.batch, lib.bench_root()))
    elif a.cmd == "pick":
        key = os.environ.get("BENCH_KEY") or ""
        if not (key and a.base and a.home and a.engine and a.idle is not None):
            raise BenchError("pick needs --engine, --base, --home, --idle and core's admin key in BENCH_KEY")
        rows = run_pick(a.engine, a.base, key, a.home, a.timeout, a.idle)
        for r in rows:
            r["batch"] = a.batch
        _write(at(f"pick-{a.engine}.json"), rows)
    else:
        runs = {
            "vram": _read(at("vram.json")),
            "wer": {e: _read(at(f"wer-{e}.json")) for e in ENGINES if os.path.isfile(at(f"wer-{e}.json"))},
            "pick": {e: _read(at(f"pick-{e}.json")) for e in ENGINES if os.path.isfile(at(f"pick-{e}.json"))},
        }
        machine = _read(at("machine.json"))
        text = render(machine, runs)
        Path(at("results-cohere-cuda.md")).write_text(text, encoding="utf-8")
        print(text)
        if not verdict(runs, float(machine.get("card VRAM (GiB, torch)") or 0))[0]:
            sys.exit(1)


if __name__ == "__main__":
    main()
