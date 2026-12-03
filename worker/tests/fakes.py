"""Test doubles shared across the suite, so each seam has one fake rather than one per test file.

`Reporter` stands in for `steps.align_steps.Reporter`, the narrowed link a step reports to core through, and
`FakeEmissions` for `adapters.ml.Emissions` over a synthetic matrix (docs/arch/05-worker.md §1).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from encore_worker.protocol.vocabulary import Stage


class Reporter:
    """A `Reporter` that records what a step told core, with a scriptable ownership answer.

    `states` holds `(state, verdict, knob)` and `reasons` each state's `why`, in the same order; `pairs` and
    `notes` are the same calls as `(state, verdict)` and `(state, verdict, why)`.
    """

    def __init__(self, *, owns: bool = True, explain: str = "job {job_id} was taken from us") -> None:
        self.owns = owns
        self.explain = explain
        self.states: list[tuple[str, str, str | None]] = []
        self.reasons: list[str] = []
        self.progress_frames: list[tuple[Stage, int]] = []
        #: Each job whose ownership was asked about, in order.
        self.asked: list[str] = []

    @property
    def pairs(self) -> list[tuple[str, str]]:
        return [(state, verdict) for state, verdict, _knob in self.states]

    @property
    def notes(self) -> list[tuple[str, str, str]]:
        calls = zip(self.states, self.reasons, strict=True)
        return [(state, verdict, why) for (state, verdict, _knob), why in calls]

    async def progress(self, job_id: str, stage: Stage, pct: int) -> None:
        self.progress_frames.append((stage, pct))

    async def state(
        self, job_id: str, state: str, attempt: int, verdict: str, why: str, knob: str | None
    ) -> None:
        self.states.append((state, verdict, knob))
        self.reasons.append(why)

    async def confirm_ownership(self, job_id: str, *, timeout_sec: float = 10.0) -> bool:
        self.asked.append(job_id)
        return self.owns

    def explain_ownership(self, job_id: str) -> str:
        return self.explain.format(job_id=job_id)


@dataclass(frozen=True)
class FakeEmissions:
    """`adapters.ml.Emissions`' duck type over a synthetic matrix.

    `model` is the BUNDLE the frames came off. None is "unnamed", which `lexical.calibration` reads as the
    shipped row by construction; a test that needs another bundle's row names it.
    """

    log_probs: Any
    frame_sec: float
    dictionary: dict[str, int]
    model: str | None = None

    @property
    def frames(self) -> int:
        return len(self.log_probs)
