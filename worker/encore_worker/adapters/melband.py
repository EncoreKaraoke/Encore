"""Mel-Band RoFormer on Metal through `mlx-audio`, in-process: `melband-kim-vocal-2` (#3962).

The model returns vocals only, and the instrumental is `mixture - vocals`, so the two stems are sample-aligned
by construction. The song is CHUNKED WITH OVERLAP-ADD at the model config's own `chunk_size`. That is a
correctness rule, not a speed one: handed a whole song in one call the model returns SILENCE, depending on the
length and with no error (docs/benchmarks/stem-separation/README.md, "Findings that came out of running
these"). Each chunk is Hann-windowed and the sum is divided by the summed window, so the crossfades come back
at unity gain instead of rippling at every boundary. Ported from that benchmark's `run_melband`.

The hermetic tests stub `mlx` and `mlx_audio`. Whether the stems carry sound on a real Mac is #3955's run.
"""

from __future__ import annotations

import os
import threading
from collections.abc import Callable
from typing import Any

import numpy as np

from encore_worker.adapters import proc
from encore_worker.adapters.ports import ProgressSink
from encore_worker.adapters.separate import Stems, UnknownModel
from encore_worker.host.mlrt import ML_LOCK

#: Allowlist token -> (Hugging Face repo, `MelRoFormerConfig` preset). The token is what core names.
MODELS = {"melband-kim-vocal-2": ("mlx-community/mel-roformer-kim-vocal-2-mlx", "kim_vocal_2")}
DEFAULT_MODEL = "melband-kim-vocal-2"
#: A tail shorter than this carries no usable context; the chunk before it already covers it.
_MIN_TAIL = 256

#: Loaded models by token. Kept for the worker's life: a load after the first is a fraction of a second, but
#: the first downloads the weights.
_models: dict[str, tuple[Any, int]] = {}
_load_lock = threading.Lock()


def resolve(token: str | None) -> str:
    """An allowlist token, or the default when the job named none. An explicit unknown one RAISES (#3830)."""
    chosen = token or DEFAULT_MODEL
    if chosen not in MODELS:
        raise UnknownModel(f"unknown melband model {chosen!r}; expected one of {sorted(MODELS)}")
    return chosen


def overlap_add(
    mix: np.ndarray,
    chunk: int,
    infer: Callable[[np.ndarray], np.ndarray],
    *,
    on_chunk: Callable[[int, int], None] | None = None,
) -> np.ndarray:
    """The vocals for `mix` (samples x channels). Every `infer` call gets exactly `chunk` samples, zero-padded
    at the end of the song, and returns the same shape. `on_chunk(done, total)` runs after each call."""
    n = len(mix)
    if n <= chunk:
        if on_chunk:
            on_chunk(0, 1)
        out = infer(np.pad(mix, ((0, chunk - n), (0, 0))))[:n]
        if on_chunk:
            on_chunk(1, 1)
        return out.astype(np.float32)
    hop = chunk // 2  # 50% overlap, per the model card
    starts = [s for s in range(0, n, hop) if n - s >= _MIN_TAIL]
    # float32 like the mix: a 4-minute stereo song is ~85 MB a buffer in float64, for precision nothing reads.
    acc = np.zeros(mix.shape, dtype=np.float32)
    weight = np.zeros((n, 1), dtype=np.float32)
    window = np.hanning(chunk).astype(np.float32)[:, None]
    for i, start in enumerate(starts):
        if on_chunk:
            on_chunk(i, len(starts))
        piece = mix[start : start + chunk]
        size = len(piece)
        out = infer(np.pad(piece, ((0, chunk - size), (0, 0))))[:size]
        acc[start : start + size] += out * window[:size]
        weight[start : start + size] += window[:size]
    if on_chunk:
        on_chunk(len(starts), len(starts))
    # Where the window sums to ~0 (the song's very first sample) keep the zero rather than divide by it.
    return (acc / np.where(weight > 1e-6, weight, np.float32(1.0))).astype(np.float32)


def _download(repo: str) -> str:
    """Fetch the weights into the Hugging Face cache and return their local directory. Called before
    `ML_LOCK` is taken, so a first download (hundreds of MB) never holds the card from an alignment."""
    from huggingface_hub import snapshot_download  # noqa: PLC0415

    return str(snapshot_download(repo))


def _load(token: str, path: str) -> tuple[Any, int]:
    """The model and its `chunk_size`, loaded once per worker from `_download`'s local `path`. A path that
    exists is used as is (`mlx_audio.utils.get_model_path`), so nothing here calls the Hub under the lock."""
    with _load_lock:
        if token not in _models:
            from mlx_audio.sts.models.mel_roformer import MelRoFormer, MelRoFormerConfig  # noqa: PLC0415

            config = getattr(MelRoFormerConfig, MODELS[token][1])()
            model = MelRoFormer.from_pretrained(path, config=config)
            model.eval()
            _models[token] = (model, int(config.chunk_size))
        return _models[token]


class MelBand:
    """`Separator` over `mlx-audio`'s Mel-Band RoFormer. `build_separator` returns it only when
    `mlx_audio` imports, and core routes to it only on a box that proved `stems:melband-mlx`."""

    #: The engine id a job names (`engine: "melband"`), as `roformer` and `audiosep` are.
    name = "melband"
    #: MLX, for the stems completion (#5052), as `MlxDemucs`.
    backend = "mlx"

    def __init__(self, *, model: str | None = None) -> None:
        self._token = resolve(model)

    @property
    def model(self) -> str:
        return self._token

    def separate(self, input_wav: str, out_dir: str, *, on_progress: ProgressSink | None = None) -> Stems:
        import mlx.core as mx  # noqa: PLC0415
        import soundfile as sf  # noqa: PLC0415

        token = proc.current_token.get()
        argv = [self.name, self._token]

        def chunk_done(done: int, total: int) -> None:
            if on_progress:
                on_progress(100 * done // total)
            # In-process, so there is no child to kill: a stop is honoured between chunks.
            if token is not None and token.cancelled:
                raise proc.ToolFailed(argv, -1, "cancelled")

        def infer(piece: np.ndarray) -> np.ndarray:
            return np.array(model(mx.array(piece.T)[None])[0]).T

        mix, rate = sf.read(input_wav, dtype="float32", always_2d=True)
        # Empty once loaded: `_load` returns the kept model without reading it.
        path = "" if self._token in _models else _download(MODELS[self._token][0])
        # Metal is the only device this runs on, so it holds the card whatever the box's `device` says.
        with ML_LOCK:
            model, chunk = _load(self._token, path)
            vocals = overlap_add(mix, chunk, infer, on_chunk=chunk_done)
        stems_dir = os.path.join(out_dir, "melband")
        os.makedirs(stems_dir, exist_ok=True)
        vocals_path = os.path.join(stems_dir, "vocals.wav")
        instrumental_path = os.path.join(stems_dir, "instrumental.wav")
        # 16-bit like the decoded input; `domain/audio/wav.py` reads stems with `wave`, which has no float.
        # soundfile CLIPS to [-1, 1] on the way to PCM_16, and `mix - vocals` can overshoot where the model's
        # vocals are out of phase with the mix: those peaks are flattened, as in the benchmark that rated it.
        sf.write(vocals_path, vocals, rate, subtype="PCM_16")
        sf.write(instrumental_path, mix[: len(vocals)] - vocals, rate, subtype="PCM_16")
        return Stems(instrumental_path=instrumental_path, vocals_path=vocals_path, engine=self.name)


__all__ = ["DEFAULT_MODEL", "MODELS", "MelBand", "overlap_add", "resolve"]
