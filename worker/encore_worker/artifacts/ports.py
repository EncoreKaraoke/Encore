"""The ARTIFACT STORE seam — three methods, structurally typed, so a fake store needs no filesystem.

Why a port at all, and what `put` must guarantee: docs/arch/05-worker.md §4. `placed` is for a file a step
writes in place itself (align's lyrics), which a bucket must still receive (#3976).
"""

from __future__ import annotations

from typing import Protocol, runtime_checkable


class ArtifactStoreError(RuntimeError):
    """A store could not accept bytes. Retryable by default; docs/arch/05-worker.md §4."""

    retryable = True


@runtime_checkable
class ArtifactStore(Protocol):
    """Where published bytes go, keyed by the refs in `keys.py`."""

    async def put(self, ref: str, source: str) -> None:
        """Place the file at `source` under `ref`, replacing anything there. MUST BE ATOMIC AS OBSERVED BY A
        READER, and `source` is CONSUMED: docs/arch/05-worker.md §4."""
        ...

    async def placed(self, ref: str) -> None:
        """A file the caller already wrote, atomically, where `ref` lives on this box is final: publish it
        too. Nothing to do on a shared volume; a bucket uploads it (`object.py`)."""
        ...

    async def exists(self, ref: str) -> bool:
        """Is something already published at this ref? For idempotency, never for correctness — a `False` is
        not proof that publishing is safe, ownership being what answers that."""
        ...
