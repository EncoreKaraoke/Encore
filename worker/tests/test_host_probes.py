"""The host probes on unusual boxes: a named card that isn't card 0 (#4747), and child output that isn't UTF-8
or a setting in capitals (1706's nits 2 and 3 on the hardware lane)."""

from __future__ import annotations

import os
import stat
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from encore_worker.host import ffmpeg, hardware
from encore_worker.host.config import Config

#: Bytes no UTF-8 decoder takes: a cp1252 traceback or build string would carry such.
NOT_UTF8 = r"\377\376"


def _script(path: Path, body: str) -> str:
    path.write_text(f"#!/bin/sh\n{body}\n")
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return str(path)


class _Card:
    """One fake torch accelerator API with two cards: a 24 GiB card 0 and a 4 GiB card 1."""

    names = ("Big card", "Small card")
    memory = (24 * 2**30, 4 * 2**30)

    def get_device_name(self, index: int) -> str:
        return self.names[index]

    def get_device_properties(self, index: int) -> SimpleNamespace:
        return SimpleNamespace(total_memory=self.memory[index])


TWO_CARDS = hardware.Report(
    machine="x86_64",
    python="3.12",
    platform="Linux",
    accelerator="cuda",
    device_name="Big card",
    vram_bytes=24 * 2**30,
    device_count=2,
)


def test_a_named_card_reports_its_own_name_and_memory_and_sizes_the_batch() -> None:
    torch = SimpleNamespace(cuda=_Card())
    small = hardware.card_report("cuda:1", TWO_CARDS, torch=torch)
    assert (small.device_name, small.vram_bytes) == ("Small card", 4 * 2**30)
    batch = hardware.resolve_asr_batch(None, device="cuda:1", free_ram_gb=60.0, vram_bytes=small.vram_bytes)
    assert batch.count == hardware.ASR_BATCH, "the 4 GiB card's batch, not the 24 GiB card 0's"
    for unchanged in ("cuda", "cuda:0", "cpu", "xpu:1"):
        assert hardware.card_report(unchanged, TWO_CARDS, torch=torch) is TWO_CARDS


def test_a_driver_that_cannot_name_the_card_leaves_the_report_alone() -> None:
    assert hardware.card_report("cuda:1", TWO_CARDS, torch=SimpleNamespace(cuda=None)) is TWO_CARDS


def test_the_separator_backend_is_read_in_any_case() -> None:
    assert Config.from_env({"ENCORE_SEPARATOR_BACKEND": "MLX"}).backend == "mlx"
    assert Config.from_env({"ENCORE_SEPARATOR_BACKEND": " Torch "}).backend == "torch"


def test_an_import_probe_whose_child_writes_bytes_that_are_not_utf8_is_a_reason(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    child = _script(tmp_path / "python", f"printf '{NOT_UTF8} broken' >&2; exit 1")
    monkeypatch.setattr(sys, "executable", child)
    why = hardware.import_fails("mlx.core")
    assert why is not None and why.endswith("broken")


def test_an_ffmpeg_whose_version_line_is_not_utf8_still_names_itself(tmp_path: Path) -> None:
    binary = _script(tmp_path / "ffmpeg", f"printf 'ffmpeg version 7 {NOT_UTF8}\\n'")
    first = ffmpeg.probe_version(binary)
    assert first is not None and first.startswith("ffmpeg version 7")


def test_an_nvidia_smi_that_is_not_utf8_still_finds_the_gpu(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _script(tmp_path / "nvidia-smi", f"printf 'GPU 0: {NOT_UTF8}\\n'")
    monkeypatch.setenv("PATH", f"{tmp_path}{os.pathsep}{os.environ.get('PATH', '')}")
    assert hardware.nvidia_gpu_seen()
