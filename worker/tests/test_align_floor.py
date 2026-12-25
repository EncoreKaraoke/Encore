"""The intro floor (`steps.align_floor`, docs/arch/04-alignment.md §3.3): which lines a transcript floors, the
split decode, and that a decode no floor binds comes back untouched."""

from __future__ import annotations

from typing import Any

import numpy as np

from encore_worker.domain.lyrics import viterbi
from encore_worker.domain.lyrics.generate import Generated, generate
from encore_worker.domain.lyrics.policy import Tier
from encore_worker.steps.align_floor import FLOOR_MARGIN_SEC, IntroFloor, floors, split_decoder
from encore_worker.steps.records import TIMING_LINE, AudioRef, JobRef, TextRef, TimeRequest
from tests.fakes import FakeEmissions, Reporter

SHEET = ["a b c", "d e f"]


def said(*segments: tuple[float, str]) -> tuple[dict[str, Any], ...]:
    return tuple({"start": start, "end": start + 5.0, "text": text} for start, text in segments)


def test_a_line_said_once_is_floored_at_its_segment_less_the_margin() -> None:
    got = floors(SHEET, said((20.0, "talk talk"), (40.0, "a b c and d e f")))
    assert got == {0: 40.0 - FLOOR_MARGIN_SEC, 1: 40.0 - FLOOR_MARGIN_SEC}


def test_an_opening_two_lines_share_or_one_heard_twice_has_no_floor() -> None:
    assert floors(["a b c", "a b c d"], said((40.0, "a b c d"))) == {}
    assert floors(SHEET, said((10.0, "a b c"), (40.0, "a b c d e f"))) == {1: 40.0 - FLOOR_MARGIN_SEC}


def test_a_floor_above_a_later_lines_is_a_missed_first_sing_and_is_dropped() -> None:
    # Line 0's opening heard only at 90 s, line 1's at 40 s: the transcript missed line 0's first sing.
    assert floors(SHEET, said((40.0, "d e f"), (90.0, "a b c"))) == {1: 40.0 - FLOOR_MARGIN_SEC}


def test_the_split_decoder_decodes_each_part_on_its_own_frames() -> None:
    calls: list[tuple[int, list[int]]] = []

    def base(log_probs: Any, targets: Any, blank: int = 0) -> tuple[list[int], list[float]]:
        calls.append((len(log_probs), list(targets)))
        return [targets[0]] * len(log_probs), [0.0] * len(log_probs)

    log_probs = np.zeros((10, 4))
    labels, scores = split_decoder(base, [(0, 4), (2, 7)])(log_probs, [1, 2, 3], 0)
    assert calls == [(3, [1, 2]), (3, [3])]
    assert labels == [0] * 4 + [1] * 3 + [3] * 3, "no target before the first cut: those frames are blank"
    assert len(scores) == 10


#: 30 s at 0.1 s a frame: the sheet's letters are LOUDER in a "talk" at 1-2 s than where they are sung (22 s).
DICTIONARY = {ch: i + 1 for i, ch in enumerate("abcdef")}


def matrix() -> FakeEmissions:
    probs = np.full((300, 7), 0.01)
    probs[:, 0] = 0.94
    for at, level in ((10, 0.97), (220, 0.9)):
        for n, ch in enumerate("abcdef"):
            probs[at + 2 * n : at + 2 * n + 2, :] = 0.005
            probs[at + 2 * n : at + 2 * n + 2, DICTIONARY[ch]] = level
    return FakeEmissions(log_probs=np.log(probs), frame_sec=0.1, dictionary=DICTIONARY)


class Step(IntroFloor):
    def __init__(self) -> None:
        self.reported = Reporter()
        self._out = self.reported


def request(heard: tuple[dict[str, Any], ...], *, timing: str | None = None) -> TimeRequest:
    lines = said((0.0, "a b c"), (0.0, "d e f"))
    text = TextRef(tier=Tier.CANDIDATE, label="plain", segments=lines, timing=timing)
    return TimeRequest(
        job=JobRef(job_id="j", media_id="m", media_dir="/m", source_uri="https://x.test/v"),
        text=text,
        audio=AudioRef(path="/m/a.mp3", duration_sec=30.0),
        language="en",
        heard=heard,
    )


async def floored(step: Step, req: TimeRequest) -> Generated:
    kw = {"decoder": viterbi.decoder(), "language": "en", "separate_lines": False, "stars": False}
    return await step._floored(req, generate, SHEET, matrix(), units=None, **kw)


async def test_a_decode_under_its_floor_is_decoded_again_from_the_floor() -> None:
    step = Step()
    unfloored = await floored(step, request(()))
    assert unfloored.lines[0].start < 2.0, "the fixture's talk takes the first line"
    out = await floored(step, request(said((22.0, "a b c d e f"))))
    assert [round(line.start, 1) for line in out.lines] == [22.0, 22.6]
    assert step.reported.pairs == [("align-global", "intro-floor")]
    assert "line [0] at 19.0s" in step.reported.reasons[0]


async def test_only_the_first_floored_line_can_bind() -> None:
    # Line 0 is said twice, so line 1 is the first floored line; it is the window start or nothing.
    step = Step()
    base = await floored(step, request(()))
    heard = said((1.0, "a b c"), (2.0, "a b c"), (22.6, "d e f"))
    out = await floored(step, request(heard))
    assert out != base
    why = "the transcript floors line [1] at 19.6s, over 10s after the decode put it"
    assert step.reported.reasons == [why]
    # With line 0 floored where the decode has it, line 1's floor never acts, however far off it is.
    assert await floored(step, request(said((1.0, "a b c"), (22.6, "d e f")))) == base
    assert len(step.reported.reasons) == 1


async def test_where_no_floor_binds_the_first_decode_is_returned_untouched() -> None:
    step = Step()
    base = await floored(step, request(()))
    # Said at 1 s, the floor is 0, which the decode clears; said at 10 s, the decode is under the 7 s floor
    # by less than BIND_SEC, which is inside the floor's own error.
    for at in (1.0, 10.0):
        assert await floored(step, request(said((at, "a b c d e f")))) == base
    assert step.reported.pairs == []


async def test_a_text_with_its_own_line_times_has_no_floor() -> None:
    step = Step()
    out = await floored(step, request(said((22.0, "a b c d e f")), timing=TIMING_LINE))
    assert out.lines[0].start < 2.0
    assert step.reported.pairs == []
