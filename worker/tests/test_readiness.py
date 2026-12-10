"""Proposal 39: what this box knows is broken reaches core, and the lyrics check names how it failed.

Hermetic: the providers are stand-ins that raise what the real ones raise (`ProviderUnreachable` from the
transport error, as `lrcmux._fetch` does), so no test dials out.
"""

from __future__ import annotations

import socket
import ssl
import subprocess
import sys
import urllib.error
from collections.abc import Sequence
from dataclasses import replace
from pathlib import Path
from types import ModuleType, SimpleNamespace

import pytest

from encore_worker.adapters import lrcmux
from encore_worker.adapters.ports import Segment
from encore_worker.host import hardware
from encore_worker.protocol import frames as f
from encore_worker.steps import readiness


class _Provider:
    def __init__(self, name: str, error: BaseException | None = None) -> None:
        self.name = name
        self._error = error
        self.asked: list[tuple[str, str]] = []

    def fetch(self, *, artist: str, track: str, duration_sec: float | None) -> Sequence[Segment]:
        self.asked.append((artist, track))
        if self._error is not None:
            raise self._error
        return ()  # a miss: the service answered, which is all the check claims


def _unreachable(cause: BaseException) -> lrcmux.ProviderUnreachable:
    """What `lrcmux._fetch` raises: the transport error, wrapped, with the cause kept."""
    try:
        raise lrcmux.ProviderUnreachable(f"lrcmux unreachable: {cause}") from cause
    except lrcmux.ProviderUnreachable as wrapped:
        return wrapped


def test_a_tls_failure_is_lyrics_unreachable_with_its_class() -> None:
    """The goal-2 run's failure: a certificate error, which today only falls back to ASR in silence."""
    tls = urllib.error.URLError(ssl.SSLCertVerificationError("certificate verify failed"))
    note = readiness.lyrics_check([_Provider("lrcmux", _unreachable(tls))])
    assert note == f.Note("lyrics-unreachable", readiness.LYRICS_UNREACHABLE, "lrcmux: TLS")


def test_dns_timeout_and_http_status_are_told_apart() -> None:
    cases = {
        "DNS": _unreachable(urllib.error.URLError(socket.gaierror(-2, "Name or service not known"))),
        "timeout": _unreachable(TimeoutError("timed out")),
        "HTTP 503": lrcmux.ProviderUnreachable("lrcmux answered 503: down for maintenance"),
    }
    for expected, error in cases.items():
        note = readiness.lyrics_check([_Provider("lrcmux", error)])
        assert note is not None and note.detail == f"lrcmux: {expected}", expected


def test_any_provider_answering_is_green_because_songs_fall_back_the_same_way() -> None:
    first = _Provider("lrcmux", _unreachable(TimeoutError("timed out")))
    second = _Provider("lrclib")
    assert readiness.lyrics_check([first, second]) is None
    assert second.asked == [(readiness.PROBE_ARTIST, readiness.PROBE_TRACK)]


def test_every_provider_failing_names_each() -> None:
    note = readiness.lyrics_check(
        [_Provider("lrcmux", _unreachable(TimeoutError("t"))), _Provider("lrclib", RuntimeError("boom"))]
    )
    assert note is not None and note.detail == "lrcmux: timeout; lrclib: RuntimeError"


def test_offline_is_red_too_and_says_why() -> None:
    note = readiness.lyrics_check([])
    assert note is not None and note.code == "lyrics-unreachable" and "ENCORE_OFFLINE" in (note.detail or "")


def test_the_boot_notes_are_the_lines_main_prints() -> None:
    notes = readiness.boot_notes(
        capabilities=frozenset(),
        diarize_off="no pyannote token",
        lyrics_off="no whisper",
        youtube_gap="deno on PATH",
    )
    assert [(n.code, n.text) for n in notes] == [
        ("diarize-off", "diarize off: no pyannote token"),
        ("auto-lyrics-off", "auto lyrics off: no whisper; a pasted sheet still aligns"),
        ("youtube-gap", "YouTube downloads will fail without deno on PATH"),
        ("no-capabilities", "no capabilities proven, so the core will route nothing here"),
    ]
    assert (
        readiness.boot_notes(
            capabilities=frozenset({"stems"}), diarize_off=None, lyrics_off=None, youtube_gap=None
        )
        == ()
    )


