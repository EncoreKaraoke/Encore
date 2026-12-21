"""The worker reports the profile it RESOLVED (device, backend, threads) in hello, so core can stamp it on
every attempt. Before, hello carried `ENCORE_DEVICE` (unset on an auto-detected box) and the completion
facts carried `ENCORE_SEPARATOR_BACKEND` (also usually unset), so `job_attempts.device` and `backend` were
empty on every row.
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any

import pytest

from encore_worker.host import hardware
from encore_worker.host.config import Config
from encore_worker.protocol import frames as f
from encore_worker.steps.records import AlignOutcome, JobRef, PublishedStems
from encore_worker.transport.client import Client
from encore_worker.workflows import durable
from encore_worker.workflows.stems import StemsOutcome

JOB = JobRef(job_id="j1", media_id="m1", media_dir="/media")


def test_hello_carries_the_resolved_device_and_threads_not_the_env_pin() -> None:
    async def never(a: f.Assign) -> f.Complete:
        raise AssertionError

    client = Client(
        config=Config(device=None),
        connect=None,  # type: ignore[arg-type]  # _hello never dials
        run_job=never,
        capabilities=frozenset({"stems"}),
        backend="torch",
        device="cuda",
        threads=12,
    )
    wire = client._hello().to_wire()
    assert (wire["backend"], wire["device"], wire["threads"]) == ("torch", "cuda", 12)


def _box(**kw: Any) -> hardware.Report:
    return hardware.Report(machine="x86_64", python="3.12", platform="Linux", **kw)


@pytest.mark.parametrize(
    ("device", "report", "hand_set", "label"),
    [
        ("cpu", _box(cpu_count=32), (), "cpu-32c"),
        ("cpu", _box(accelerator="cuda", device_name="RTX 3060", cpu_count=8), (), "cpu-8c"),
        ("cuda:1", _box(accelerator="cuda", device_name="NVIDIA GeForce RTX 3080"), (), "cuda-rtx3080"),
        ("xpu", _box(accelerator="xpu", device_name="Intel(R) Arc(TM) A770 Graphics"), (), "xpu-arca770"),
        ("mps", _box(accelerator="mps"), (), "mps"),
        ("mps", _box(accelerator="mps", device_name="Apple M2 GPU"), (), "mps-m2"),
        ("cuda", _box(device_name="NVIDIA GeForce RTX 4060 Laptop GPU"), (), "cuda-rtx4060"),
        ("cpu", _box(), ("threads",), "cpu+manual"),
        ("cuda", _box(device_name="RTX 4090"), ("device", "threads"), "cuda-rtx4090+manual"),
    ],
)
def test_the_profile_label_names_the_device_and_what_it_is(
    device: str, report: hardware.Report, hand_set: tuple[str, ...], label: str
) -> None:
    """#5999: one short name per setup, stamped on every attempt, so two boxes' rows can be told apart."""
    assert hardware.profile_label(report, device, hand_set) == label


def test_hello_carries_the_profile_label_and_omits_none() -> None:
    hello = f.Hello(worker_id="w", capabilities=(), concurrency=1, version="1", profile="cpu-32c")
    assert hello.to_wire()["profile"] == "cpu-32c"
    assert "profile" not in f.Hello(worker_id="w", capabilities=(), concurrency=1, version="1").to_wire()


def test_an_unknown_thread_count_is_omitted_not_sent_as_null() -> None:
    assert "threads" not in f.Hello(worker_id="w", capabilities=(), concurrency=1, version="1").to_wire()


def test_the_probe_reads_torchs_thread_count(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = ModuleType("torch")
    fake.__version__ = "2.8.0"  # type: ignore[attr-defined]
    fake.get_num_threads = lambda: 12  # type: ignore[attr-defined]
    fake.cuda = SimpleNamespace(is_available=lambda: False)  # type: ignore[attr-defined]
    fake.backends = SimpleNamespace(mps=None)  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "torch", fake)
    monkeypatch.setattr(hardware, "module_available", lambda name: name == "torch")
    assert hardware.probe().threads == 12


def _torch_with(monkeypatch: pytest.MonkeyPatch, *, cuda: bool, xpu: Any) -> None:
    """A stand-in torch: `xpu` is the `torch.xpu` module, or None for a build without one."""
    fake = ModuleType("torch")
    fake.get_num_threads = lambda: 4  # type: ignore[attr-defined]
    fake.cuda = SimpleNamespace(is_available=lambda: cuda, get_device_name=lambda i: "RTX")  # type: ignore[attr-defined]
    fake.backends = SimpleNamespace(mps=SimpleNamespace(is_available=lambda: True))  # type: ignore[attr-defined]
    if xpu is not None:
        fake.xpu = xpu  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "torch", fake)
    monkeypatch.setattr(hardware, "module_available", lambda name: name == "torch")


ARC = SimpleNamespace(is_available=lambda: True, get_device_name=lambda i: "Intel(R) Arc(TM) A770")


