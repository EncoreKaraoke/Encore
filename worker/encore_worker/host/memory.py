"""Keeping a resident worker's memory flat from one song to the next (#5643, docs/arch/05-worker.md §9.4)."""

from __future__ import annotations

import ctypes
import ctypes.util
import functools
import gc
import sys
from collections.abc import Mapping
from typing import Any

#: malloc arenas glibc may keep when `MALLOC_ARENA_MAX` is unset; its own default is 8 a core.
DEFAULT_ARENAS = 2
#: glibc's `mallopt` parameter for the arena cap (malloc.h).
_M_ARENA_MAX = -8


@functools.cache
def _glibc() -> ctypes.CDLL | None:
    """The C library when it is glibc (it has `malloc_trim`), else None: macOS, musl."""
    name = ctypes.util.find_library("c")
    if not name:
        return None
    try:
        libc = ctypes.CDLL(name)
    except OSError:
        return None
    return libc if hasattr(libc, "malloc_trim") and hasattr(libc, "mallopt") else None


def cap_arenas(env: Mapping[str, str]) -> int | None:
    """Cap glibc's malloc arenas at `DEFAULT_ARENAS` for this process, before its threads start. None when
    `MALLOC_ARENA_MAX` is set (glibc applied that one itself) or the C library is not glibc."""
    if env.get("MALLOC_ARENA_MAX", "").strip():
        return None
    libc = _glibc()
    if libc is None or not libc.mallopt(_M_ARENA_MAX, DEFAULT_ARENAS):
        return None
    return DEFAULT_ARENAS


def release_after_job() -> None:
    """Hand back what the job freed: Python's cycles, glibc's free heap pages, and the device caches torch
    and MLX keep, each only where that runtime is already loaded. Never imports one."""
    gc.collect()
    libc = _glibc()
    if libc is not None:
        libc.malloc_trim(0)
    # No `ML_LOCK`: each allocator frees only blocks nothing holds, and waiting on another job's model run
    # would hold back this job's completion.
    torch = sys.modules.get("torch")
    if torch is not None:
        if torch.backends.mps.is_available():
            torch.mps.empty_cache()
        if torch.cuda.is_initialized():
            torch.cuda.empty_cache()
    mx = sys.modules.get("mlx.core")
    if mx is not None:
        clear = _mlx_call(mx, "clear_cache")
        if clear is not None:
            clear()


def _mlx_call(mx: Any, name: str) -> Any:
    """`mx.<name>`, or the older `mx.metal.<name>`, or None."""
    return getattr(mx, name, None) or getattr(getattr(mx, "metal", None), name, None)


def _mib(count: float) -> int:
    return int(count) // (1024 * 1024)


def usage() -> str:
    """One line of what the process holds now: RSS (the peak where the OS gives no current figure), plus the
    MPS and MLX memory where those runtimes are loaded. For the per-job log (docs/arch/05-worker.md §9.4)."""
    parts: list[str] = []
    try:
        with open("/proc/self/status") as status:
            kib = next(int(line.split()[1]) for line in status if line.startswith("VmRSS:"))
        parts.append(f"rss={kib // 1024} MiB")
    except (OSError, StopIteration, ValueError):
        import resource  # noqa: PLC0415 - POSIX only, and only where /proc is absent (macOS)

        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss  # bytes on macOS
        parts.append(f"peak rss={_mib(peak)} MiB")
    torch = sys.modules.get("torch")
    if torch is not None and torch.backends.mps.is_available():
        held, driver = torch.mps.current_allocated_memory(), torch.mps.driver_allocated_memory()
        parts.append(f"mps={_mib(held)} MiB (driver {_mib(driver)} MiB)")
    mx = sys.modules.get("mlx.core")
    if mx is not None:
        active, cached = _mlx_call(mx, "get_active_memory"), _mlx_call(mx, "get_cache_memory")
        if active is not None and cached is not None:
            parts.append(f"mlx={_mib(active())} MiB (cache {_mib(cached())} MiB)")
    return " ".join(parts)
