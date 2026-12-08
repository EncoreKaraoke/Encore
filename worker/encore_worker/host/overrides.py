"""Settings the admin changed on this box from core (D-15 B7 `worker:config`) that only take effect at boot:
the torch device and threads. Kept as the env values they stand for, in the worker cache, and read under the
real environment, so a variable set by hand still wins over a change made from the admin page.
"""

from __future__ import annotations

import contextlib
import json
import os
from collections.abc import Mapping

#: The variables a `worker:config` may persist, and nothing else: the file is read as environment.
PERSISTED = ("ENCORE_DEVICE", "ENCORE_THREADS")


def cache_root(src: Mapping[str, str]) -> str:
    """The worker's cache root, `$XDG_CACHE_HOME` else `~/.cache`: the one place it is worked out."""
    return src.get("XDG_CACHE_HOME", "").strip() or os.path.join(
        src.get("HOME", "").strip() or os.path.expanduser("~"), ".cache"
    )


def path(src: Mapping[str, str]) -> str:
    """`<cache root>/encore-worker/config-overrides.json`, beside the zoo's models."""
    return os.path.join(cache_root(src), "encore-worker", "config-overrides.json")


def read(src: Mapping[str, str]) -> dict[str, str]:
    """The saved values, or `{}` when there are none or the file is unreadable."""
    try:
        with open(path(src), encoding="utf-8") as fh:
            saved = json.load(fh)
    except (OSError, ValueError):
        return {}
    if not isinstance(saved, dict):
        return {}
    return {k: v for k, v in saved.items() if k in PERSISTED and isinstance(v, str) and v.strip()}


def write(src: Mapping[str, str], updates: Mapping[str, str]) -> None:
    """Merge `updates` into the file. Raises `OSError` when it cannot be written, which the caller reports."""
    target = path(src)
    os.makedirs(os.path.dirname(target), exist_ok=True)
    merged = {**read(src), **{k: v for k, v in updates.items() if k in PERSISTED}}
    tmp = f"{target}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(merged, fh)
    os.replace(tmp, target)


def environment(src: Mapping[str, str]) -> dict[str, str]:
    """`src` with the saved values filled in where `src` leaves them unset."""
    out = dict(src)
    for key, value in read(src).items():
        if not out.get(key, "").strip():
            out[key] = value
    return out


def drop(src: Mapping[str, str], key: str) -> None:
    """Forget one saved value. Raises `OSError` when the file cannot be rewritten."""
    saved = read(src)
    if key not in saved:
        return
    del saved[key]
    target = path(src)
    tmp = f"{target}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(saved, fh)
    os.replace(tmp, target)


def clear(src: Mapping[str, str]) -> None:
    """Forget every saved value (a test, or an operator starting over)."""
    with contextlib.suppress(FileNotFoundError):
        os.remove(path(src))
