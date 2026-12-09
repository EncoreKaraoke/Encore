"""`ObjectArtifactStore`: a worker that shares no volume with core publishes into a bucket (#3976).

Against a fake S3 client, so nothing here reaches a network. The keys in it are placeholders: no test may
carry a real credential, and none needs one.
"""

from __future__ import annotations

import asyncio
import os
import threading
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from encore_worker.artifacts import keys
from encore_worker.artifacts.local import LocalArtifactStore, Roots
from encore_worker.artifacts.object import ObjectArtifactStore, s3_client
from encore_worker.artifacts.ports import ArtifactStore, ArtifactStoreError
from encore_worker.protocol import frames as f

WHERE = f.MediaBucket(bucket="media", endpoint="http://127.0.0.1:9000", region="us-east-1", prefix="encore/")


class Missing(Exception):
    """What boto3 raises for an absent key: a ClientError whose `response` names the code."""

    def __init__(self, code: str = "404") -> None:
        super().__init__(code)
        self.response = {"Error": {"Code": code}}


class FakeS3:
    """The four boto3 calls the store makes, over a dict of key -> (bytes, LastModified)."""

    def __init__(self, page: int = 1000) -> None:
        self.objects: dict[str, tuple[bytes, datetime]] = {}
        self.page = page
        self.downloads: list[str] = []
        self.fail_upload: Exception | None = None
        self.fail_head: Exception | None = None

    def add(self, key: str, body: bytes, at: float | None = None) -> None:
        self.objects[key] = (body, datetime.fromtimestamp(time.time() if at is None else at, tz=UTC))

    def upload_file(self, Filename: str, Bucket: str, Key: str) -> None:  # noqa: N803 - boto3's names
        assert Bucket == WHERE.bucket
        if self.fail_upload is not None:
            raise self.fail_upload
        self.add(Key, Path(Filename).read_bytes())

    def download_file(self, Bucket: str, Key: str, Filename: str) -> None:  # noqa: N803
        self.downloads.append(Key)
        Path(Filename).write_bytes(self.objects[Key][0])

    def head_object(self, *, Bucket: str, Key: str) -> dict[str, Any]:  # noqa: N803
        if self.fail_head is not None:
            raise self.fail_head
        if Key not in self.objects:
            raise Missing()
        body, at = self.objects[Key]
        return {"ContentLength": len(body), "LastModified": at}

    def list_objects_v2(self, **kw: Any) -> dict[str, Any]:
        names = sorted(k for k in self.objects if k.startswith(kw["Prefix"]))
        start = int(kw.get("ContinuationToken", "0"))
        chunk = names[start : start + self.page]
        more = start + self.page < len(names)
        page: dict[str, Any] = {
            "Contents": [
                {"Key": k, "Size": len(self.objects[k][0]), "LastModified": self.objects[k][1]} for k in chunk
            ],
            "IsTruncated": more,
        }
        if more:
            page["NextContinuationToken"] = str(start + self.page)
        return page


@pytest.fixture
def media(tmp_path: Path) -> Path:
    return tmp_path / "media"


@pytest.fixture
def s3() -> FakeS3:
    return FakeS3()


@pytest.fixture
def store(media: Path, s3: FakeS3) -> ObjectArtifactStore:
    return ObjectArtifactStore(LocalArtifactStore(Roots.under(str(media))), s3, WHERE)


def a_file(path: Path, content: bytes = b"bytes") -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    return str(path)


def test_it_satisfies_the_port(store: ObjectArtifactStore) -> None:
    assert isinstance(store, ArtifactStore)


# ── publishing ───────────────────────────────────────────────────────────────────────────────────