def test_an_intel_gpu_is_found_and_picked_with_no_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    """#3900: an xpu build of torch that sees an Intel GPU runs on it, ahead of mps and cpu."""
    _torch_with(monkeypatch, cuda=False, xpu=ARC)
    box = hardware.probe()
    assert (box.accelerator, box.device_name, box.cuda) == ("xpu", "Intel(R) Arc(TM) A770", False)
    assert hardware.device_for(None, box) == "xpu"
    assert hardware.has_device("xpu:0", box) and not hardware.has_device("cuda", box)
    assert box.to_wire()["accelerator"] == "xpu"


def test_apple_silicon_turns_on_the_mps_cpu_fallback_unless_set_by_hand() -> None:
    """An op mps lacks then runs on the CPU instead of failing the job (#4547)."""
    env: dict[str, str] = {}
    assert hardware.enable_mps_fallback(env, apple_silicon=True) and env == {
        "PYTORCH_ENABLE_MPS_FALLBACK": "1"
    }
    off = {"PYTORCH_ENABLE_MPS_FALLBACK": "0"}
    assert (
        not hardware.enable_mps_fallback(off, apple_silicon=True)
        and off["PYTORCH_ENABLE_MPS_FALLBACK"] == "0"
    )
    linux: dict[str, str] = {}
    assert not hardware.enable_mps_fallback(linux, apple_silicon=False) and linux == {}


def test_encore_device_still_wins_on_an_intel_gpu(monkeypatch: pytest.MonkeyPatch) -> None:
    _torch_with(monkeypatch, cuda=False, xpu=ARC)
    assert hardware.device_for("cpu", hardware.probe()) == "cpu"


def test_an_nvidia_gpu_beats_an_intel_one(monkeypatch: pytest.MonkeyPatch) -> None:
    _torch_with(monkeypatch, cuda=True, xpu=ARC)
    assert hardware.probe().accelerator == "cuda"


@pytest.mark.parametrize(
    "xpu",
    [
        None,  # a CPU or CUDA build of torch has no torch.xpu
        SimpleNamespace(is_available=lambda: False),  # an xpu build that sees no card
        SimpleNamespace(is_available=lambda: 1 / 0),  # a driver that fails the probe
    ],
)
def test_no_usable_intel_gpu_falls_through_to_mps(monkeypatch: pytest.MonkeyPatch, xpu: Any) -> None:
    """A torch with no xpu, an xpu build with no card, and a driver that raises all go on to Apple's check:
    the stand-in has mps, so the box is mps, never xpu and never cpu by mistake."""
    _torch_with(monkeypatch, cuda=False, xpu=xpu)
    box = hardware.probe()
    assert (box.accelerator, box.device_name) == ("mps", "Apple GPU")
    assert hardware.device_for(None, box) == "mps"


def test_a_failing_probe_with_nothing_after_it_is_cpu(monkeypatch: pytest.MonkeyPatch) -> None:
    _torch_with(monkeypatch, cuda=False, xpu=SimpleNamespace(is_available=lambda: 1 / 0))
    monkeypatch.setattr(sys.modules["torch"], "backends", SimpleNamespace(mps=None))
    box = hardware.probe()
    assert (box.accelerator, box.device_name) == ("cpu", None)


def _gpu(name: str, total: Any, count: Any) -> SimpleNamespace:
    """A `torch.cuda` / `torch.xpu` stand-in; a `total` or `count` that raises is a failing driver."""
    return SimpleNamespace(
        is_available=lambda: True,
        get_device_name=lambda i: name,
        get_device_properties=lambda i: SimpleNamespace(total_memory=total() if callable(total) else total),
        device_count=lambda: count() if callable(count) else count,
    )


def test_the_hello_carries_the_gpus_memory_and_count(monkeypatch: pytest.MonkeyPatch) -> None:
    """#4278: core's `vramBytes` (the admin view's GPU memory) and `deviceCount`, on NVIDIA and on Intel."""
    _torch_with(monkeypatch, cuda=False, xpu=_gpu("Intel(R) Arc(TM) A770", 16 * 1024**3, 1))
    wire = hardware.probe().to_wire()
    assert (wire["accelerator"], wire["vramBytes"], wire["deviceCount"]) == ("xpu", 16 * 1024**3, 1)
    sys.modules["torch"].cuda = _gpu("RTX 3060", 12 * 1024**3, 2)  # type: ignore[attr-defined]
    wire = hardware.probe().to_wire()
    assert (wire["accelerator"], wire["vramBytes"], wire["deviceCount"]) == ("cuda", 12 * 1024**3, 2)


def test_apple_mps_and_a_driver_that_will_not_say_send_no_gpu_memory(monkeypatch: pytest.MonkeyPatch) -> None:
    """MPS shares the system RAM; a build or driver without the calls leaves them out rather than failing."""
    _torch_with(monkeypatch, cuda=False, xpu=None)
    wire = hardware.probe().to_wire()
    assert wire["accelerator"] == "mps" and "vramBytes" not in wire and "deviceCount" not in wire
    _torch_with(monkeypatch, cuda=False, xpu=_gpu("Arc", lambda: 1 / 0, lambda: 1 / 0))
    wire = hardware.probe().to_wire()
    assert wire["accelerator"] == "xpu" and "vramBytes" not in wire and "deviceCount" not in wire


