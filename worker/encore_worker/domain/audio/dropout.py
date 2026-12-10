"""Faults in a separation that the instrumental's peak cannot show: NaN, a dropped span, silent vocals.

The peak floor refuses a WHOLE silent instrumental. A bad chunk (#1125) leaves the rest of the song loud: a
16-bit engine writes it as silence, a float32 one as NaN. The two stems sum to the mix, so where the mix is
audible they cannot both be silent; a span where they are is a dropped chunk, not a quiet passage.
"""

from __future__ import annotations

import numpy as np

#: The stems workflow's silence floor (16-bit silence measures about -91 dBFS), in dBFS and as a peak.
FLOOR_DBFS = -90.0
_FLOOR = 10 ** (FLOOR_DBFS / 20)
#: A window of the mix at least this loud cannot separate into two silent stems.
_AUDIBLE = 10 ** (-60.0 / 20)
_WINDOW_SEC = 0.1
#: The longest both stems may be silent under an audible mix. A demucs chunk is ~7.8 s.
MAX_DROPOUT_SEC = 1.0


def fault(
    instrumental: np.ndarray, vocals: np.ndarray | None, mix: np.ndarray | None, rate: int
) -> str | None:
    """Why these mono stems can't be published, or None. `mix` is the decoded input at the stems' `rate`."""
    for name, signal in (("instrumental", instrumental), ("vocals", vocals)):
        if signal is not None and not np.isfinite(signal).all():
            bad = int(np.count_nonzero(~np.isfinite(signal)))
            return f"the {name} stem has {bad} NaN or infinite samples"
    if vocals is None:
        return None
    if vocals.size == 0 or float(np.max(np.abs(vocals))) <= _FLOOR:
        return "the vocals stem is silent"
    if mix is None:
        return None
    width = max(1, int(rate * _WINDOW_SEC))
    n = min(len(instrumental), len(vocals), len(mix)) // width * width
    stems = np.maximum(np.abs(instrumental[:n]), np.abs(vocals[:n])).reshape(-1, width).max(axis=1)
    heard = np.abs(mix[:n]).reshape(-1, width).max(axis=1)
    run = longest = end = 0
    for i, dropped in enumerate((stems <= _FLOOR) & (heard >= _AUDIBLE)):
        run = run + 1 if dropped else 0
        if run > longest:
            longest, end = run, i + 1
    if longest * _WINDOW_SEC < MAX_DROPOUT_SEC:
        return None
    start = (end - longest) * _WINDOW_SEC
    return f"both stems are silent for {longest * _WINDOW_SEC:.1f} s from {start:.1f} s, where the mix is not"