async def test_put_lands_on_this_box_and_in_the_bucket_under_cores_key(
    tmp_path: Path, media: Path, s3: FakeS3, store: ObjectArtifactStore
) -> None:
    ref = "derived/stems/m1-vocals.flac"
    await store.put(ref, a_file(tmp_path / "scratch" / "v.flac", b"vocals"))
    assert (media / ref).read_bytes() == b"vocals"
    assert s3.objects[f"encore/{ref}"][0] == b"vocals"
    # Stamped no older than the bucket's copy, so the next hydrate here does not fetch it back.
    assert os.path.getmtime(media / ref) >= s3.objects[f"encore/{ref}"][1].timestamp()
    assert await store.hydrate("m1") == 0


async def test_a_file_published_while_another_jobs_hydrate_runs_is_not_dropped(
    tmp_path: Path, media: Path, s3: FakeS3, store: ObjectArtifactStore
) -> None:
    """The move into place keeps the scratch file's mtime. An hour-old separation output, landed but not yet
    uploaded, would read to a hydrate as a file the bucket dropped long ago, and be deleted mid-publish."""
    scratch = a_file(tmp_path / "work" / "vocals.flac", b"vocals")
    os.utime(scratch, (time.time() - 3600, time.time() - 3600))
    uploading, release = threading.Event(), threading.Event()
    upload = s3.upload_file

    def held(Filename: str, Bucket: str, Key: str) -> None:  # noqa: N803
        uploading.set()
        assert release.wait(10), "the test never released the upload"
        upload(Filename, Bucket, Key)

    s3.upload_file = held  # type: ignore[method-assign]
    publishing = asyncio.create_task(store.put("derived/stems/m1-vocals.flac", scratch))
    try:
        assert await asyncio.to_thread(uploading.wait, 10), "the upload never started"
        # The other job's hydrate, between this one's move and its upload: the bucket has no such file yet.
        await store.hydrate("m1")
        assert (media / "derived/stems/m1-vocals.flac").read_bytes() == b"vocals"
    finally:
        release.set()
        await publishing
    assert s3.objects["encore/derived/stems/m1-vocals.flac"][0] == b"vocals"


async def test_a_failed_listing_is_retryable_and_names_only_its_type(
    s3: FakeS3, store: ObjectArtifactStore
) -> None:
    def broken(**kw: Any) -> dict[str, Any]:
        raise RuntimeError("https://bucket.test/?X-Amz-Credential=PLACEHOLDER")

    s3.list_objects_v2 = broken  # type: ignore[method-assign]
    with pytest.raises(ArtifactStoreError) as raised:
        await store.hydrate("m1")
    assert raised.value.retryable
    assert "PLACEHOLDER" not in str(raised.value) and "RuntimeError" in str(raised.value)


async def test_placed_uploads_a_file_a_step_wrote_in_place(
    media: Path, s3: FakeS3, store: ObjectArtifactStore
) -> None:
    ref = "derived/lyrics/m1-lrclib-word.json"
    a_file(media / ref, b"{}")
    await store.placed(ref)
    assert s3.objects[f"encore/{ref}"][0] == b"{}"


async def test_an_upload_failure_is_retryable_and_names_no_more_than_its_type(
    tmp_path: Path, s3: FakeS3, store: ObjectArtifactStore
) -> None:
    """An exception's text can carry a signed URL or a key id, so only its type reaches core's log."""
    s3.fail_upload = RuntimeError("AKIAPLACEHOLDER signature mismatch")
    with pytest.raises(ArtifactStoreError) as raised:
        await store.put("audio/m1.flac", a_file(tmp_path / "a.flac"))
    assert raised.value.retryable
    assert "PLACEHOLDER" not in str(raised.value) and "RuntimeError" in str(raised.value)


async def test_a_failed_stamp_never_fails_the_publish(
    tmp_path: Path, s3: FakeS3, store: ObjectArtifactStore
) -> None:
    s3.fail_head = RuntimeError("503")
    await store.put("audio/m1.flac", a_file(tmp_path / "a.flac"))
    assert "encore/audio/m1.flac" in s3.objects


