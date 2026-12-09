"""`ArtifactStore` over an S3/MinIO bucket, for `MEDIA_STORE=object`: a worker on another box that shares no
volume with core (#3976).

The box's own media volume stays the working copy. A job's inputs are fetched into it first (`hydrate`), the
steps read and write files there exactly as on one box, and publishing a ref also uploads it. Keys are core's:
`<prefix><ref>`, as `objectKey` in core's `server/media/store.ts`.

The bucket's address comes from core in `worker:welcome`; the keys come only from this box's own env
(`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, or boto3's own chain), are read here and nowhere else, and are
never logged.
"""

from __future__ import annotations

import asyncio
import os
import tempfile
import time
from collections.abc import Iterator
from typing import Any, Protocol

from encore_worker.artifacts import keys
from encore_worker.artifacts.local import LocalArtifactStore
from encore_worker.artifacts.ports import ArtifactStoreError
from encore_worker.protocol.frames import MediaBucket as Bucket

#: A working-copy file of a song the bucket no longer has is removed at the next hydrate, unless it is this
#: recent: a step of another job on the same song may have just placed it, ahead of its upload.
_FRESH_SEC = 600.0


class S3Like(Protocol):
    """The boto3 S3 client calls this store makes (boto3's own argument names); tests pass a fake."""

    def upload_file(self, Filename: str, Bucket: str, Key: str) -> None: ...
    def download_file(self, Bucket: str, Key: str, Filename: str) -> None: ...
    def head_object(self, *, Bucket: str, Key: str) -> dict[str, Any]: ...
    def list_objects_v2(self, **kwargs: Any) -> dict[str, Any]: ...


def s3_client(where: Bucket, env: dict[str, str] | None = None) -> S3Like:
    """A boto3 client for `where`, keyed from this box's env. Same names as core's, so one `.env` serves both;
    with neither set, boto3's own chain (AWS_* env, a profile, an instance role) answers."""
    env = dict(os.environ) if env is None else env
    try:
        import boto3  # noqa: PLC0415 - an optional extra, needed only in object mode
    except ImportError as exc:
        raise ArtifactStoreError(
            "core stores media in a bucket, and this worker was installed without the `object` extra (boto3)"
        ) from exc
    key, secret = env.get("S3_ACCESS_KEY_ID", "").strip(), env.get("S3_SECRET_ACCESS_KEY", "").strip()
    creds = {"aws_access_key_id": key, "aws_secret_access_key": secret} if key and secret else {}
    # Temporary keys (STS, SSO, an assumed role) need theirs, as core's Bun client reads S3_SESSION_TOKEN.
    if creds and (token := env.get("S3_SESSION_TOKEN", "").strip()):
        creds["aws_session_token"] = token
    client: S3Like = boto3.client("s3", endpoint_url=where.endpoint, region_name=where.region, **creds)
    return client


def _touch(path: str) -> None:
    """Set a file's mtime to now: what `_drop_gone` reads as "just placed here"."""
    try:
        os.utime(path, None)
    except OSError:
        pass  # a missing source fails the move that follows, by name


def _missing(exc: BaseException) -> bool:
    """A boto3 ClientError for an absent key (a HEAD answers a bare 404)."""
    code = str(getattr(exc, "response", {}).get("Error", {}).get("Code", ""))
    return code in ("404", "NoSuchKey", "NotFound")


