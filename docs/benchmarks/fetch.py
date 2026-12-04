#!/usr/bin/env python3
"""Fetch the benchmark data kept out of git, from the `bench-data-v1` release, and verify it.

    python3 docs/benchmarks/fetch.py            # the artist's stems, into benchmark-songs/<song>/
    python3 docs/benchmarks/fetch.py --cases    # also forced-alignment/results/*.cases.jsonl
    python3 docs/benchmarks/fetch.py --check    # verify what is here, download nothing

Every file is checked against the sha256 in `bench-data.json`; a file already present with the right hash is
skipped, and a download that does not match is deleted rather than left half-trusted. Standard library only.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import tarfile
import tempfile
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
MANIFEST = os.path.join(HERE, "bench-data.json")
CHUNK = 1 << 20


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while block := f.read(CHUNK):
            h.update(block)
    return h.hexdigest()


def download(url: str, dest: str, entry: dict) -> None:
    """Download to a temp file beside `dest`, verify size and hash, then move it into place."""
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    fd, part = tempfile.mkstemp(dir=os.path.dirname(dest), suffix=".part")
    try:
        with os.fdopen(fd, "wb") as out, urllib.request.urlopen(url) as resp:
            while block := resp.read(CHUNK):
                out.write(block)
        got = os.path.getsize(part)
        if got != entry["bytes"]:
            raise SystemExit(f"{url}: got {got} bytes, expected {entry['bytes']}")
        digest = sha256(part)
        if digest != entry["sha256"]:
            raise SystemExit(f"{url}: sha256 {digest}, expected {entry['sha256']}")
        os.replace(part, dest)
    finally:
        if os.path.exists(part):
            os.remove(part)


def fetch(root: str, base_url: str, songs: list[dict], cases: dict | None, check: bool) -> int:
    """Returns the number of files missing or wrong (only ever non-zero with `check`)."""
    bad = 0
    for entry in songs:
        dest = os.path.join(root, entry["path"])
        if os.path.isfile(dest) and sha256(dest) == entry["sha256"]:
            print(f"ok       {entry['path']}")
            continue
        if check:
            print(f"MISSING  {entry['path']}" if not os.path.exists(dest) else f"BAD      {entry['path']}")
            bad += 1
            continue
        print(f"fetch    {entry['path']}")
        download(f"{base_url}/{entry['asset']}", dest, entry)
    if cases is not None and not check:
        target = os.path.join(root, cases["path"])
        with tempfile.TemporaryDirectory() as tmp:
            archive = os.path.join(tmp, cases["asset"])
            print(f"fetch    {cases['asset']} -> {cases['path']}/")
            download(f"{base_url}/{cases['asset']}", archive, cases)
            with tarfile.open(archive, "r:gz") as tar:
                tar.extractall(target, filter="data")
    return bad


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--cases", action="store_true", help="also fetch the forced-alignment per-case digests")
    ap.add_argument("--check", action="store_true", help="verify the stems already here; download nothing")
    args = ap.parse_args(argv)
    with open(MANIFEST, encoding="utf-8") as f:
        manifest = json.load(f)
    bad = fetch(HERE, manifest["release"], manifest["songs"], manifest["cases"] if args.cases else None, args.check)
    if bad:
        print(f"{bad} file(s) missing or wrong; run without --check to fetch them", file=sys.stderr)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
