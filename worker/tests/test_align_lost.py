"""A claim-anchored re-decode that LEFT its unsung claim is left untimed (#6159).

docs/arch/04-alignment.md §4 has the rule.

never-be-alone's '(Ooh!)' lines: nothing is sung over the claim, so the window decode's forced path runs on to
the next line's sound and, scoring well there, is neither stuck nor flat, so nothing adopted the claim and the
line published 3.9 s late. The ladder is pure over lines and a matrix, so this drives `adopt_where_unheard`
directly, with the shape the bench's trail recorded, rather than reaching it through a synthetic decode.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import numpy as np

from encore_worker.domain.lyrics.generate import Generated, Line, Word
from encore_worker.domain.lyrics.measure import measure
from encore_worker.steps.align_geometry import _Ladder
from encore_worker.steps.align_notes import _Source

FRAME = 0.02
SUNG = [(0.0, 2.0), (10.0, 12.0), (20.0, 22.0)]


def _matrix() -> Any:
    """Speech at 0.9 over the three sung spans, none elsewhere, blank in column 0."""
    speech = np.zeros(int(30.0 / FRAME))
    for start, end in SUNG:
        speech[int(start / FRAME) : int(end / FRAME)] = 0.9
    log_probs = np.log(np.stack([1.0 - speech, np.maximum(speech, 1e-6)], axis=1))
    return SimpleNamespace(log_probs=log_probs, frame_sec=FRAME, blank_id=0)


def _line(index: int, start: float, end: float) -> Line:
    word = Word(word=f"line{index}", start=start, end=end, score=0.0)
    return Line(text=f"line {index}", start=start, end=end, words=(word,), score=0.0, index=index)


def _ladder(claim: tuple[float, float], experiments: frozenset[str] = frozenset()) -> _Ladder:
    blind = Generated(lines=tuple(_line(i, *span) for i, span in enumerate(SUNG)), language="en")
    return _Ladder(
        claimed={1: claim[0]},
        claim_windows={1: claim},
        claim_ends_given={1},
        blind_spans={},
        blind_decode=blind,
        blind_verdict=SimpleNamespace(verdict="agree"),  # type: ignore[arg-type]
        blind_median=0.0,
        claim_clock=SimpleNamespace(applied=True),  # type: ignore[arg-type]
        claim_lag=None,
        end_bias=None,
        sheet_settled=False,
        emissions=_matrix(),
        units=None,
        experiments=experiments,
        provenance={i: _Source.BLIND for i in range(3)},
        returned=set(),
        oversized=[],
        repaired_all=set(),
        adoption_medians=[],
        truncated=[],
        unmapped=[],
    )


def _repaired(ladder: _Ladder, decoded: Line) -> tuple[dict[int, Line], Generated, list[str]]:
    out, adopted, reopened = ladder.adopt_where_unheard("R2", {1: decoded}, ladder.blind_decode)
    assert not adopted and not reopened
    repairs: list[str] = []
    lines = tuple(out.get(line.index, line) for line in ladder.blind_decode.lines)
    doc = Generated(lines=lines, language="en")
    ladder.keep_ordered(doc)  # as the trial clamp leaves it: these spans need no clamping
    return out, ladder.without_untimed(doc, repairs), repairs


def test_a_decode_past_its_unsung_claim_is_left_untimed() -> None:
    """The claim (5-7 s) is silent and the decode sits on the next line's sound at 10 s."""
    out, doc, repairs = _repaired(_ladder((5.0, 7.0)), _line(1, 10.0, 10.5))
    assert out[1].start == 10.0, "the decode stays through the clamp"
    assert [line.index for line in doc.lines] == [0, 2], "then the line leaves the document: untimed"
    assert repairs == ["left untimed, their claim unsung and their decode run past it: [1]"]


def test_lost_kept_keeps_the_decode_as_before() -> None:
    ladder = _ladder((5.0, 7.0), frozenset({"lost-kept"}))
    out, doc, repairs = _repaired(ladder, _line(1, 10.0, 10.5))
    assert out[1].start == 10.0 and len(doc.lines) == 3 and repairs == []


def test_a_decode_inside_its_own_merged_claim_is_not_lost() -> None:
    """A merged cue (7.5-12 s) with the line sung over its last 2 s: speech over the whole claim reads under
    the heard ratio, but the decode is INSIDE the claim, so it found the line there."""
    out, doc, repairs = _repaired(_ladder((7.5, 12.0)), _line(1, 10.0, 11.5))
    assert out[1].start == 10.0 and len(doc.lines) == 3 and repairs == []


def test_a_lost_decode_out_of_order_keeps_its_attempt_degraded() -> None:
    """wc-hi-tumhiho [32]: the lost decode (21 s) starts after the next line (20 s). Untiming it would clear
    the one out-of-order start that degrades the attempt to line sync, so it stays, and so does the
    degrade."""
    out, doc, repairs = _repaired(_ladder((5.0, 7.0)), _line(1, 21.0, 21.5))
    assert doc.lines[1].start == 21.0 and len(doc.lines) == 3 and repairs == []
    words = [{"word": w.word, "start": w.start, "end": w.end} for line in doc.lines for w in line.words]
    report = measure({"lines": [{"words": [word]} for word in words]}, duration_sec=30.0)
    assert report.out_of_order == 1, "the attempt still degrades to line sync, as on main"


def test_a_decode_past_a_claim_that_is_sung_is_not_lost() -> None:
    """The claim (10-12 s) is sung; a decode 2.5 s past it is some other story, kept as before."""
    out, doc, repairs = _repaired(_ladder((10.0, 12.0)), _line(1, 12.5, 13.0))
    assert out[1].start == 12.5 and len(doc.lines) == 3 and repairs == []
