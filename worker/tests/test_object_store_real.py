"""`ObjectArtifactStore` through real boto3 against a real S3 server, which CI's object-store job starts on
127.0.0.1 (#3976). Skipped without `S3_TEST_ENDPOINT`. Its keys are placeholders, read by `s3_client` from
`S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`: this file never names or logs one.

The fake in test_object_store.py stands in for boto3; this checks the fake's two guesses that matter: what a
HEAD of an absent key raises, and what a listing returns.
"""

from __future__ import annotations

import os
import time
from pathlib import Path

import pytest

from encore_worker.artifacts.local import LocalArtifactStore, Roots
from encore_worker.artifacts.object import ObjectArtifactStore, s3_client
from encore_worker.protocol import frames as f

ENDPOINT = os.environ.get("S3_TEST_ENDPOINT", "")
# The only network it touches is the loopback S3 server CI started.
pytestmark = [
    pytest.mark.skipif(not ENDPOINT, reason="needs S3_TEST_ENDPOINT: CI's object-store job"),
    pytest.mark.allow_network,
]


def _store(media: Path, prefix: str) -> ObjectArtifactStore:
    where = f.MediaBucket(
        bucket=os.environ.get("S3_TEST_BUCKET", "encore-test"),
        endpoint=ENDPOINT,
        region="us-east-1",
        prefix=prefix,
    )
    return ObjectArtifactStore(LocalArtifactStore(Roots.under(str(media))), s3_client(where), where)


async def test_one_box_publishes_and_another_box_hydrates_it(tmp_path: Path) -> None:
    prefix = f"worker-run-{time.time_ns()}/"
    here = _store(tmp_path / "here", prefix)
    source = tmp_path / "vocals.flac"
    source.write_bytes(b"vocals")
    await here.put("derived/stems/m1-vocals.flac", str(source))
    lyrics = tmp_path / "here" / "derived" / "lyrics" / "m1-lrclib-word.json"
    lyrics.parent.mkdir(parents=True)
    lyrics.write_bytes(b"{}")
    await here.placed("derived/lyrics/m1-lrclib-word.json")

    assert await here.exists("derived/stems/m1-vocals.flac")
    assert not await here.exists("derived/stems/m1-absent.flac"), "a HEAD 404 is an answer, not a fault"
    # The box that published it has it current: nothing to fetch back.
    assert await here.hydrate("m1") == 0

    there = _store(tmp_path / "there", prefix)
    assert await there.hydrate("m1") == 2
    assert (tmp_path / "there" / "derived/stems/m1-vocals.flac").read_bytes() == b"vocals"
    assert (tmp_path / "there" / "derived/lyrics/m1-lrclib-word.json").read_bytes() == b"{}"
    assert await there.hydrate("m1") == 0
