"""#3919: a zoo separation runs in a child the job can kill, and on CPU it leaves `ML_LOCK` free.

A fake `audio_separator` package stands in for the library, on the child's PYTHONPATH and this process's
path alike; `FAKE_ZOO` says whether it hangs, takes a moment, or writes a bass and a treble stem.
"""

from __future__ import annotations

import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import soundfile as sf

from encore_worker.adapters import audiosep, proc, zoo
from encore_worker.host.mlrt import ML_LOCK

FAKE = """
import os, time
import numpy as np, soundfile as sf

class Separator:
    def __init__(self, output_dir, model_file_dir, log_level, mdxc_params):
        self.out, self.models, self.mdxc = output_dir, model_file_dir, mdxc_params

    def download_file_if_not_exists(self, url, output_path):
        if os.path.isfile(output_path):
            return
        with open(output_path, "wb") as f:
            f.write(b"half a checkpoint")
            f.flush()
            if os.environ.get("FAKE_ZOO") == "killed-mid-download":
                os.kill(os.getpid(), 9)
            f.write(b" and the rest")

    def load_model(self, model_filename):
        os.makedirs(self.models, exist_ok=True)
        path = os.path.join(self.models, model_filename)
        self.download_file_if_not_exists("https://example.invalid/m", path)

    def separate(self, path):
        how = os.environ.get("FAKE_ZOO", "ok")
        with open(os.path.join(self.out, "cuda.txt"), "w") as f:
            f.write(os.environ.get("CUDA_VISIBLE_DEVICES", "unset"))
        time.sleep({"hang": 8, "slow": 1.5}.get(how, 0))
        # The library's own fault: its long segment crashes from 10 s up to the checkpoint's 11 s chunk.
        if 10.0 <= sf.info(path).duration < 11.0 and not self.mdxc["override_model_segment_size"]:
            raise RuntimeError("The size of tensor a (0) must match the size of tensor b")
        t = np.arange(44100) / 44100
        for name, freqs in (("bass", (55.0, 80.0, 110.0)), ("treble", (330.0, 660.0, 990.0))):
            wave = sum(0.3 * np.sin(2 * np.pi * f * t) for f in freqs)
            # It writes stems at the input's bit depth, so a 24-bit input gives 24-bit stems.
            sf.write(os.path.join(self.out, name + ".wav"), wave, 44100, subtype=sf.info(path).subtype)
"""


