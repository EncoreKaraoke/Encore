"""Mel-Band RoFormer Kim Vocal 2 on torch, for a box without MLX: the default background upgrade (#6015).

The same checkpoint `melband-kim-vocal-2` runs through MLX on a Mac (the MLX copy's source, sha256 equal).
Here it runs in the zoo's child (`audiosep._child`), which holds audio-separator's torch Mel-Band code. The
WEIGHTS DO NOT come through the zoo's downloader, which fetches from an unpinned mirror list: they come from
the model's own repo at a pinned commit, are refused unless their sha256 matches, and are placed under the
names the child looks for, so it never downloads them. Measured:
docs/benchmarks/stem-separation/results-cpu-3songs.md.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import os
import shutil
import tempfile
import threading

from encore_worker.adapters.audiosep import ZooSeparator, _heartbeat
from encore_worker.adapters.melband import resolve
from encore_worker.adapters.ports import ProgressSink
from encore_worker.adapters.separate import SeparationRefused, Stems
from encore_worker.adapters.zoo import ZooModel

#: MIT. The checkpoint `mlx-community/mel-roformer-kim-vocal-2-mlx` was converted from.
REPO = "KimberleyJSN/melbandroformer"
REVISION = "ac9b0614ab3cd7f77219e18ba494dfd93956c348"
SOURCE_FILE = "MelBandRoformer.ckpt"
SHA256 = "87201f4d31afb5bc79993230fc49446918425574db48c01c405e44f365c7559e"

#: The names audio-separator 0.45 knows this checkpoint by: present on disk, its downloader skips them.
CKPT = "vocals_mel_band_roformer.ckpt"
CONFIG = "vocals_mel_band_roformer.yaml"
#: The model's published config. The window sizes are a tuple: the library's type check refuses a list.
_CONFIG: dict[str, dict[str, object]] = {
    "audio": {
        "chunk_size": 352800,
        "dim_f": 1024,
        "dim_t": 256,
        "hop_length": 441,
        "n_fft": 2048,
        "num_channels": 2,
        "sample_rate": 44100,
        "min_mean_abs": 0.001,
    },
    "model": {
        "dim": 384,
        "depth": 6,
        "stereo": True,
        "num_stems": 1,
        "time_transformer_depth": 1,
        "freq_transformer_depth": 1,
        "num_bands": 60,
        "dim_head": 64,
        "heads": 8,
        "attn_dropout": 0,
        "ff_dropout": 0,
        "flash_attn": True,
        "dim_freqs_in": 1025,
        "sample_rate": 44100,
        "stft_n_fft": 2048,
        "stft_hop_length": 441,
        "stft_win_length": 2048,
        "stft_normalized": False,
        "mask_estimator_depth": 2,
        "multi_stft_resolution_loss_weight": 1.0,
        "multi_stft_resolutions_window_sizes": (4096, 2048, 1024, 512, 256),
        "multi_stft_hop_size": 147,
        "multi_stft_normalized": False,
    },
    "training": {"instruments": ["vocals", "other"], "target_instrument": "vocals"},
    "inference": {"dim_t": 1101, "num_overlap": 1, "chunk_size": 352800},
}

#: The zoo's entry for the same file, so the child loads it with the library's own MDXC path.
ZOO = ZooModel(
    name="Roformer Model: MelBand Roformer | Vocals by Kimberley Jensen",
    token="roformer-model-melband-roformer-vocals-by-kimberley-jensen",
    architecture="MDXC",
    filename=CKPT,
    stems=("vocals", "other"),
    role_source="declared",
    upstream_instrumental_sdr=None,
    upstream_vocals_sdr=None,
)


def _yaml(value: object) -> str:
    """Flow-style YAML, as the library's `yaml.FullLoader` reads it: JSON scalars, and the
    `!!python/tuple` tag the model's upstream config uses."""
    if isinstance(value, dict):
        return "{" + ", ".join(f"{json.dumps(k)}: {_yaml(v)}" for k, v in value.items()) + "}"
    if isinstance(value, tuple):
        return "!!python/tuple [" + ", ".join(_yaml(v) for v in value) + "]"
    if isinstance(value, list):
        return "[" + ", ".join(_yaml(v) for v in value) + "]"
    return json.dumps(value)


