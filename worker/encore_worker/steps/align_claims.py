"""Claims as served, and the placement-ambiguity rule's reading of a document.

The claim window's own constants (adoption edge, repair pad, reopen reach, default end) and the margin read
that decides whether a placement was ambiguous enough to grade down. Design: docs/arch/04-alignment.md §6,
§7.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace
from typing import TYPE_CHECKING, Any, Literal

from encore_worker.adapters.ports import InfraFault
from encore_worker.domain.document import Segment
from encore_worker.domain.lyrics import units

if TYPE_CHECKING:
    from encore_worker.domain.lyrics.generate import Generated

#: WHY the placement-ambiguity rule said nothing, one name per reason, because the reasons lead to DIFFERENT
#: next steps and all of them used to print one sentence: `arm`, `uncalibrated`, `already-low`, `fault` and
#: `unreadable`, each spelled out in `_margin_why`.
_MarginSilence = Literal["arm", "uncalibrated", "graph", "already-low", "fault", "unreadable"]


@dataclass(frozen=True, slots=True)
class _Placement:
    """What the placement-ambiguity rule read on this document — and when it read NOTHING, WHICH silence.

    `margins is None` IFF `silence is not None`: one answer in two halves, travelling together because a
    swallowed fault and the `conf-legacy` arm used to be byte-identical on the trail. `fault` names the
    exception TYPE for that reason.
    """

    #: Per-line max-marginal margins in nats, keyed by line index; None is NOT MEASURED (never "ambiguous").
    margins: dict[int, float] | None = None
    #: Which silence, when `margins` is None.
    silence: _MarginSilence | None = None
    #: The exception type's name when `silence` is `fault`, so the trail can name it without holding the
    #: exception alive beside a matrix and a Viterbi (the memory note in `_placement_margins`).
    fault: str | None = None


def _placement_margins(
    matrix: Any,
    line_texts: Sequence[str],
    *,
    separate_lines: bool = False,
    stars: bool = False,
    units: units.Rules | None = None,
) -> _Placement:
    """How ambiguous each line's placement was on `matrix`, in nats (`domain.lyrics.margin`).

    THE SAME TARGETS AND TOPOLOGY THE DECODE RAN ON: the texts must be the BLIND decode's, `matrix` the
    STARRED one under that arm (XA-12), and the graph PLAIN — hence the caller's abstention under `star-b`.
    NO MARGINS ON ANY FAULT, and every fault: a wrong guess at numpy's exception reinstates the bug, and `{}`
    would still apply the rule's SCORE half. `InfraFault` is re-raised; numpy is converted here because
    `domain/` may not import torch (XA-15; docs/arch/04-alignment.md §6).
    """
    import numpy as np  # noqa: PLC0415 - the steps layer's lazy numpy, as `_time_text_global` reads it

    from encore_worker.domain.lyrics import margin  # noqa: PLC0415
    from encore_worker.domain.lyrics.generate import blank_of, char_targets  # noqa: PLC0415

    flat = char_targets(line_texts, matrix, separate_lines=separate_lines, stars=stars, units=units)
    if not flat.targets:
        return _Placement(silence="unreadable")
    try:
        got = margin.placement_margins(
            np.asarray(matrix.log_probs, dtype=np.float64),
            flat.targets,
            flat.first_char_target,
            blank=blank_of(matrix),
            frame_sec=float(matrix.frame_sec),
        )
    except InfraFault:
        raise
    except Exception as failed:  # noqa: BLE001 - every fault means "not measured"; see the docstring
        # MEMORY IS THE REAL ONE, the caller holding the whole matrix and a Viterbi beside these arrays. The
        # TYPE's name is kept and the exception is not, so no traceback holds that matrix alive.
        return _Placement(silence="fault", fault=type(failed).__name__)
    # `placement_margins` answers `{}` for a matrix it could not read at all, which is the same GRADE as a
    # fault — nothing measured, nothing to grade on — and a different REPORT: this matrix cannot be read,
    # rather than this run could not read it.
    return _Placement(margins=got) if got else _Placement(silence="unreadable")


#: A repaired line whose decode landed within this of the window's LEFT EDGE "heard nothing": a forced path
#: through flat emissions collapses leftward. Fitted where the errors clustered at exactly the pad width.
_ADOPT_EDGE_SEC = 0.08


#: How far below the song's own median line score a repaired line must sit to be called unheard. Scores
#: compare WITHIN a song only; the measured good/gross medians were -0.95 against -1.76.
_ADOPT_SCORE_GAP = 0.5


#: Seconds of slack added around a repair window before re-decoding inside it, a window cut exactly to the
#: claim clipping a note it started late on. Also the reach of `claim_run`'s hold-open: this close to the
#: claim span is the same line measured twice, further away is a second hypothesis.
_REPAIR_PAD_SEC = 1.0


#: The widest BACKWARD move a re-opening may make, seconds. The rule exists for the 0.5-2 s band, and 2 s is
#: where a gross line begins (the bench's own `GROSS_SEC`); `skipped_opening`'s other bound is the re-decode's
#: own duration, which a merged cue outruns without ever biting.
_REOPEN_MAX_SEC = 2.0


#: Window a cue with no end of its own is given, seconds: enough to ANCHOR a re-decode, never a reading.
_CLAIM_DEFAULT_END_SEC = 1.0


@dataclass(frozen=True, slots=True)
class _Claims:
    """The sheet AS SERVED, read off the segments by position: before any clock maps it onto ours."""

    starts: dict[int, float]
    #: One window per claimed line. A cue whose end is missing gets `_CLAIM_DEFAULT_END_SEC`; one whose end is
    #: at or before its start keeps its own zero length, which is what `ClaimMap.windows` preserves too.
    windows: dict[int, tuple[float, float]]
    #: Lines whose cue wrote a USABLE end of its own — after its start, so neither a defaulted end nor a
    #: zero-length or reversed one. Only such an end may be READ (`skipped_opening`, `end_bias`): LOG.md,
    #: "Caption cues: the two populations a duration floor separates".
    ends_given: set[int]


def _claims_as_served(segments: Sequence[Segment]) -> _Claims:
    """The claimed onsets, windows and written ends of `segments`. Untimed or malformed rows are skipped."""
    starts: dict[int, float] = {}
    windows: dict[int, tuple[float, float]] = {}
    ends_given: set[int] = set()
    for index, segment in enumerate(segments):
        start, end = segment.get("start"), segment.get("end")
        if not isinstance(start, (int, float)) or isinstance(start, bool):
            continue
        first = float(start)
        written = float(end) if isinstance(end, (int, float)) and not isinstance(end, bool) else None
        starts[index] = first
        windows[index] = (first, max(first + _CLAIM_DEFAULT_END_SEC if written is None else written, first))
        if written is not None and written > first:
            ends_given.add(index)
    return _Claims(starts=starts, windows=windows, ends_given=ends_given)


#: Claimed starts closer than this are one instant: a sheet stacking lines on one stamp.
_STACK_SEC = 0.05


#: A stack this tall or taller is lines the sheet gives no time, not a duet's two lines shown at once.
_STACK_MIN = 3


def _stacked_claims(starts: dict[int, float]) -> dict[int, str]:
    """Every line but the last of a run of `_STACK_MIN`+ lines claimed at one instant, with why: lines the
    sheet gives no time, which forced through the emissions take their neighbours' frames (extraedit's
    inserted verse, #6113). Design: docs/arch/04-alignment.md §4."""
    out: dict[int, str] = {}
    run: list[int] = []
    for index in [*sorted(starts), None]:
        if index is not None and run and abs(starts[index] - starts[run[-1]]) < _STACK_SEC:
            run.append(index)
            continue
        if len(run) >= _STACK_MIN:
            others = len(run) - 1
            out.update({at: f"stacked with {others} other line(s) at {starts[at]:.2f}s" for at in run[:-1]})
        run = [] if index is None else [index]
    return out


