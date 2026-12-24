"""#6015: Mel-Band Kim on torch, the default background upgrade off a Mac. The weights are the pinned
commit's, sha256-checked before they are placed, and never fetched by the zoo's own downloader; a box with
the zoo advertises `stems:melband` and builds this for a job naming `melband`."""

from __future__ import annotations

import hashlib
import os
import sys
import types
from pathlib import Path
from typing import Any

import pytest

from encore_worker.adapters import catalogue, melband_torch, zoo
from encore_worker.adapters import separate as sep
from encore_worker.adapters.audiosep import ZooSeparator
from encore_worker.host import hardware

WEIGHTS = b"pretend checkpoint"


def hub(monkeypatch: pytest.MonkeyPatch, payload: bytes = WEIGHTS) -> list[dict[str, Any]]:
    """A stand-in `huggingface_hub` whose download writes `payload` and records what it was asked for."""
    asked: list[dict[str, Any]] = []

    def hf_hub_download(repo: str, filename: str, *, revision: str, local_dir: str) -> str:
        asked.append({"repo": repo, "filename": filename, "revision": revision})
        path = os.path.join(local_dir, filename)
        Path(path).write_bytes(payload)
        return path

    stub = types.SimpleNamespace(hf_hub_download=hf_hub_download)
    monkeypatch.setitem(sys.modules, "huggingface_hub", stub)
    monkeypatch.setattr(melband_torch, "SHA256", hashlib.sha256(WEIGHTS).hexdigest())
    return asked


def test_the_pinned_checkpoint_is_placed_under_the_zoo_name_with_its_config(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked = hub(monkeypatch)
    melband_torch.fetch(str(tmp_path))
    assert asked == [
        {"repo": melband_torch.REPO, "filename": "MelBandRoformer.ckpt", "revision": melband_torch.REVISION}
    ]
    assert (tmp_path / melband_torch.CKPT).read_bytes() == WEIGHTS
    yaml = pytest.importorskip("yaml")
    # Read as the library reads it: its type check on the model refuses a list where it wants a tuple.
    config = yaml.load((tmp_path / melband_torch.CONFIG).read_text(), Loader=yaml.FullLoader)
    assert config == melband_torch._CONFIG
    assert config["model"]["multi_stft_resolutions_window_sizes"] == (4096, 2048, 1024, 512, 256)
    assert sorted(p.name for p in tmp_path.iterdir()) == [melband_torch.CKPT, melband_torch.CONFIG]
    # Placed once: a second upgrade downloads nothing, and a stale config is written over.
    (tmp_path / melband_torch.CONFIG).write_text("{}")
    melband_torch.fetch(str(tmp_path))
    assert len(asked) == 1
    assert (tmp_path / melband_torch.CONFIG).read_text() == melband_torch.CONFIG_TEXT


def test_a_checkpoint_whose_sha256_differs_is_refused_and_never_placed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    hub(monkeypatch, payload=b"someone else's weights")
    with pytest.raises(sep.SeparationRefused, match="not the pinned checkpoint"):
        melband_torch.fetch(str(tmp_path))
    assert not melband_torch.downloaded(str(tmp_path))
    assert [p.name for p in tmp_path.iterdir()] == [melband_torch.CONFIG]


def test_a_checkpoint_already_there_with_another_sha256_is_replaced_by_the_pinned_one(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # The zoo's unpinned downloader writes the same name, so a file being there proves nothing.
    (tmp_path / melband_torch.CKPT).write_bytes(b"a mirror's copy")
    asked = hub(monkeypatch)
    melband_torch.fetch(str(tmp_path))
    assert len(asked) == 1
    assert (tmp_path / melband_torch.CKPT).read_bytes() == WEIGHTS
    melband_torch.fetch(str(tmp_path))
    assert len(asked) == 1


def test_separating_fetches_first_then_runs_the_zoo_child_on_the_placed_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    hub(monkeypatch)
    ran: list[tuple[str, str]] = []

    def separate(self: Any, input_wav: str, out_dir: str, *, on_progress: object = None) -> sep.Stems:
        assert melband_torch.downloaded(self._model_file_dir)
        ran.append((self._model.filename, self._device))
        return sep.Stems(instrumental_path="i.wav", vocals_path="v.wav", engine=self.name)

    monkeypatch.setattr(ZooSeparator, "separate", separate)
    built = melband_torch.TorchMelBand(model_file_dir=str(tmp_path), device="cpu")
    got = built.separate("in.wav", str(tmp_path / "out"))
    assert ran == [(melband_torch.CKPT, "cpu")]
    assert (got.engine, got.instrumental_path, got.vocals_path) == ("melband", "i.wav", "v.wav")
    assert (built.model, built.backend) == ("melband-kim-vocal-2", "torch")


def test_a_job_naming_melband_without_mlx_gets_the_torch_one_where_the_zoo_imports(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(hardware, "module_available", lambda name: name == "audio_separator")
    built: Any = sep.build_separator(
        "torch", engine="melband", mlx_bin="", ffmpeg_bin="ffmpeg", zoo_model_dir=str(tmp_path)
    )
    assert isinstance(built, melband_torch.TorchMelBand)
    with pytest.raises(sep.UnknownModel):
        sep.build_separator(
            "torch", engine="melband", model="no-such", mlx_bin="", ffmpeg_bin="ffmpeg", zoo_model_dir=""
        )


def test_the_zoo_proves_stems_melband_and_the_catalogue_says_whether_the_weights_are_here(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(hardware, "binary_available", lambda _bin: True)
    monkeypatch.setattr(hardware, "module_available", lambda name: name in ("demucs", "audio_separator"))
    caps = hardware.capabilities(backend="torch")
    assert {"stems:melband", "stems:audiosep"} <= caps and "stems:melband-mlx" not in caps
    monkeypatch.setattr(zoo, "catalogue", lambda: ())
    listed = [m for m in catalogue.stems({"stems:melband"}, str(tmp_path)) if m.id == "melband-kim-vocal-2"]
    assert [(m.downloaded, m.rank) for m in listed] == [(False, 35)]
    (tmp_path / melband_torch.CKPT).write_bytes(WEIGHTS)
    assert [m.downloaded for m in catalogue.stems({"stems:melband"}, str(tmp_path))] == [True]
    # A Mac lists the model once, its MLX runtime first.
    mac = [m.id for m in catalogue.stems({"stems:melband-mlx", "stems:melband"}, str(tmp_path))]
    assert mac.count("melband-kim-vocal-2") == 1


def test_mlx_alone_proves_stems_melband_and_a_blocked_mlx_keeps_it_only_where_torch_can_run_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(hardware, "binary_available", lambda _bin: True)
    monkeypatch.setattr(hardware, "module_available", lambda name: name == "mlx_audio")
    mac = hardware.capabilities(backend="mlx")
    assert {"stems:melband-mlx", "stems:melband"} <= mac
    blocked = {"stems:melband-mlx": "ImportError"}
    assert not {"stems:melband-mlx", "stems:melband"} & hardware.offered(mac, blocked)
    both = mac | {"stems:audiosep"}
    assert hardware.offered(both, blocked) == both - {"stems:melband-mlx"}
    assert hardware.offered(mac, {}) == mac
