"""A song's stems made again in the keys singers set on On deck, so the TV plays them without shifting live
(#4514; docs/arch/05-worker.md §2.7).

Not durable, like fetch: a few seconds of ffmpeg per key, cheaper to redo than to checkpoint.
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol

from encore_worker.artifacts import keys, scratch
from encore_worker.artifacts.ports import ArtifactStore
from encore_worker.steps.records import JobRef

#: Mirrors core's `MAX_KEY_SHIFT`: the stepper's range, either way.
KEY_LIMIT = 7


class Shifter(Protocol):
    def shifted(self, source: str, out_path: str, semitones: int) -> str: ...


class Owner(Protocol):
    async def confirm_ownership(self, job_id: str, *, timeout_sec: float = 10.0) -> bool: ...


class BadShift(ValueError):
    """Params core should never send. Not retryable: it sends the same ones again."""

    retryable = False


class NotOurs(RuntimeError):
    """Core gave the job to another worker before anything was placed."""

    retryable = False


@dataclass(frozen=True, slots=True)
class Plan:
    instrumental: str
    guide_mix: str | None
    keys: tuple[int, ...]
    tag: str


def plan_of(job: JobRef) -> Plan:
    """The job's params checked at the trust boundary: refs to this song's own stems, and keys in range."""
    stem_dir = f"derived/stems/{keys.segment(job.media_id)}-"

    def own(name: str) -> str | None:
        ref = job.params.get(name)
        if ref is None:
            return None
        if not isinstance(ref, str) or not ref.startswith(stem_dir) or ".." in ref or "\\" in ref:
            raise BadShift(f"{name} {ref!r} is not one of this song's stems")
        return ref

    instrumental = own("instrumentalRef")
    if instrumental is None:
        raise BadShift("no instrumentalRef to shift")
    wanted = job.params.get("keys")
    if not isinstance(wanted, list) or not wanted:
        raise BadShift(f"keys {wanted!r} is not a list of keys")
    if not all(isinstance(k, int) and not isinstance(k, bool) and 0 < abs(k) <= KEY_LIMIT for k in wanted):
        raise BadShift(f"keys {wanted!r} holds a key outside ±1..{KEY_LIMIT}")
    tag = keys.checked_output_tag(job.params.get("outputTag"))
    if tag is None:
        raise BadShift("no outputTag to name the made files by")
    return Plan(instrumental, own("guideMixRef"), tuple(sorted(set(wanted))), tag)


def key_tag(tag: str, key: int) -> str:
    """The made file's name segment: the job's tag plus the key, `p2` for +2 and `m2` for -2."""
    return f"{tag}k{'p' if key > 0 else 'm'}{abs(key)}"


async def run_shift(
    job: JobRef, *, store: ArtifactStore, shifter: Shifter, owner: Owner
) -> dict[str, object]:
    """Make every key in the plan, then place them all; returns the completion's `artifacts`: `keys.from` is
    the instrumental they were made from, `keys.made` one entry per key.

    Placed only after every file is made and ownership is confirmed, so a failure leaves the store as it was.
    """
    plan = plan_of(job)
    work = scratch.job_dir(job.media_dir, job.job_id)
    os.makedirs(work, exist_ok=True)
    # Only the file the TV plays (#5645): the guide mix whenever the song has one, at every guide level, else
    # the instrumental. The instrumental stays the job's `from`, whose change makes these keys stale.
    sources = {"guideMix": plan.guide_mix} if plan.guide_mix else {"instrumental": plan.instrumental}
    made: list[tuple[int, str, str, str]] = []  # (key, role, scratch path, ref)
    for key in plan.keys:
        for role, ref in sources.items():
            if ref is None:
                continue
            source = os.path.join(job.media_dir, ref)
            if not os.path.isfile(source):
                raise FileNotFoundError(f"{ref} is not on this worker")
            # FLAC whatever the publish format: `shift_argv` writes FLAC.
            name = keys.guide_mix_key if role == "guideMix" else keys.instrumental_key
            out_ref = name(job.media_id, "flac", key_tag(plan.tag, key))
            path = os.path.join(work, os.path.basename(out_ref))
            await asyncio.to_thread(shifter.shifted, source, path, key)
            made.append((key, role, path, out_ref))
    if not await owner.confirm_ownership(job.job_id):
        raise NotOurs(f"job {job.job_id} is no longer this worker's")
    for _key, _role, path, out_ref in made:
        await store.put(out_ref, path)
    return {"keys": {"from": plan.instrumental, "made": _by_key(made)}}


def _by_key(made: Sequence[tuple[int, str, str, str]]) -> list[dict[str, object]]:
    out: dict[int, dict[str, object]] = {}
    for key, role, _path, ref in made:
        out.setdefault(key, {"key": key})[role] = ref
    return [out[k] for k in sorted(out)]
