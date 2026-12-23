"""The `worker:catalogue` frame's per-kind model lists (D-15 B4): every stems model, English alignment bundle
and whisper checkpoint this box can run, whether its weights are here, and a rank to order each list by.

SYNCHRONOUS and slow on a cold box (the zoo listing, the whisper cache lookups), so the client calls it in a
thread after registration, like the zoo announcement.
"""

from __future__ import annotations

import os
from collections.abc import Iterable

from encore_worker.adapters import melband_torch, ml, registry, zoo
from encore_worker.adapters.separate import DEMUCS_MODELS
from encore_worker.domain.lyrics import lexical
from encore_worker.protocol.frames import ModelInfo

#: Core's quality ranks for the built-in pairs (`core/src/lib/contract/lyrics/separators.ts`), so a picker
#: orders them the way core's quality ceiling does. A zoo model is unranked there, and 0 here.
_STEMS_RANK = {
    "htdemucs": 10,
    "htdemucs_6s": 15,
    "htdemucs_ft": 20,
    "bs-roformer-1297": 35,
    "melband-kim-vocal-2": 35,
}

#: Smallest to largest, so a later one ranks higher. `host.config.ASR_MODELS` is the same set.
_ASR_ORDER = ("tiny", "base", "small", "medium", "large-v2", "large-v3")

#: The English bundles by size; each must have a calibration row to be offered.
_ALIGN_ORDER = ("WAV2VEC2_ASR_BASE_960H", "HUBERT_ASR_LARGE", "HUBERT_ASR_XLARGE")

ModelLists = tuple[tuple[ModelInfo, ...], tuple[ModelInfo, ...], tuple[ModelInfo, ...]]


def stems(capabilities: Iterable[str], zoo_model_dir: str) -> tuple[ModelInfo, ...]:
    """The built-in stems models whose engine this box proved, then the zoo's when its capability is here.

    shortcut: a built-in engine fetches its own weights on first use and is not probed, so it reads as
    downloaded; probe the demucs and roformer caches when routing starts to prefer a box that has them (B6).
    """
    caps = frozenset(capabilities)
    out: list[ModelInfo] = []
    for spec in registry.runnable_with(caps):
        if spec.token not in _STEMS_RANK and spec.capability != "stems":
            continue  # an engine core cannot name, so not a pick core could make
        if any(m.id == spec.token for m in out):
            continue  # a Mac runs `melband-kim-vocal-2` on MLX, listed first, and could on torch too
        ids = DEMUCS_MODELS if spec.capability == "stems" else (spec.token,)
        # The torch Mel-Band's weights are this worker's own pinned download, so their presence is known.
        here = melband_torch.downloaded(zoo_model_dir) if spec.capability == "stems:melband" else True
        for model in ids:
            out.append(ModelInfo(id=model, label=model, downloaded=here, rank=_STEMS_RANK.get(model, 0)))
    for z in zoo.catalogue():
        if zoo.capability_for(z.token) not in caps:
            continue
        on_disk = bool(z.filename) and os.path.isfile(os.path.join(zoo_model_dir, z.filename))
        out.append(ModelInfo(id=z.token, label=z.name, downloaded=on_disk, rank=0))
    return tuple(out)


def aligners(*, available: bool, pinned: str | None) -> tuple[ModelInfo, ...]:
    """The calibrated English bundles, or only `pinned` when `ENCORE_ALIGN_MODEL` names one: a job's
    `aligner` does not override a box's own setting, so offering the rest would offer what it ignores."""
    if not available:
        return ()
    names = (pinned,) if pinned else tuple(n for n in _ALIGN_ORDER if lexical.is_calibrated(n))
    return tuple(
        ModelInfo(id=n, label=n, downloaded=ml.bundle_downloaded(n), rank=_rank(_ALIGN_ORDER, n))
        for n in names
    )


def _rank(order: tuple[str, ...], name: str) -> int:
    return order.index(name) + 1 if name in order else 0


def asr(*, available: bool) -> tuple[ModelInfo, ...]:
    """Every whisper checkpoint this worker accepts, with whether faster-whisper has it cached."""
    if not available:
        return ()
    return tuple(
        ModelInfo(id=m, label=m, downloaded=ml.asr_downloaded(m), rank=_rank(_ASR_ORDER, m))
        for m in _ASR_ORDER
    )


def model_lists(
    *,
    capabilities: Iterable[str],
    zoo_model_dir: str,
    can_align: bool,
    can_transcribe: bool,
    pinned_aligner: str | None,
) -> ModelLists:
    """`(stems, aligners, asr)` for the catalogue frame."""
    return (
        stems(capabilities, zoo_model_dir),
        aligners(available=can_align, pinned=pinned_aligner),
        asr(available=can_transcribe),
    )
