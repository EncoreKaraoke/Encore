"""#4679: the 3 fixed songs queued at once through core + worker, at each setting `bench-queue.sh` runs.

`pick` requests all 3 songs together and waits for every one to be ready, sampling memory every 2 s: the
dev.sh process tree's RSS (core, worker and the worker's children, such as demucs-mlx), the machine's used
memory, and swap. `report` turns the pick-*.json files into results-queue.md. Run through bench-queue.sh.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "stem-separation" / "scripts"))
import bench_3955 as b  # noqa: E402  # the stage, sign-in and catalogue helpers #3955's pick uses
import soundfile as sf  # noqa: E402

MIB = 2**20


def _processes() -> dict[int, tuple[int, int]]:
    """pid -> (parent pid, RSS KiB): from `ps` on macOS, from /proc on Linux (which may have no `ps`)."""
    if sys.platform == "darwin":
        table = subprocess.run(["ps", "-axo", "pid=,ppid=,rss="], capture_output=True, text=True).stdout
        rows = (tuple(int(x) for x in line.split()) for line in table.splitlines())
        return {pid: (ppid, kib) for pid, ppid, kib in rows}
    found = {}
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        try:
            status = (entry / "status").read_text()
        except OSError:  # gone between the listing and the read
            continue
        ppid = re.search(r"^PPid:\s+(\d+)", status, re.M)
        rss = re.search(r"^VmRSS:\s+(\d+)", status, re.M)
        found[int(entry.name)] = (int(ppid.group(1)) if ppid else 0, int(rss.group(1)) if rss else 0)
    return found


def _tree_rss_mib(root: int) -> float:
    """RSS of `root` and every process under it."""
    kids: dict[int, list[int]] = {}
    rss: dict[int, int] = {}
    for pid, (ppid, kib) in _processes().items():
        kids.setdefault(ppid, []).append(pid)
        rss[pid] = kib
    total, todo = 0, [root]
    while todo:
        pid = todo.pop()
        total += rss.get(pid, 0)
        todo += kids.get(pid, [])
    return total / 1024


def _system_mib() -> tuple[float, float]:
    """(used memory, swap used) in MiB: vm_stat and vm.swapusage on macOS, /proc/meminfo on Linux."""
    if sys.platform == "darwin":
        stat = subprocess.run(["vm_stat"], capture_output=True, text=True).stdout
        page = int(re.search(r"page size of (\d+)", stat).group(1))  # type: ignore[union-attr]
        pages = {k: int(v) for k, v in re.findall(r'^"?([^:"]+)"?:\s+(\d+)\.', stat, re.M)}
        held = ("Pages active", "Pages wired down", "Pages occupied by compressor")
        used = sum(pages.get(k, 0) for k in held)
        swap = subprocess.run(["sysctl", "-n", "vm.swapusage"], capture_output=True, text=True).stdout
        found = re.search(r"used = ([\d.]+)M", swap)
        return used * page / MIB, float(found.group(1)) if found else 0.0
    meminfo = Path("/proc/meminfo").read_text()
    info = {k: int(v) for k, v in re.findall(r"^(\w+):\s+(\d+) kB", meminfo, re.M)}
    used = info["MemTotal"] - info["MemAvailable"]
    return used / 1024, (info["SwapTotal"] - info["SwapFree"]) / 1024


def run_pick(label: str, base: str, key: str, timeout: float, root: int) -> dict[str, Any]:
    core = b.Core(base)
    b.wait_for("core's /health", lambda: core.call("GET", "/health")[0] == 200, 600)
    core.ok("POST", "/api/admin/session", {"key": key})

    def workers() -> list[dict[str, Any]]:
        data = core.ok("GET", "/api/admin/workers").get("data") or []
        return [w for w in data if w.get("status") in ("idle", "working")]

    device = b.wait_for("a connected worker (see dev-N.log)", workers, 900)[0].get("device") or {}
    join = {"code": b.room_code(core), "opId": str(uuid.uuid4()), "name": "Bench", "slot": 1}
    core.ok("POST", "/api/join", join)
    media = {}
    for song_id in b.SONG_IDS:
        name = b.LIBRARY_NAME[song_id]
        found = b.wait_for(f"core to index library/{name}", lambda n=name: b.find_local(core, n), 120)
        if found["partition"] != "results":
            raise b.BenchError(f"{name} is already {found['partition']}: start from an empty --home")
        media[song_id] = found

    peaks = {"tree_rss_mib": 0.0, "used_mib": 0.0, "swap_mib": 0.0}
    swap_before = _system_mib()[1]
    done = threading.Event()

    def sample() -> None:
        while not done.wait(2):
            used, swap = _system_mib()
            for k, v in (("tree_rss_mib", _tree_rss_mib(root)), ("used_mib", used), ("swap_mib", swap)):
                peaks[k] = max(peaks[k], v)

    threading.Thread(target=sample, daemon=True).start()
    load = os.getloadavg()[0]
    started = time.monotonic()
    for song_id in b.SONG_IDS:
        core.ok("POST", "/api/process", {"mediaId": media[song_id]["id"]})
    songs: dict[str, Any] = {}
    while len(songs) < len(b.SONG_IDS):
        time.sleep(2)
        waited = time.monotonic() - started
        for song_id in b.SONG_IDS:
            if song_id in songs:
                continue
            part = (b.find_local(core, b.LIBRARY_NAME[song_id]) or {}).get("partition")
            length = sf.info(b.catalogue.get(song_id).reference_mix).duration
            if part == "ready":
                songs[song_id] = {"ready": True, "ready_sec": round(waited, 1), "length_sec": length}
                print(f"[{label}] {song_id}: ready at {waited:.0f} s", flush=True)
            elif part == "results" and waited > 60:
                songs[song_id] = {"ready": False, "error": "processing stopped before ready (see the log)"}
            elif waited > timeout:
                songs[song_id] = {"ready": False, "error": f"not ready after {timeout:.0f} s"}
    done.set()
    readies = [s["ready_sec"] for s in songs.values() if s.get("ready")]
    return {
        "label": label,
        "device": str(device.get("gpu") or device.get("kind") or "unknown"),
        "load_1min": load,
        "songs": songs,
        "all_ready_sec": max(readies) if len(readies) == len(songs) else None,
        "swap_before_mib": round(swap_before),
        **{k: round(v) for k, v in peaks.items()},
    }


def report(out: Path) -> str:
    # In run order, so "vs first" compares against the first setting bench-queue.sh ran (the shipped one).
    files = sorted(out.glob("pick-*.json"), key=lambda p: p.stat().st_mtime)
    runs = [json.loads(p.read_text()) for p in files]
    first = runs[0]["all_ready_sec"] if runs else None
    facts = b.machine_facts()
    lines = [
        "## bench-queue (#4679): the 3 fixed songs queued at once",
        "",
        ", ".join(f"{k} {facts[k]}" for k in ("machine", "chip", "RAM", "OS", "encore")),
        "",
        "| setting | device | all 3 ready, s | vs first | chosen / flyaway / mayday, s | peak tree RSS, MiB "
        "| peak used, MiB | swap before -> peak, MiB | load |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for r in runs:
        each = " / ".join(str(r["songs"][s].get("ready_sec", "fail")) for s in b.SONG_IDS)
        whole = r["all_ready_sec"]
        vs = f"{(whole / first - 1) * 100:+.0f}%" if whole and first else "-"
        lines.append(
            f"| {r['label']} | {r['device']} | {whole or 'fail'} | {vs} | {each} | {r['tree_rss_mib']} "
            f"| {r['used_mib']} | {r['swap_before_mib']} -> {r['swap_mib']} | {r['load_1min']:.1f} |"
        )
    lines += [
        "",
        "GO for a higher auto concurrency on this device: all 3 ready sooner, every song ready, and swap "
        "not growing by more than a few hundred MiB (unified memory under pressure slows everything).",
    ]
    text = "\n".join(lines) + "\n"
    (out / "results-queue.md").write_text(text)
    return text


def main() -> None:
    sys.stdout.reconfigure(line_buffering=True)  # type: ignore[union-attr]
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("pick")
    p.add_argument("--label", required=True)
    p.add_argument("--base", required=True)
    p.add_argument("--timeout", type=float, default=3600)
    p.add_argument("--root", type=int, required=True, help="dev.sh's pid: its tree's RSS is sampled")
    p.add_argument("--out", required=True)
    r = sub.add_parser("report")
    r.add_argument("--out", required=True)
    args = ap.parse_args()
    out = Path(args.out)
    if args.cmd == "pick":
        result = run_pick(args.label, args.base, os.environ["BENCH_KEY"], args.timeout, args.root)
        safe = re.sub(r"[^A-Za-z0-9=._-]", "_", args.label)
        (out / f"pick-{safe}.json").write_text(json.dumps(result, indent=2))
        if result["all_ready_sec"] is None:
            raise SystemExit(f"bench-queue: not every song was ready under {args.label}")
    else:
        print(report(out))


if __name__ == "__main__":
    main()