@pytest.fixture
def zoo_sep(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> audiosep.ZooSeparator:
    pkg = tmp_path / "fake" / "audio_separator"
    pkg.mkdir(parents=True)
    (pkg / "__init__.py").write_text("")
    (pkg / "separator.py").write_text(FAKE)
    monkeypatch.syspath_prepend(str(pkg.parent))
    monkeypatch.setenv("PYTHONPATH", f"{pkg.parent}:{':'.join(sys.path)}")
    for name in ("audio_separator", "audio_separator.separator"):
        monkeypatch.delitem(sys.modules, name, raising=False)
    monkeypatch.setattr(zoo, "by_token", lambda token: SimpleNamespace(token=token, filename="fake.ckpt"))
    (tmp_path / "out").mkdir()
    write_input(tmp_path, seconds=1.0)
    return audiosep.ZooSeparator(token="fake", model_file_dir=str(tmp_path / "models"))


def write_input(tmp_path: Path, *, seconds: float, subtype: str = "PCM_16") -> None:
    sf.write(tmp_path / "in.wav", np.zeros((int(seconds * 44100), 2)), 44100, subtype=subtype)


def run(sep: audiosep.ZooSeparator, tmp_path: Path) -> audiosep.ZooSeparation:
    return sep.separate_verbosely(str(tmp_path / "in.wav"), str(tmp_path / "out"))


def test_a_zoo_separation_still_names_its_stems_by_measurement(
    zoo_sep: audiosep.ZooSeparator, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_ZOO", "ok")
    got = run(zoo_sep, tmp_path)
    assert Path(got.stems.instrumental_path).name == "bass.wav"
    assert Path(str(got.stems.vocals_path)).name == "treble.wav"


def test_a_24_bit_input_is_named_by_measurement_not_refused_after_separating(
    zoo_sep: audiosep.ZooSeparator, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_ZOO", "ok")
    write_input(tmp_path, seconds=1.0, subtype="PCM_24")
    got = run(zoo_sep, tmp_path)
    assert Path(got.stems.instrumental_path).name == "bass.wav"


@pytest.mark.parametrize("seconds", [10.0, 10.5])
def test_an_input_between_10_s_and_the_chunk_separates_on_the_short_segment(
    zoo_sep: audiosep.ZooSeparator, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, seconds: float
) -> None:
    monkeypatch.setenv("FAKE_ZOO", "ok")
    write_input(tmp_path, seconds=seconds)
    got = run(zoo_sep, tmp_path)
    assert Path(str(got.stems.vocals_path)).name == "treble.wav"


def test_a_hung_zoo_separation_is_stalled_and_killed(
    zoo_sep: audiosep.ZooSeparator, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_ZOO", "hang")
    monkeypatch.setattr(audiosep, "ZOO_IDLE_SEC", 1.0, raising=False)
    began = time.monotonic()
    with pytest.raises(proc.Stalled):
        run(zoo_sep, tmp_path)
    assert time.monotonic() - began < 5


def test_a_cancelled_zoo_job_stops_its_separation_and_frees_the_slot(
    zoo_sep: audiosep.ZooSeparator, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_ZOO", "hang")
    token = proc.CancelToken()
    bound = proc.current_token.set(token)
    threading.Timer(0.5, token.cancel).start()
    began = time.monotonic()
    try:
        with pytest.raises(proc.ToolFailed, match="cancelled"):
            run(zoo_sep, tmp_path)
    finally:
        proc.current_token.reset(bound)
    assert time.monotonic() - began < 5
    assert token.wait_idle(0), "the slot is not held after the separation is stopped"


def test_a_zoo_separation_leaves_the_ml_lock_to_alignment(
    zoo_sep: audiosep.ZooSeparator, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """On a card the step's `accelerator_lock` keeps it off the device, as for every child separator."""
    monkeypatch.setenv("FAKE_ZOO", "slow")
    worker = threading.Thread(target=run, args=(zoo_sep, tmp_path), daemon=True)
    worker.start()
    time.sleep(0.7)
    free = ML_LOCK.acquire(timeout=0.3)
    if free:
        ML_LOCK.release()
    worker.join(10)
    assert free, "an alignment waited on a separation"


@pytest.mark.parametrize(("device", "seen"), [("cpu", ""), ("cuda", "unset")])
def test_a_box_set_to_cpu_hides_its_card_from_the_zoo_child(
    zoo_sep: audiosep.ZooSeparator, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, device: str, seen: str
) -> None:
    """The library picks a card by itself; on CPU no lock keeps it off one (#3990 review)."""
    monkeypatch.setenv("FAKE_ZOO", "ok")
    monkeypatch.delenv("CUDA_VISIBLE_DEVICES", raising=False)
    zoo_sep._device = device
    run(zoo_sep, tmp_path)
    assert (tmp_path / "out" / "cuda.txt").read_text() == seen


def test_a_kill_mid_download_leaves_no_checkpoint_the_next_run_would_load(
    zoo_sep: audiosep.ZooSeparator, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Downloaded to a side file and renamed whole, so a half file is never at the checkpoint's path."""
    checkpoint = tmp_path / "models" / "fake.ckpt"
    monkeypatch.setenv("FAKE_ZOO", "killed-mid-download")
    with pytest.raises(proc.OutOfMemory):  # a SIGKILL nobody here sent reads as the OOM killer (#3829)
        run(zoo_sep, tmp_path)
    assert not checkpoint.exists()
    monkeypatch.setenv("FAKE_ZOO", "ok")
    run(zoo_sep, tmp_path)
    assert checkpoint.read_bytes() == b"half a checkpoint and the rest"