CONFIG_TEXT = _yaml(_CONFIG) + "\n"


def _config_current(path: str) -> bool:
    try:
        with open(path, encoding="utf-8") as f:
            return f.read() == CONFIG_TEXT
    except OSError:
        return False


def downloaded(model_file_dir: str) -> bool:
    return os.path.isfile(os.path.join(model_file_dir, CKPT))


def sha256_of(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


#: Checkpoints this process has hashed, by (path, size, mtime): one 913 MB hash per file, not per job.
_verified: set[tuple[str, int, int]] = set()


def _pinned(path: str) -> bool:
    """Whether the file at `path` is the pinned checkpoint. A file already there may not be ours: the
    zoo's own downloader writes the same name from its unpinned mirrors, so its presence proves nothing."""
    try:
        st = os.stat(path)
    except OSError:
        return False
    key = (path, st.st_size, st.st_mtime_ns)
    if key not in _verified:
        if sha256_of(path) != SHA256:
            return False
        _verified.add(key)
    return True


def fetch(model_file_dir: str, on_progress: ProgressSink | None = None) -> None:
    """Place the pinned checkpoint and its config in `model_file_dir`, once. The download lands in a side
    directory and is renamed in whole after its sha256 checks, so a killed or tampered one is never loaded.
    A file already there with another sha256 is replaced the same way.
    shortcut: two first upgrades at once on one box each download; add a file lock if boxes run several."""
    os.makedirs(model_file_dir, exist_ok=True)
    config = os.path.join(model_file_dir, CONFIG)
    if not _config_current(config):
        partial = f"{config}.partial-{os.getpid()}"
        with open(partial, "w", encoding="utf-8") as out:
            out.write(CONFIG_TEXT)
        os.replace(partial, config)
    if _pinned(os.path.join(model_file_dir, CKPT)):
        return
    from huggingface_hub import hf_hub_download  # noqa: PLC0415 - lazy, as every ML import here

    side = tempfile.mkdtemp(prefix=".melband-", dir=model_file_dir)
    stop = threading.Event()
    # 913 MB says nothing while it streams: the ticker keeps the job's lease alive meanwhile.
    ticker = threading.Thread(target=_heartbeat, args=(on_progress, stop), daemon=True)
    ticker.start()
    try:
        got = hf_hub_download(REPO, SOURCE_FILE, revision=REVISION, local_dir=side)
        if sha256_of(got) != SHA256:
            raise SeparationRefused(f"{REPO}@{REVISION[:8]} {SOURCE_FILE} is not the pinned checkpoint")
        os.replace(got, os.path.join(model_file_dir, CKPT))
    finally:
        stop.set()
        ticker.join(timeout=10)
        with contextlib.suppress(OSError):
            shutil.rmtree(side)


class TorchMelBand:
    """`Separator` for `engine: "melband"` on a box without MLX. `build_separator` returns it when
    audio-separator imports, which is what `stems:melband` is advertised on."""

    name = "melband"
    #: For the stems completion (#5052), as `TorchDemucs`.
    backend = "torch"

    def __init__(self, *, model: str | None = None, model_file_dir: str, device: str = "cpu") -> None:
        self._token = resolve(model)
        self._dir = model_file_dir
        self._zoo = ZooSeparator(token=ZOO.token, model_file_dir=model_file_dir, device=device, model=ZOO)

    @property
    def model(self) -> str:
        return self._token

    @property
    def device(self) -> str:
        return self._zoo.device

    def separate(self, input_wav: str, out_dir: str, *, on_progress: ProgressSink | None = None) -> Stems:
        fetch(self._dir, on_progress)
        stems = self._zoo.separate(input_wav, out_dir, on_progress=on_progress)
        return Stems(
            instrumental_path=stems.instrumental_path, vocals_path=stems.vocals_path, engine=self.name
        )


__all__ = ["CKPT", "CONFIG", "REPO", "REVISION", "SHA256", "TorchMelBand", "downloaded", "fetch"]
