"""The ML runtime's one process-wide lock.

One lock rather than one per model, in `host/` rather than beside a model, reentrant, and a threading lock
rather than an asyncio one — each of those four is a decision, argued in docs/arch/05-worker.md §9.1.
"""

from __future__ import annotations

import contextlib
import threading
from collections.abc import Iterator
from typing import Any

#: Held while an ML model is LOADED or RUN, process-wide (docs/arch/05-worker.md §9.1).
ML_LOCK = threading.RLock()
#: Held while torch runs at a count set for it: the BLAS kernels' count is process-wide (#5507, §9.2).
TORCH_THREADS = threading.RLock()


@contextlib.contextmanager
def threads_for(count: int) -> Iterator[None]:
    """Run one model at `count` torch threads, inside `ML_LOCK`, and put the process value back after, even
    on an exception. 0 changes nothing. `TORCH_THREADS` is held too, so an emission pass running beside it
    outside `ML_LOCK` (`at_threads`) never computes at this count (docs/arch/05-worker.md §9.2)."""
    with ML_LOCK:
        if count <= 0:
            yield
            return
        with at_threads(count):
            yield


@contextlib.contextmanager
def at_threads(count: int) -> Iterator[None]:
    """torch at `count` threads under `TORCH_THREADS`, the process value back after; 0 changes nothing. A
    count already in force is not set again: each set resizes the thread pools."""
    if count <= 0:
        yield
        return
    import torch  # noqa: PLC0415 - lazy, like every model import

    with TORCH_THREADS:
        before = torch.get_num_threads()
        if before == count:
            yield
            return
        torch.set_num_threads(count)
        try:
            yield
        finally:
            torch.set_num_threads(before)


def accelerator_lock(device: str) -> contextlib.AbstractContextManager[Any]:
    """`ML_LOCK` on a GPU or MPS device, so a subprocess separator never shares the card with a model.
    Nothing on CPU, where the thread split shares the cores (docs/arch/05-worker.md §9.1)."""
    return ML_LOCK if device != "cpu" else contextlib.nullcontext()