MAC = hardware.Report(
    machine="arm64", python="3", platform="macOS-15-arm64", accelerator="mps", apple_silicon=True
)
MAC_FIX = "Apple Silicon without demucs-mlx. Fix: bash dev.sh"
CUDA_FIX = "an NVIDIA GPU, but torch is CPU-only. Fix: ENCORE_TORCH_EXTRA=cu128 bash dev.sh"
LINUX = hardware.Report(machine="x86_64", python="3", platform="Linux-6.8-x86_64", torch_cuda=False)
TORCH = hardware.Backend("torch", "auto-selected torch")


def faster(
    report: hardware.Report,
    backend: hardware.Backend = TORCH,
    *,
    gpu: bool = False,
    arc: bool = False,
    set_device: bool = False,
    set_backend: bool = False,
    env: dict[str, str] | None = None,
) -> str | None:
    return hardware.faster_setup(
        report,
        backend,
        device_set=set_device,
        backend_set=set_backend,
        nvidia_seen=lambda: gpu,
        arc_seen=lambda: arc,
        env={} if env is None else env,
    )


ARC_NOTE = "an Intel Arc GPU, but torch has no xpu support. Fix: ENCORE_TORCH_EXTRA=xpu bash dev.sh"


def test_an_intel_arc_card_beside_stock_torch_says_why_it_runs_on_cpu() -> None:
    assert faster(LINUX, arc=True) == ARC_NOTE
    # In a container the wheels are the image's: the Intel override builds the xpu extra (#3900).
    boxed = faster(replace(LINUX, container_engine="docker"), arc=True)
    assert boxed is not None and "compose.intel.yaml" in boxed and "dev.sh" not in boxed
    assert faster(LINUX, gpu=True, arc=True) == CUDA_FIX  # the NVIDIA card has a fix; name that one
    assert faster(LINUX, arc=True, set_device=True) is None  # ENCORE_DEVICE=cpu on purpose
    assert faster(replace(LINUX, torch_cuda=None), arc=True) is None  # no torch at all


def _card(drm: Path, name: str, vendor: str, device: str) -> None:
    (drm / name / "device").mkdir(parents=True)
    (drm / name / "device" / "vendor").write_text(vendor + "\n")
    (drm / name / "device" / "device").write_text(device + "\n")


def test_intel_arc_seen_reads_the_drm_cards(tmp_path: Path) -> None:
    assert hardware.intel_arc_seen(str(tmp_path / "missing")) is False
    _card(tmp_path, "card0", "0x8086", "0x46a6")  # a laptop's built-in Intel GPU: no hint
    _card(tmp_path, "card1", "0x10de", "0x5690")  # not Intel, whatever its id
    (tmp_path / "card0-DP-1").mkdir()  # a connector, not a card
    assert hardware.intel_arc_seen(str(tmp_path)) is False
    _card(tmp_path, "card2", "0x8086", "0x56A0")  # Arc A770
    assert hardware.intel_arc_seen(str(tmp_path)) is True


def test_a_box_slower_than_its_hardware_names_the_fix() -> None:
    assert faster(MAC) == MAC_FIX
    assert faster(LINUX, gpu=True) == CUDA_FIX
    (note,) = readiness.boot_notes(
        capabilities=frozenset({"stems"}),
        diarize_off=None,
        lyrics_off=None,
        youtube_gap=None,
        faster_setup=faster(MAC),
    )
    assert (note.code, note.text) == ("faster-setup", f"This box could be faster: {MAC_FIX}")


def test_a_cpu_image_on_an_nvidia_box_names_the_rebuild_not_dev_sh() -> None:
    """#4551: in a container the wheels are the image's, so `bash dev.sh` would change nothing."""
    for engine in ("docker", "podman"):
        assert faster(replace(LINUX, container_engine=engine), gpu=True) == (
            "an NVIDIA GPU, but this image's torch is CPU-only. "
            "Fix: ENCORE_TORCH_EXTRA=cu128 ./dev.sh compose --cuda --stems up -d --build worker"
        )


def test_no_faster_setup_note_where_the_box_already_runs_its_best_or_was_set_by_hand() -> None:
    assert faster(MAC, hardware.Backend("mlx", "auto-selected mlx")) is None
    assert faster(MAC, set_backend=True) is None  # ENCORE_SEPARATOR_BACKEND=torch is the operator's call
    assert faster(LINUX) is None  # no GPU to waste
    assert faster(LINUX, gpu=True, set_device=True) is None  # ENCORE_DEVICE=cpu on purpose
    assert faster(replace(LINUX, accelerator="cuda", torch_cuda=True), gpu=True) is None
    # No torch at all, so nothing to say what its wheels are.
    assert faster(replace(LINUX, torch_cuda=None), gpu=True) is None
    # A GPU hidden on purpose is a hand setting, like ENCORE_DEVICE.
    for hidden in ("", "-1"):
        assert faster(LINUX, gpu=True, env={"CUDA_VISIBLE_DEVICES": hidden}) is None
    assert faster(LINUX, gpu=True, env={"CUDA_VISIBLE_DEVICES": "0"}) == CUDA_FIX
    # Linux aarch64 has no CUDA wheels in the lock, so dev.sh has no fix to name.
    assert faster(replace(LINUX, machine="aarch64", platform="Linux-6.8-aarch64"), gpu=True) is None