async def test_exists_asks_the_bucket(
    media: Path, s3: FakeS3, store: ObjectArtifactStore, capsys: pytest.CaptureFixture[str]
) -> None:
    s3.add("encore/derived/video/m1.mp4", b"v")
    assert await store.exists("derived/video/m1.mp4")
    assert not await store.exists("derived/video/m2.mp4")
    assert capsys.readouterr().out == "", "an absent key is an answer, not a fault"
    s3.fail_head = RuntimeError("503")
    assert not await store.exists("derived/video/m1.mp4")
    assert "RuntimeError" in capsys.readouterr().out


# ── hydrate: the working copy of one song, in line with the bucket ───────────────────────────────


async def test_hydrate_fetches_a_songs_files_and_nobody_elses(
    media: Path, s3: FakeS3, store: ObjectArtifactStore
) -> None:
    s3.add("encore/audio/m1.flac", b"original")
    s3.add("encore/derived/stems/m1-vocals.flac", b"vocals")
    s3.add("encore/derived/lyrics/m1-lrclib-word.json", b"{}")
    s3.add("encore/derived/visual/m1.json", b"[]")
    s3.add(f"encore/derived/captions/{keys.CAPTION_KINDS[0]}/m1.json", b"cc")
    s3.add("encore/audio/m10.flac", b"another song")
    s3.add("encore/derived/stems/m10-vocals.flac", b"another song")
    s3.add("encore/derived/video/m1.mp4", b"left to exists")
    assert await store.hydrate("m1") == 5
    assert (media / "audio/m1.flac").read_bytes() == b"original"
    assert (media / "derived/stems/m1-vocals.flac").read_bytes() == b"vocals"
    assert not (media / "audio/m10.flac").exists()
    assert not (media / "derived/stems/m10-vocals.flac").exists()
    assert not (media / "derived/video/m1.mp4").exists()
    # A second pass finds the copy current.
    assert await store.hydrate("m1") == 0


async def test_hydrate_replaces_an_older_or_different_copy(
    media: Path, s3: FakeS3, store: ObjectArtifactStore
) -> None:
    now = time.time()
    s3.add("encore/derived/stems/m1-vocals.flac", b"new vocals", at=now)
    a_file(media / "derived/stems/m1-vocals.flac", b"old vocals")
    os.utime(media / "derived/stems/m1-vocals.flac", (now - 60, now - 60))
    assert await store.hydrate("m1") == 1
    assert (media / "derived/stems/m1-vocals.flac").read_bytes() == b"new vocals"
    assert not [p for p in (media / "derived/stems").iterdir() if p.name.startswith(".fetching-")]


async def test_hydrate_drops_what_the_bucket_no_longer_has_unless_just_placed(
    media: Path, s3: FakeS3, store: ObjectArtifactStore
) -> None:
    """Core deleted a stem set (a remake, an eviction): this box must not serve or reuse it. A file placed
    moments ago, by another job on this song ahead of its upload, stays."""
    old = a_file(media / "derived/stems/m1-old-vocals.flac")
    os.utime(old, (time.time() - 3600, time.time() - 3600))
    fresh = a_file(media / "derived/stems/m1-fresh-vocals.flac")
    other = a_file(media / "derived/stems/m2-vocals.flac")
    os.utime(other, (time.time() - 3600, time.time() - 3600))
    await store.hydrate("m1")
    assert not os.path.exists(old)
    assert os.path.exists(fresh)
    assert os.path.exists(other), "another song's files are not this hydrate's"


async def test_hydrate_follows_a_listing_across_pages(media: Path) -> None:
    s3 = FakeS3(page=2)
    for stem in ("bass", "drums", "other", "vocals", "guitar"):
        s3.add(f"encore/derived/stems/m1-{stem}.flac", stem.encode())
    store = ObjectArtifactStore(LocalArtifactStore(Roots.under(str(media))), s3, WHERE)
    assert await store.hydrate("m1") == 5


