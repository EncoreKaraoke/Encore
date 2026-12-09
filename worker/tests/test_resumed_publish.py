"""A run DBOS resumes at boot publishes where core's FIRST welcome says, never before it (#3976).

Resumed outside `_dispatch`, it has no store built for it, and the bucket is unknown until core welcomes
this worker: deciding then would publish only to this box's volume, where a bucket's core never looks.
"""

from __future__ import annotations

import asyncio
import threading
from dataclasses import dataclass, field
from pathlib import Path

import pytest

from encore_worker import __main__ as main
from encore_worker.artifacts.ports import ArtifactStore, ArtifactStoreError
from encore_worker.protocol import frames as f
from encore_worker.steps.records import JobRef
from tests.test_object_store import FakeS3

WHERE = f.MediaBucket(bucket="media", endpoint="http://127.0.0.1:9000", region="us-east-1", prefix="encore/")


@dataclass
class Client:
    """The two fields `_store_for` and `_AfterWelcome` read off the real client."""

    media_bucket: f.MediaBucket | None = None
    heard_core: threading.Event = field(default_factory=threading.Event)


def _job(media: Path) -> JobRef:
    return JobRef(job_id="j1", media_id="m1", media_dir=str(media), source_uri="audio/m1.flac", params={})


async def test_a_resumed_run_publishes_to_the_bucket_core_names_after_it_started(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    s3 = FakeS3()
    monkeypatch.setattr(main, "_clients", {WHERE: s3})
    client = Client()
    store = main._store_of(_job(tmp_path / "media"), client)  # type: ignore[arg-type]
    assert isinstance(store, ArtifactStore)
    source = tmp_path / "vocals.flac"
    source.write_bytes(b"vocals")

    publishing = asyncio.create_task(store.put("derived/stems/m1-vocals.flac", str(source)))
    await asyncio.sleep(0.05)
    assert not publishing.done(), "it published before core said where media goes"
    # Core's first welcome, as the client records it.
    client.media_bucket = WHERE
    client.heard_core.set()
    await asyncio.wait_for(publishing, 10)
    assert s3.objects["encore/derived/stems/m1-vocals.flac"][0] == b"vocals"


async def test_a_resumed_run_on_a_volume_core_publishes_there_once_welcomed(tmp_path: Path) -> None:
    client = Client()
    client.heard_core.set()  # core welcomed this worker and named no bucket
    store = main._store_of(_job(tmp_path / "media"), client)  # type: ignore[arg-type]
    source = tmp_path / "vocals.flac"
    source.write_bytes(b"vocals")
    await store.put("derived/stems/m1-vocals.flac", str(source))
    assert (tmp_path / "media/derived/stems/m1-vocals.flac").read_bytes() == b"vocals"


async def test_no_welcome_in_time_is_a_retryable_publish_failure(tmp_path: Path) -> None:
    store = main._AfterWelcome(_job(tmp_path / "media"), Client(), wait_sec=0.01)  # type: ignore[arg-type]
    with pytest.raises(ArtifactStoreError) as raised:
        await store.exists("derived/stems/m1-vocals.flac")
    assert raised.value.retryable


def test_a_job_dispatch_built_a_store_for_keeps_that_store(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    built = object()
    monkeypatch.setattr(main, "_job_stores", {"j1": built})
    assert main._store_of(_job(tmp_path), Client()) is built  # type: ignore[arg-type]
