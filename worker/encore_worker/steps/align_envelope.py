"""Claim-less starts repaired after the ends pass, off the stem envelope (docs/arch/04-alignment.md §10.1).

Its own module so the step stays under the size W10 split it to (docs/arch/05-worker.md §1.1).
"""

from __future__ import annotations

from collections.abc import Collection, Sequence
from typing import TYPE_CHECKING

from encore_worker.domain.lyrics import snap, vocalise

if TYPE_CHECKING:
    from encore_worker.domain.lyrics.generate import Generated


def after_ends(
    generated: Generated,
    env: Sequence[float],
    hop: float,
    experiments: Collection[str],
    raw_starts: Sequence[float],
) -> tuple[Generated, str]:
    """All-vocalise blocks on the stem's sung phrases (#6096), then quiet leads (#6101), and the trail note.

    After the ends pass: a block's window opens at its neighbour's sung end, not at the decode's, or a lone
    vocalise line starts on that tail. `vocalise-raw` and `onset-snap-raw` are the CONTROLS; `vocalise-front`,
    #6100's, keeps a surplus window's FRONT phrases. The snap leaves every line an earlier pass already moved
    (its start no longer `raw_starts`, the starts before the tail pass).
    """
    note = ""
    if "vocalise-raw" not in experiments:
        sung = vocalise.time_vocalise(generated, env, hop, anchored="vocalise-front" not in experiments)
        shifts = vocalise.moved_vocalise(generated, sung)
        worst = f", worst {shifts[-1]:.2f}s" if shifts else ""
        note += f"; vocalise: placed {len(shifts)}{worst}"
        generated = sung
    if "onset-snap-raw" not in experiments:
        touched = [line.start != raw for line, raw in zip(generated.lines, raw_starts, strict=True)]
        snapped = snap.snap_starts(generated, env, hop, keep=touched)
        count = sum(a.start != b.start for a, b in zip(generated.lines, snapped.lines, strict=True))
        note += f"; quiet leads: snapped {count}"
        generated = snapped
    return generated, note