async def test_hydrate_fetches_a_source_outside_the_songs_folders(
    media: Path, s3: FakeS3, store: ObjectArtifactStore
) -> None:
    """The worker test's clip lives at `test/<id>.wav`, not `audio/`: the job names it, so it is fetched."""
    s3.add("encore/test/m1.wav", b"clip")
    assert await store.hydrate("m1", "test/m1.wav") == 1
    assert (media / "test/m1.wav").read_bytes() == b"clip"
    assert await store.hydrate("m1", "https://x.test/watch?v=1") == 0


async def test_a_failed_fetch_is_retryable_and_leaves_no_partial_file(
    media: Path, s3: FakeS3, store: ObjectArtifactStore
) -> None:
    s3.add("encore/audio/m1.flac", b"original")

    def broken(Bucket: str, Key: str, Filename: str) -> None:  # noqa: N803
        Path(Filename).write_bytes(b"orig")
        raise RuntimeError("connection reset")

    s3.download_file = broken  # type: ignore[method-assign]
    with pytest.raises(ArtifactStoreError) as raised:
        await store.hydrate("m1")
    assert raised.value.retryable
    assert not (media / "audio").exists() or not list((media / "audio").iterdir())


# ── the client, and its keys ─────────────────────────────────────────────────────────────────────


def test_the_client_is_keyed_from_this_boxs_env_only_when_both_are_set(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    boto3 = pytest.importorskip("boto3")
    made: list[dict[str, Any]] = []

    def client(service: str, **kw: Any) -> object:
        assert service == "s3"
        made.append(kw)
        return object()

    monkeypatch.setattr(boto3, "client", client)
    s3_client(WHERE, {"S3_ACCESS_KEY_ID": "placeholder-id", "S3_SECRET_ACCESS_KEY": "placeholder-secret"})
    s3_client(WHERE, {"S3_ACCESS_KEY_ID": "placeholder-id"})
    s3_client(WHERE, {})
    assert made[0] == {
        "endpoint_url": "http://127.0.0.1:9000",
        "region_name": "us-east-1",
        "aws_access_key_id": "placeholder-id",
        "aws_secret_access_key": "placeholder-secret",
    }
    # Half a pair is no pair: boto3's own chain answers instead.
    assert made[1] == made[2] == {"endpoint_url": "http://127.0.0.1:9000", "region_name": "us-east-1"}
    # Temporary keys carry their session token; a token without keys is boto3's chain's business.
    pair = {"S3_ACCESS_KEY_ID": "placeholder-id", "S3_SECRET_ACCESS_KEY": "placeholder-secret"}
    s3_client(WHERE, {**pair, "S3_SESSION_TOKEN": "placeholder-token"})
    s3_client(WHERE, {"S3_SESSION_TOKEN": "placeholder-token"})
    assert made[3] == {**made[0], "aws_session_token": "placeholder-token"}
    assert made[4] == made[1]


# ── the welcome ──────────────────────────────────────────────────────────────────────────────────


def test_the_welcome_names_the_bucket_core_keeps_media_in() -> None:
    welcome = f.parse(
        {
            "type": "worker:welcome",
            "workerId": "w1",
            "mediaStore": {
                "kind": "object",
                "bucket": "media",
                "endpoint": "http://127.0.0.1:9000",
                "prefix": "encore",
            },
        }
    )
    assert isinstance(welcome, f.Welcome)
    assert welcome.media_bucket == f.MediaBucket(
        bucket="media", endpoint="http://127.0.0.1:9000", prefix="encore/"
    )


@pytest.mark.parametrize(
    "raw",
    [None, {"kind": "local"}, {"kind": "object"}, {"kind": "object", "bucket": " "}, "object"],
)
def test_a_volume_or_an_unusable_store_leaves_the_bucket_unset(raw: object) -> None:
    welcome = f.parse({"type": "worker:welcome", "workerId": "w1", "mediaStore": raw})
    assert isinstance(welcome, f.Welcome)
    assert welcome.media_bucket is None