def _raises() -> bool:
    raise RuntimeError("driver")


@pytest.mark.parametrize("broken", ["cuda", "xpu"])
def test_gpu_of_skips_only_the_card_whose_driver_raises(broken: str) -> None:
    """Each card has its own try: a raising cuda or xpu probe still reaches the next card, here Apple's."""
    cards = {name: SimpleNamespace(is_available=lambda: False) for name in ("cuda", "xpu")}
    cards[broken] = SimpleNamespace(is_available=_raises)
    mps = SimpleNamespace(mps=SimpleNamespace(is_available=lambda: True))
    torch = SimpleNamespace(cuda=cards["cuda"], xpu=cards["xpu"], backends=mps)
    assert hardware.gpu_of(torch) == ("mps", "Apple GPU", None, None)


def test_gpu_of_keeps_the_intel_cards_memory_and_count_after_a_raising_cuda() -> None:
    torch = SimpleNamespace(
        cuda=SimpleNamespace(is_available=_raises),
        xpu=_gpu("Arc", 16 * 1024**3, 2),
        backends=SimpleNamespace(mps=None),
    )
    assert hardware.gpu_of(torch) == ("xpu", "Arc", 16 * 1024**3, 2)


def test_contained_means_a_cgroup_limit_is_in_force(tmp_path: Any) -> None:
    assert hardware.is_contained(root=str(tmp_path)) is False
    (tmp_path / "cpu.max").write_text("max 100000")
    assert hardware.is_contained(root=str(tmp_path)) is False, "`max` is no quota"
    (tmp_path / "memory.max").write_text(str(8 * 1024**3))
    assert hardware.is_contained(root=str(tmp_path)) is True
    (tmp_path / "memory.max").write_text("max")
    (tmp_path / "cpu.max").write_text("200000 100000")
    assert hardware.is_contained(root=str(tmp_path)) is True
    sliced = hardware.Report(machine="m", python="3", platform="p", contained=True)
    assert sliced.to_wire()["contained"] is True


def test_completion_facts_send_no_null_backend() -> None:
    """The backend is the process's and goes in hello; a `null` here used to overwrite what core recorded."""
    from encore_worker.adapters.separate import TorchDemucs
    from encore_worker.steps.completion import _align_facts, _stems_completion

    assert "backend" not in _align_facts(JOB, Config(), AlignOutcome(published=None, why=""))
    stems = StemsOutcome(published=PublishedStems(instrumental="derived/x.flac"), why="ok", profile={})
    frame = _stems_completion(JOB, Config(), stems, TorchDemucs())
    assert isinstance(frame, f.Complete) and frame.facts is not None
    assert "backend" not in frame.facts


@pytest.mark.parametrize(("torch_device", "ran_on"), [("mps", "cpu"), ("cuda", "cuda"), ("cpu", "cpu")])
def test_an_align_job_reports_the_device_its_transcriber_ran_on(torch_device: str, ran_on: str) -> None:
    """On a Mac the process is `mps` but whisperx runs on `cpu`; the align row must say `cpu`."""
    from encore_worker import __main__ as entry

    async def aligned(job: JobRef) -> AlignOutcome:
        return AlignOutcome(published=None, why="")

    async def dispatch() -> f.Complete | f.Failed:
        assign = SimpleNamespace(action="align")
        client = SimpleNamespace(device=torch_device)
        return await entry._dispatch(assign, JOB, Config(), None, None, client, None)  # type: ignore[arg-type]

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(durable, "align", aligned)
        frame = asyncio.run(dispatch())
    assert isinstance(frame, f.Complete) and frame.facts is not None
    assert frame.facts["device"] == ran_on


class _Client:
    wired: dict[str, Any] = {}

    def __init__(self, **wired: Any) -> None:
        _Client.wired = wired
        self.publish_stem_format = "flac"

    async def serve_forever(self) -> None:
        return None


def test_main_hands_the_client_its_resolved_device_and_threads(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from encore_worker import __main__ as entry

    report = hardware.Report(machine="m", python="3", platform="p", accelerator="mps", threads=10)
    # No warm-up: it would load real models (test_autoconfig covers it). An accelerator pins no threads.
    cfg = Config(media_dir=str(tmp_path), warmup=False)
    monkeypatch.setattr(Config, "from_env", staticmethod(lambda: cfg))
    monkeypatch.setattr(hardware, "probe", lambda: report)
    monkeypatch.setattr(hardware, "module_available", lambda name: False)
    monkeypatch.setattr(entry, "_launch_dbos", lambda cfg: None)
    monkeypatch.setattr(entry, "build_adapters", lambda cfg, *, device: SimpleNamespace(probe=None))
    monkeypatch.setattr(entry, "Client", _Client)
    monkeypatch.setattr(durable, "register", lambda dbos, **providers: None)
    asyncio.run(entry.main())
    assert (_Client.wired["device"], _Client.wired["threads"]) == ("mps", 10)
