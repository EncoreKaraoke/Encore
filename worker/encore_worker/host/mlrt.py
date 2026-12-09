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


@contextlib.contextmanager
def threads_for(count: int) -> Iterator[None]:
    """Run one model at `count` torch threads, inside `ML_LOCK`, and put the process value back after, even
    on an exception. On OpenMP `torch.set_num_threads` sets the calling thread and the count later threads
    start at; the lock keeps it from changing under another locked model. 0 changes nothing
    (docs/arch/05-worker.md §9.2)."""
    with ML_LOCK:
        if count <= 0:
            yield
            return
        import torch  # noqa: PLC0415 - lazy, like every model import

        before = torch.get_num_threads()
        torch.set_num_threads(count)
        try:
            yield
        finally:
            torch.set_num_threads(before)


def accelerator_lock(device: str) -> contextlib.AbstractContextManager[Any]:
    """`ML_LOCK` on a GPU or MPS device, so a subprocess separator never shares the card with a model.
    Nothing on CPU, where the thread split shares the cores (docs/arch/05-worker.md §9.1)."""
    return ML_LOCK if device != "cpu" else contextlib.nullcontext()