def _past_end_claims(starts: dict[int, float], duration_sec: float) -> frozenset[int]:
    """The lines claimed at or after the audio's end: a cut shorter than the sheet's (lactroi's outro, #6113).
    Binned from the published document only; the decode keeps them, so the anchors every repair reads off it
    are the ones it always had. Design: docs/arch/04-alignment.md §4."""
    return frozenset(at for at, s in starts.items() if duration_sec > 0 and s >= duration_sec)


def _bin_stacked(starts: dict[int, float], texts: list[str], dropped: list[str]) -> bool:
    """Blank `texts` at `_stacked_claims`' lines and name each in `dropped`; True if any was binned, so the
    caller re-decodes. Never every line still active. Design: docs/arch/04-alignment.md §4."""
    unheld = {at: why for at, why in _stacked_claims(starts).items() if at < len(texts) and texts[at]}
    if not unheld or len(unheld) >= sum(1 for text in texts if text):
        return False
    for at in sorted(unheld):
        dropped.append(f"[{at}] {texts[at][:40]!r} ({unheld[at]})")
        texts[at] = ""
    return True


def _without_past_end(
    generated: Generated, starts: dict[int, float], duration_sec: float, repairs: list[str]
) -> Generated:
    """`generated` less `_past_end_claims`' lines, named in `repairs`; unchanged if none or every line would
    go. Design: docs/arch/04-alignment.md §4."""
    past_end = _past_end_claims(starts, duration_sec)
    inside = tuple(line for line in generated.lines if line.index not in past_end)
    if not past_end or not inside or len(inside) == len(generated.lines):
        return generated
    gone, named = len(generated.lines) - len(inside), " ".join(f"[{at}]" for at in sorted(past_end))
    repairs.append(f"left {gone} line(s) untimed, claimed past the audio's end: {named}")
    return replace(generated, lines=inside)