class ObjectArtifactStore:
    """Publishes into the working copy, as on one box, then uploads; `hydrate` fetches a job's inputs."""

    def __init__(self, local: LocalArtifactStore, client: S3Like, where: Bucket) -> None:
        self._local = local
        self._client = client
        self._where = where

    def _key(self, ref: str) -> str:
        return f"{self._where.prefix}{ref.lstrip('/')}"

    async def put(self, ref: str, source: str) -> None:
        # Stamped NOW before the move, which keeps a file's mtime: an hour-old scratch file landing under
        # the ref would otherwise read as long gone from the bucket to another job's hydrate (`_drop_gone`).
        _touch(source)
        await self._local.put(ref, source)
        await self.placed(ref)

    async def placed(self, ref: str) -> None:
        path = self._local.path_of(ref)
        _touch(path)
        try:
            await asyncio.to_thread(self._client.upload_file, path, self._where.bucket, self._key(ref))
        except Exception as exc:  # noqa: BLE001 - any upload failure is a retryable publish failure
            raise ArtifactStoreError(f"could not upload {ref!r}: {type(exc).__name__}") from exc
        # No older than the bucket's copy, so the next hydrate here sees it current; never older than now, so
        # a bucket clock behind this box's cannot make it read as stale either.
        try:
            head = await asyncio.to_thread(
                self._client.head_object, Bucket=self._where.bucket, Key=self._key(ref)
            )
            stamp = max(head["LastModified"].timestamp(), time.time())
            os.utime(path, (stamp, stamp))
        except Exception:  # noqa: BLE001 - unstamped, it is only fetched again: never a publish failure
            pass

    async def exists(self, ref: str) -> bool:
        try:
            await asyncio.to_thread(self._client.head_object, Bucket=self._where.bucket, Key=self._key(ref))
        except Exception as exc:  # noqa: BLE001 - a store that cannot answer has not got it
            if not _missing(exc):
                print(f"[worker] bucket: could not check {ref!r} ({type(exc).__name__})", flush=True)
            return False
        return True

    def _listed(self, prefix: str) -> Iterator[dict[str, Any]]:
        token: str | None = None
        while True:
            try:
                page = self._client.list_objects_v2(
                    Bucket=self._where.bucket,
                    Prefix=self._key(prefix),
                    **({"ContinuationToken": token} if token else {}),
                )
            except Exception as exc:  # noqa: BLE001 - as an upload's: retryable, named by its type alone
                raise ArtifactStoreError(f"could not list {prefix!r}: {type(exc).__name__}") from exc
            yield from page.get("Contents") or []
            token = page.get("NextContinuationToken")
            if not page.get("IsTruncated") or not token:
                return

    async def hydrate(self, media_id: str, source_uri: str | None = None) -> int:
        """Bring the working copy of one song in line with the bucket: fetch what is missing or older, and
        drop what the bucket no longer has. Its video is left out (`video.py` asks `exists`). @returns how
        many files were fetched."""
        return await asyncio.to_thread(self._hydrate, media_id, source_uri)

    def _hydrate(self, media_id: str, source_uri: str | None) -> int:
        m = keys.segment(media_id)
        prefixes = [
            f"audio/{m}.",
            f"derived/stems/{m}-",
            f"derived/lyrics/{m}-",
            f"derived/visual/{m}.",
            *(f"derived/captions/{kind}/{m}." for kind in keys.CAPTION_KINDS),
        ]
        source = (source_uri or "").lstrip("/")
        # A source outside the song's own folders (the worker test's `test/<id>.wav`) is fetched by its name.
        if source and "://" not in source and not any(source.startswith(p) for p in prefixes):
            prefixes.append(source)
        fetched = 0
        for prefix in prefixes:
            seen: set[str] = set()
            for item in self._listed(prefix):
                ref = item["Key"][len(self._where.prefix) :]
                path = self._local.path_of(ref)
                seen.add(path)
                if self._fetch(ref, path, item):
                    fetched += 1
            self._drop_gone(prefix, seen)
        return fetched

    def _fetch(self, ref: str, path: str, item: dict[str, Any]) -> bool:
        stamp = item["LastModified"].timestamp()
        try:
            got = os.stat(path)
            if got.st_size == item["Size"] and got.st_mtime >= stamp:
                return False
        except FileNotFoundError:
            pass
        directory = os.path.dirname(path)
        os.makedirs(directory, exist_ok=True)
        handle, staged = tempfile.mkstemp(dir=directory, prefix=".fetching-", suffix=".part")
        os.close(handle)
        try:
            self._client.download_file(self._where.bucket, self._key(ref), staged)
            os.utime(staged, (stamp, stamp))
            os.replace(staged, path)
        except Exception as exc:  # noqa: BLE001 - a fetch failure is a retryable step failure
            raise ArtifactStoreError(f"could not fetch {ref!r}: {type(exc).__name__}") from exc
        finally:
            if os.path.exists(staged):
                os.unlink(staged)
        return True

    def _drop_gone(self, prefix: str, seen: set[str]) -> None:
        # The prefix ends inside a file name (`derived/stems/<id>-`), so its folder is listed and filtered.
        start = prefix.rpartition("/")[2]
        try:
            base = os.path.dirname(self._local.path_of(f"{prefix}x"))
            names = os.listdir(base)
        except (ArtifactStoreError, OSError):
            return
        now = time.time()
        for name in names:
            path = os.path.join(base, name)
            if not name.startswith(start) or path in seen or not os.path.isfile(path):
                continue
            try:
                if now - os.path.getmtime(path) > _FRESH_SEC:
                    os.unlink(path)
            except OSError:
                pass