NO_GPU = (
    "torch is a CUDA build but finds no GPU, so this box runs on CPU. Check the NVIDIA driver, "
    "nvidia-container-toolkit and the compose GPU reservation (docs/deploy/README.md)"
)


def _cuda_torch_without_a_gpu(monkeypatch: pytest.MonkeyPatch) -> None:
    """A stand-in for a cu128 torch in a container the GPU never reached: built for CUDA, sees no device."""
    fake = ModuleType("torch")
    fake.__version__ = "2.8.0+cu128"  # type: ignore[attr-defined]
    fake.get_num_threads = lambda: 4  # type: ignore[attr-defined]
    fake.version = SimpleNamespace(cuda="12.8")  # type: ignore[attr-defined]
    fake.cuda = SimpleNamespace(is_available=lambda: False)  # type: ignore[attr-defined]
    fake.backends = SimpleNamespace(mps=None)  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "torch", fake)
    monkeypatch.setattr(hardware, "module_available", lambda name: name == "torch")


def test_a_cuda_build_that_finds_no_gpu_warns_instead_of_running_on_cpu_quietly(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """#4292: so no NVIDIA deployer has to set ENCORE_DEVICE=cuda by hand to hear about a missing GPU."""
    _cuda_torch_without_a_gpu(monkeypatch)
    box = hardware.probe()
    assert (box.accelerator, box.torch_cuda) == ("cpu", True)
    # No nvidia-smi gate: a container without the toolkit has none either. The image's default wheels are
    # cpu, so this build only exists where a GPU was meant to be.
    assert faster(box) == NO_GPU
    assert faster(box, gpu=True) == NO_GPU
    (note,) = readiness.boot_notes(
        capabilities=frozenset({"stems"}),
        diarize_off=None,
        lyrics_off=None,
        youtube_gap=None,
        faster_setup=faster(box),
    )
    assert (note.code, note.text) == ("faster-setup", f"This box could be faster: {NO_GPU}")


def test_a_cpu_run_chosen_by_hand_on_a_cuda_build_says_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    _cuda_torch_without_a_gpu(monkeypatch)
    box = hardware.probe()
    assert faster(box, set_device=True) is None  # ENCORE_DEVICE=cpu
    for hidden in ("", "-1"):
        assert faster(box, env={"CUDA_VISIBLE_DEVICES": hidden}) is None
    assert faster(box, env={"CUDA_VISIBLE_DEVICES": "0"}) == NO_GPU


def test_the_gpu_probe_reads_nvidia_smi_and_never_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(hardware, "binary_available", lambda name: True)
    ran = SimpleNamespace(returncode=0, stdout="GPU 0: NVIDIA GeForce RTX 3080 (UUID: GPU-x)\n")
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: ran)
    assert hardware.nvidia_gpu_seen() is True
    ran.returncode, ran.stdout = 9, "NVIDIA-SMI has failed"
    assert hardware.nvidia_gpu_seen() is False

    def hangs(*_a: object, **_k: object) -> object:
        raise subprocess.TimeoutExpired("nvidia-smi", 10)

    monkeypatch.setattr(subprocess, "run", hangs)
    assert hardware.nvidia_gpu_seen() is False
    monkeypatch.setattr(hardware, "binary_available", lambda name: False)
    assert hardware.nvidia_gpu_seen() is False


def test_notes_and_the_new_frames_on_the_wire() -> None:
    note = f.Note("youtube-gap", "YouTube downloads will fail without deno on PATH")
    hello = f.Hello(worker_id="w1", capabilities=("stems",), concurrency=1, version="1", warnings=(note,))
    assert hello.to_wire()["warnings"] == [{"code": "youtube-gap", "text": note.text}]
    assert f.Warnings(worker_id="w1", warnings=()).to_wire() == {
        "type": "worker:warnings",
        "workerId": "w1",
        "warnings": [],
    }
    assert f.parse({"type": "worker:recheck"}) == f.Recheck()
