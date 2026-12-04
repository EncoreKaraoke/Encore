"""docs/benchmarks/fetch.py: the stems and cases kept out of git come back verified, or not at all.

Served from a file:// directory, so no network. The committed manifest itself is checked for shape only.
"""

from __future__ import annotations

import hashlib
import importlib.util
import io
import json
import tarfile
from pathlib import Path
from typing import Any

import pytest

BENCH = Path(__file__).resolve().parents[2] / "docs" / "benchmarks"
_spec = importlib.util.spec_from_file_location("bench_fetch", BENCH / "fetch.py")
assert _spec and _spec.loader
fetch = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(fetch)


def _entry(path: str, asset: str, data: bytes) -> dict[str, Any]:
    return {"path": path, "asset": asset, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def _serve(tmp_path: Path, assets: dict[str, bytes]) -> str:
    served = tmp_path / "release"
    served.mkdir()
    for name, data in assets.items():
        (served / name).write_bytes(data)
    return served.as_uri()


def test_fetches_verifies_and_skips_what_is_already_right(tmp_path: Path) -> None:
    data = b"RIFF stem bytes"
    song = _entry("benchmark-songs/s/01 Vox.wav", "s--01-Vox.wav", data)
    root = tmp_path / "root"
    url = _serve(tmp_path, {"s--01-Vox.wav": data})

    assert fetch.fetch(str(root), url, [song], None, check=False) == 0
    assert (root / song["path"]).read_bytes() == data
    assert fetch.fetch(str(root), url, [song], None, check=True) == 0
    assert list((root / "benchmark-songs" / "s").iterdir()) == [root / song["path"]]


def test_a_wrong_download_is_refused_and_leaves_nothing(tmp_path: Path) -> None:
    song = _entry("benchmark-songs/s/01 Vox.wav", "s--01-Vox.wav", b"the real stem")
    root = tmp_path / "root"
    url = _serve(tmp_path, {"s--01-Vox.wav": b"the real stex"})

    with pytest.raises(SystemExit, match="sha256"):
        fetch.fetch(str(root), url, [song], None, check=False)
    assert list((root / "benchmark-songs" / "s").iterdir()) == []


def test_check_counts_missing_and_corrupt_files(tmp_path: Path) -> None:
    a = _entry("benchmark-songs/s/a.wav", "s--a.wav", b"a")
    b = _entry("benchmark-songs/s/b.wav", "s--b.wav", b"b")
    root = tmp_path / "root"
    (root / "benchmark-songs" / "s").mkdir(parents=True)
    (root / a["path"]).write_bytes(b"not a")

    assert fetch.fetch(str(root), "file:///nowhere", [a, b], None, check=True) == 2


def test_cases_archive_unpacks_into_results(tmp_path: Path) -> None:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        body = b'{"case": 1}\n'
        info = tarfile.TarInfo("w1-run_align.cases.jsonl")
        info.size = len(body)
        tar.addfile(info, io.BytesIO(body))
    archive = buf.getvalue()
    cases = _entry("forced-alignment/results", "cases.tar.gz", archive)
    root = tmp_path / "root"

    fetch.fetch(str(root), _serve(tmp_path, {"cases.tar.gz": archive}), [], cases, check=False)
    assert (root / "forced-alignment/results/w1-run_align.cases.jsonl").read_bytes() == b'{"case": 1}\n'


def test_the_committed_manifest_names_every_stem_once() -> None:
    manifest = json.loads((BENCH / "bench-data.json").read_text(encoding="utf-8"))
    assert manifest["release"].endswith("/releases/download/bench-data-v1")
    paths = [s["path"] for s in manifest["songs"]]
    assets = [s["asset"] for s in manifest["songs"]] + [manifest["cases"]["asset"]]
    assert len(paths) == 13 and len(set(paths)) == 13 and len(set(assets)) == 14
    assert all(p.startswith("benchmark-songs/") and p.endswith(".wav") for p in paths)
    assert all(" " not in a and len(s["sha256"]) == 64 for s in manifest["songs"] for a in [s["asset"]])
