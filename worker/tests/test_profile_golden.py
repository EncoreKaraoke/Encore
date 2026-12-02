"""The song profile's numbers, pinned EXACTLY to what they were before Speed PR 2 (#1756) made them cheaper.

Key, loudness and vocal range are what rotation, On deck and the loudness pulldown read, and a faster rewrite
must not move one of them by a bit. The signals are synthetic and seeded, so no recording is committed: a sung
line with vibrato and a slide over a hum and a breath of noise, and a chord progression with a bass line. The
expected values were read off main's implementation (`d3c54c15`) and are compared with `==`, never `approx`.
"""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

from encore_worker.domain.audio import key, loudness, profile, vocal_range

RATE = 44100


def _voice(seconds: float = 24.0) -> np.ndarray:
    """A sung line: notes a third apart with 5.5 Hz vibrato and a slide, gaps of breath, over a quiet hum."""
    rng = np.random.default_rng(31)
    t = np.arange(int(seconds * RATE)) / RATE
    notes = np.array([57, 60, 64, 62, 60, 67, 65, 64], dtype=np.float64)  # A3 C4 E4 D4 C4 G4 F4 E4
    idx = np.minimum((t / (seconds / notes.size)).astype(int), notes.size - 1)
    midi = notes[idx] + 0.3 * np.sin(2 * np.pi * 5.5 * t) + np.where(idx == 5, (t % 3.0) / 3.0, 0.0)
    phase = 2 * np.pi * np.cumsum(440.0 * 2 ** ((midi - 69) / 12)) / RATE
    gate = (np.sin(2 * np.pi * t / (seconds / notes.size)) > -0.8).astype(np.float64)
    sung = 0.4 * gate * (np.sin(phase) + 0.3 * np.sin(2 * phase) + 0.1 * np.sin(3 * phase))
    return sung + 0.02 * np.sin(2 * np.pi * 110 * t) + 0.01 * rng.standard_normal(t.size)


def _band(seconds: float = 24.0) -> np.ndarray:
    """A I-vi-IV-V progression in G major with a bass line and a little noise."""
    rng = np.random.default_rng(7)
    t = np.arange(int(seconds * RATE)) / RATE
    chords = [(55, 59, 62), (52, 55, 59), (48, 52, 55), (50, 54, 57)]  # G Em C D
    out = np.zeros(t.size)
    span = int(t.size / 8)
    for i in range(8):
        sl = slice(i * span, (i + 1) * span)
        root, third, fifth = chords[i % 4]
        for n, amp in ((root - 12, 0.3), (root, 0.2), (third, 0.15), (fifth, 0.15)):
            out[sl] += amp * np.sin(2 * np.pi * 440.0 * 2 ** ((n - 69) / 12) * t[sl])
    return 0.5 * out + 0.005 * rng.standard_normal(t.size)


def _write(path: Path, mono: np.ndarray) -> str:
    """16-bit stereo, as demucs writes its stems."""
    pcm = np.clip(np.round(mono * 32767), -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(np.repeat(pcm, 2).tobytes())
    return str(path)


_HISTOGRAM = [
    0.011609977324263039, 3.9125623582766123, 0.09287981859410431, 0.0, 0.034829931972789115,
    0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
    2.3800453514739184, 0.011609977324263039, 0.011609977324263039, 4.771700680272091,
    0.046439909297052155, 2.3800453514739184, 0.034829931972789115, 4.806530612244881,
    2.403265306122444, 0.011609977324263039, 1.358367346938777, 1.0448979591836745,
    0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
    0.011609977324263039, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
    0.011609977324263039, 0.046439909297052155, 0.08126984126984127,
]  # fmt: skip
_RANGE = {
    "lowMidi": 44.48281366814319,
    "highMidi": 84.66783408239449,
    "p05Midi": 44.9973196116978,
    "p95Midi": 67.507407677574,
    "histogram": _HISTOGRAM,
}

#: Read off main's implementation; see the module docstring. The profile's key and loudness differ from the
#: bare calls' in the last digits because it reads the 16-bit WAV rather than the float signal.
GOLDEN: dict[str, object] = {
    "range": _RANGE,
    "key": (7, "major", 0.8787041199380692),
    "lufs": -18.35222451372241,
    "profile": {
        "keyTonic": 7,
        "keyMode": "major",
        "keyConfidence": 0.8787042972840856,
        **_RANGE,
        "loudnessLufs": -18.35248909569997,
    },
}


def test_the_vocal_range_is_exactly_mains(tmp_path: Path) -> None:
    got = vocal_range.summarize_wav(_write(tmp_path / "vocals.wav", _voice()))
    assert got == GOLDEN["range"]


def test_the_key_is_exactly_mains(tmp_path: Path) -> None:
    samples = _band()
    assert key.detect_key(samples, RATE) == GOLDEN["key"]


def test_the_loudness_is_exactly_mains() -> None:
    assert loudness.measure_lufs_samples(_band(), RATE) == GOLDEN["lufs"]


def test_the_whole_profile_is_exactly_mains(tmp_path: Path) -> None:
    built = profile.build_song_profile(
        _write(tmp_path / "no_vocals.wav", _band()), _write(tmp_path / "vocals.wav", _voice())
    )
    assert built == GOLDEN["profile"]
