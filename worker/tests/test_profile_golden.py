"""The song profile's numbers, pinned to what they were before Speed PR 2 (#1756) made them cheaper.

Key, loudness and vocal range are what rotation, On deck and the loudness pulldown read, and a faster rewrite
must not move one of them by a bit. The signals are synthetic and seeded, so no recording is committed: a sung
line with vibrato and a slide over a hum and a breath of noise, and a chord progression with a bass line.

Two kinds of check. The literals were read off main's implementation (`d3c54c15`) on aarch64 and hold to 1e-12
on any machine, since x86_64 moves the last digit. Bit-exactness is held on the machine running the test:
the batched pitch track against the frame-by-frame reference math, and the threaded profile against its parts.
"""

from __future__ import annotations

import math
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from encore_worker.domain.audio import key, loudness, profile, vocal_range, wav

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
    0.011609977324263039, 4.30730158730156, 0.10448979591836735, 0.0, 0.034829931972789115,
    0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
    2.3800453514739184, 0.011609977324263039, 0.011609977324263039, 4.771700680272091,
    0.046439909297052155, 2.3800453514739184, 0.034829931972789115, 4.806530612244881,
    2.403265306122444, 0.011609977324263039, 1.358367346938777, 1.0448979591836745,
    0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
    0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
    0.0, 0.058049886621315196, 0.06965986394557823,
]  # fmt: skip
#: Re-read after #4622 started the lag search at the first trough: the 110 Hz hum's frames in the breaths
#: now read as voiced (bucket 1, +0.39 s), which is the low-note fix. The sung buckets (13-24) did not move;
#: a few frames at the top end did, by a frame or two.
_RANGE = {
    "lowMidi": 44.48281366814319,
    "highMidi": 84.66783408239449,
    "p05Midi": 44.98198606672256,
    "p95Midi": 67.48089632722058,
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


def _close(got: object, want: object) -> bool:
    """Equal, with floats to 1e-12: the literals were read on aarch64, and libm and SIMD paths move the
    last digit on x86_64. Exactness on one machine is held by the reference tests below."""
    if isinstance(want, float):
        return isinstance(got, float) and math.isclose(got, want, rel_tol=1e-12)
    if isinstance(want, dict):
        return (
            isinstance(got, dict) and got.keys() == want.keys() and all(_close(got[k], want[k]) for k in want)
        )
    if isinstance(want, list | tuple):
        return (
            isinstance(got, list | tuple)
            and len(got) == len(want)
            and all(_close(g, w) for g, w in zip(got, want, strict=True))
        )
    return got == want


def test_the_vocal_range_is_mains(tmp_path: Path) -> None:
    got = vocal_range.summarize_wav(_write(tmp_path / "vocals.wav", _voice()))
    assert _close(got, GOLDEN["range"])


def test_the_key_is_mains(tmp_path: Path) -> None:
    samples = _band()
    assert _close(key.detect_key(samples, RATE), GOLDEN["key"])


def test_the_loudness_is_mains() -> None:
    assert _close(loudness.measure_lufs_samples(_band(), RATE), GOLDEN["lufs"])


def test_the_whole_profile_is_mains(tmp_path: Path) -> None:
    built = profile.build_song_profile(
        _write(tmp_path / "no_vocals.wav", _band()), _write(tmp_path / "vocals.wav", _voice())
    )
    assert _close(built, GOLDEN["profile"])


def _mains_pitch_track(samples: np.ndarray, rate: int) -> list[tuple[float, float]]:
    """The reference tracker math, one frame at a time: `d3c54c15`'s, with #4622's search start. The
    same-machine reference the batched track must equal to the bit."""
    n, hop = 2048, 512
    min_lag = max(1, int(rate / 1100.0))
    max_lag = min(n - 1, int(rate / 65.0))
    out: list[tuple[float, float]] = []
    for start in range(0, samples.size - n + 1, hop):
        frame = samples[start : start + n]
        frame = frame - frame.mean()
        energy = float(np.dot(frame, frame))
        if energy <= 0:
            out.append((0.0, 0.0))
            continue
        size = 1 << (2 * n - 1).bit_length()
        spec = np.fft.rfft(frame, size)
        corr = np.fft.irfft(spec * np.conj(spec), size)[:n] / energy
        # From the zero-lag peak's first trough (#4622), one lag at a time.
        first = min_lag
        while first < max_lag and corr[first + 1] < corr[first]:
            first += 1
        window = corr[first : max_lag + 1]
        peak_idx = int(np.argmax(window))
        lag: float = first + peak_idx
        clarity = float(window[peak_idx])
        if 0 < lag < corr.size - 1:
            i = int(lag)
            a, b, c = corr[i - 1], corr[i], corr[i + 1]
            denom = a - 2.0 * b + c
            if denom != 0:
                lag = lag + 0.5 * (a - c) / denom
        out.append((0.0, 0.0) if lag <= 0 else (rate / lag, clarity))
    return out


def test_the_batched_pitch_track_is_mains_frame_by_frame_to_the_bit() -> None:
    """On THIS machine, whatever it is: batching the forward FFT and threading must not move one bit."""
    samples = _voice()
    want = _mains_pitch_track(samples, RATE)
    assert [(f.f0_hz, f.clarity) for f in vocal_range.extract_pitch_track(samples, RATE)] == want
    with ThreadPoolExecutor(vocal_range.BLOCK_THREADS) as pool:  # the step's threads (#5466)
        threaded = vocal_range.extract_pitch_track(samples, RATE, pool=pool)
    assert [(f.f0_hz, f.clarity) for f in threaded] == want


def test_the_profile_is_its_parts_to_the_bit(tmp_path: Path) -> None:
    """The threaded profile equals its halves computed one after the other on the same machine."""
    inst = _write(tmp_path / "no_vocals.wav", _band())
    voc = _write(tmp_path / "vocals.wav", _voice())
    samples, rate = wav.read_wav_mono(inst)
    tonic, mode, confidence = key.detect_key(samples, rate)
    want = {
        "keyTonic": tonic,
        "keyMode": mode,
        "keyConfidence": confidence,
        **vocal_range.summarize_wav(voc),
        "loudnessLufs": loudness.measure_lufs_samples(samples, rate),
    }
    assert profile.build_song_profile(inst, voc) == want
    with ThreadPoolExecutor(profile.PROFILE_THREADS) as pool:  # the vocals half beside, as the step runs it
        assert profile.build_song_profile(inst, voc, pool=pool) == want
