"""Song colours (proposal 31, PR 1): what the TV's backdrop reads to move with the song, computed once.

Three things, all pure numpy so they test against synthesised signals on a box with no models:

- **energy**: the instrumental's loudness every 50 ms, 0-255 against the song's own loud passages;
- **onsets**: when something is struck (a kick, a snare), from spectral flux on a 10 ms hop;
- **palette**: three colours from the song's thumbnail, mapped into the TV's stage tier.

The TV reads `energy` and `onsets` against the same position clock the lyrics use, so a swell lands on the
beat as the ball lands on the word. docs/arch/05-worker.md §3.2.
"""

from __future__ import annotations

import numpy as np

#: One envelope bin. The TV interpolates between bins; the beat check holds onsets to within one.
BIN_MS = 50
#: The onset detector's hop: finer than a bin, so an onset's time is not rounded to the bin it falls in.
HOP_MS = 10
#: The stage tier the existing visualizers are held to (`core/src/lib/tv/colors.ts`): dark, and never loud.
STAGE_L = 0.22
STAGE_C_MAX = 0.07


def energy(samples: np.ndarray, rate: int) -> list[int]:
    """RMS every `BIN_MS`, scaled so the song's loud passages (its 95th percentile) read 255."""
    hop = max(1, round(rate * BIN_MS / 1000))
    bins = len(samples) // hop
    if bins == 0:
        return []
    frames = samples[: bins * hop].reshape(bins, hop)
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    loud = float(np.percentile(rms, 95))
    if loud <= 1e-6:
        return [0] * bins
    return [int(v) for v in np.clip(np.round(rms / loud * 255), 0, 255)]


def onsets(samples: np.ndarray, rate: int) -> list[int]:
    """Onset times in ms: peaks of positive spectral flux on a log-magnitude spectrum.

    A peak counts when it is the largest within ±30 ms, stands above the mean of the 300 ms around it by
    a margin, and comes 60 ms or more after the last one: a kick is one onset, not three.
    """
    hop = max(1, round(rate * HOP_MS / 1000))
    size = 2048
    if len(samples) < size + hop:
        return []
    window = np.hanning(size)
    floor = 1e-3 * size / 4  # a full-scale sine's Hann peak is size/4
    # Vectorised end to end: this runs in a thread beside the profile, and Python-level loops would hold the
    # GIL it needs (a 4-minute song is 24 000 frames). The frames are views, transformed in blocks.
    frames = np.lib.stride_tricks.sliding_window_view(samples, size)[::hop]
    count = len(frames)
    flux = np.zeros(count)
    previous: np.ndarray | None = None
    for start in range(0, count, 512):
        spectrum = np.abs(np.fft.rfft(frames[start : start + 512] * window, axis=1))
        # Bins under -60 dBFS are floored to nothing: the log would magnify their wobble into fake hits.
        spectrum[spectrum < floor] = 0
        mag = np.log1p(100 * spectrum)
        prior = np.vstack([mag[:1] if previous is None else previous[None, :], mag[:-1]])
        flux[start : start + len(mag)] = np.maximum(mag - prior, 0).sum(axis=1)
        previous = mag[-1]
    flux[0] = 0
    peak = 3  # ±30 ms
    around = 15  # ±150 ms
    local_mean = np.convolve(flux, np.ones(2 * around + 1) / (2 * around + 1), mode="same")
    local_max = np.lib.stride_tricks.sliding_window_view(np.pad(flux, peak, constant_values=-1), 2 * peak + 1)
    margin = 0.5 * float(np.median(flux) + 1e-9) + 0.1 * float(np.mean(flux))
    # A RATIO over the local mean as well as a margin: a steady tone's flux wobbles, but never doubles. And a
    # floor: with nothing struck, flux is rounding noise, which a relative test alone would pass.
    is_peak = (flux >= 5.0) & (flux >= local_max.max(axis=1)) & (flux > 1.6 * local_mean + margin)
    found: list[int] = []
    last = -(10**9)
    for i in np.flatnonzero(is_peak):  # a few hundred candidates, not every frame
        at = round((int(i) * hop + size / 2) / rate * 1000)
        if at - last >= 60:
            found.append(at)
            last = at
    return found


def _srgb_to_linear(c: np.ndarray) -> np.ndarray:
    out: np.ndarray = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return out


def _linear_to_srgb(c: np.ndarray) -> np.ndarray:
    c = np.clip(c, 0, 1)
    out: np.ndarray = np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(c, 1 / 2.4) - 0.055)
    return out


def _to_oklab(rgb: np.ndarray) -> np.ndarray:
    """sRGB in [0, 1], shape (n, 3), to OKLab (Björn Ottosson's matrices)."""
    lin = _srgb_to_linear(rgb)
    lms = lin @ np.array(
        [
            [0.4122214708, 0.2119034982, 0.0883024619],
            [0.5363325363, 0.6806995451, 0.2817188376],
            [0.0514459929, 0.1073969566, 0.6299787005],
        ]
    )
    lms = np.cbrt(lms)
    lab: np.ndarray = lms @ np.array(
        [
            [0.2104542553, 1.9779984951, 0.0259040371],
            [0.7936177850, -2.4285922050, 0.7827717662],
            [-0.0040720468, 0.4505937099, -0.8086757660],
        ]
    )
    return lab


def _from_oklab(lab: np.ndarray) -> np.ndarray:
    lms = lab @ np.array(
        [
            [1.0, 1.0, 1.0],
            [0.3963377774, -0.1055613458, -0.0894841775],
            [0.2158037573, -0.0638541728, -1.2914855480],
        ]
    )
    lin = (lms**3) @ np.array(
        [
            [4.0767416621, -1.2684380046, -0.0041960863],
            [-3.3077115913, 2.6097574011, -0.7034186147],
            [0.2309699292, -0.3413193965, 1.7076147010],
        ]
    )
    return _linear_to_srgb(lin)


def palette(rgb: np.ndarray, k: int = 3) -> list[str]:
    """`k` colours of an image (H×W×3, uint8), biggest cluster first, each moved into the stage tier.

    k-means in OKLab, seeded from lightness quantiles so the same image always gives the same colours.
    The tier keeps each colour's hue, sets its lightness to `STAGE_L` and caps its chroma at `STAGE_C_MAX`.
    """
    pixels = _to_oklab(rgb.reshape(-1, 3).astype(np.float64) / 255)
    order = np.argsort(pixels[:, 0], kind="stable")
    centres = pixels[order[[int(len(order) * (2 * j + 1) / (2 * k)) for j in range(k)]]].copy()
    for _ in range(12):
        nearest = np.argmin(((pixels[:, None, :] - centres[None, :, :]) ** 2).sum(axis=2), axis=1)
        for j in range(k):
            members = pixels[nearest == j]
            if len(members):
                centres[j] = members.mean(axis=0)
    sizes = np.bincount(nearest, minlength=k)
    out: list[str] = []
    for biggest in np.argsort(-sizes, kind="stable"):
        a, b = centres[biggest][1], centres[biggest][2]
        chroma = float(np.hypot(a, b))
        scale = min(1.0, STAGE_C_MAX / chroma) if chroma > 0 else 0.0
        srgb = _from_oklab(np.array([[STAGE_L, a * scale, b * scale]]))[0]
        out.append("#" + "".join(f"{round(float(v) * 255):02x}" for v in srgb))
    return out


def build(
    samples: np.ndarray, rate: int, thumbnail: bytes | None, width: int, height: int
) -> dict[str, object]:
    """The `derived/visual/{id}.json` record. `palette` is None without a thumbnail (a library file).

    `thumbnail` is `width`×`height` RGB24, as `cli.thumbnail_rgb` decodes it.
    """
    image = None
    if thumbnail is not None and len(thumbnail) == width * height * 3:
        image = np.frombuffer(thumbnail, dtype=np.uint8).reshape(height, width, 3)
    return {
        "binMs": BIN_MS,
        "energy": energy(samples, rate),
        "onsetsMs": onsets(samples, rate),
        "palette": palette(image) if image is not None else None,
    }
