"""What THIS box can do, probed rather than assumed.

`probe()` describes the machine for the dashboard and is best-effort; `resolve_backend()` and
`capabilities()` are load-bearing, since a box that advertises work it cannot finish accepts it and then
fails it. Import-free where possible, and what each capability gate proves: XW-14, docs/arch/05-worker.md §9
and §9.1.
"""

from __future__ import annotations

import importlib.util
import os
import platform
import re
import shutil
import subprocess
import sys
from collections.abc import Callable, Mapping, MutableMapping
from dataclasses import dataclass, replace
from typing import Any, Literal, get_args


@dataclass(frozen=True, slots=True)
class Report:
    """A description of this machine; every field past `platform` is optional."""

    machine: str
    python: str
    platform: str
    #: "cuda" / "xpu" / "mps" / "cpu", from what is importable AND usable, never from the OS alone.
    accelerator: str = "cpu"
    apple_silicon: bool = False
    torch_version: str | None = None
    device_name: str | None = None
    #: torch's intra-op thread count in this process (`torch.get_num_threads`); None without torch.
    threads: int | None = None
    #: Whether this torch is a CUDA build (`torch.version.cuda`), usable or not; None without torch. Off the
    #: wire: it only tells "CPU-only wheels" apart from "a CUDA build that cannot reach the GPU".
    torch_cuda: bool | None = None
    #: The container engine it runs in, "docker" or "podman" (A-08's "Runs in"); None when it runs directly.
    container_engine: str | None = None
    #: Cores and RAM this process may use, a cgroup limit counting (`cpu_count`, `memory_gb`): core's
    #: `cpuCount` and `memoryBytes`, which the admin worker view shows (#4256). None where the OS won't say.
    cpu_count: int | None = None
    memory_bytes: int | None = None
    #: The used GPU's own memory (card 0, or the `cuda:N` card: `card_report`) and how many GPUs torch sees
    #: (`gpu_of`): core's `vramBytes` (the admin
    #: view's GPU memory) and `deviceCount` (#4278). None on CPU and on Apple's MPS, which shares system RAM.
    vram_bytes: int | None = None
    device_count: int | None = None
    #: A cgroup CPU quota or memory limit is in force: core's `contained`, "a sliced box, not a small one".
    contained: bool | None = None

    @property
    def cuda(self) -> bool:
        """Derived so it cannot disagree with `accelerator`. True for ROCm too: torch reports it as cuda."""
        return self.accelerator == "cuda"

    def to_wire(self) -> dict[str, object]:
        """`Hello.host`, in core's `WorkerHost` shape. Unknown fields are omitted, never guessed."""
        fields: dict[str, object | None] = {
            "platform": self.platform,
            "machine": self.machine,
            "python": self.python,
            "cpuCount": self.cpu_count,
            "memoryBytes": self.memory_bytes,
            "torch": self.torch_version,
            "cuda": self.cuda,
            "accelerator": self.accelerator,
            "deviceName": self.device_name,
            "vramBytes": self.vram_bytes,
            "deviceCount": self.device_count,
            "contained": self.contained,
            "container": self.container_engine is not None,
            "containerEngine": self.container_engine,
        }
        return {k: v for k, v in fields.items() if v is not None}


def module_available(name: str) -> bool:
    """Is this importable, without importing it? A missing PARENT package is a miss, not an error."""
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


def binary_available(name: str) -> bool:
    return shutil.which(name) is not None


def _ffmpeg_shifts(ffmpeg: str) -> bool:
    """Whether this ffmpeg has the rubberband filter `shift` jobs need (#4514); False if it can't be asked."""
    try:
        argv = [ffmpeg, "-hide_banner", "-filters"]
        listed = subprocess.run(argv, capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return False
    return any(line.split()[1:2] == ["rubberband"] for line in listed.stdout.splitlines())


def import_fails(*modules: str, then: str = "", timeout: float = 60.0) -> str | None:
    """Why `modules` won't import, or `then` won't run after them, in a fresh copy of this interpreter.

    In a CHILD, because a native module built for another runtime can abort the process that loads it, and
    `module_available` only finds the files (#3581). A probe that only TIMES OUT says nothing about the
    install (a cold disk, a loaded box), so it keeps the capability and warns.
    """
    try:
        done = subprocess.run(
            [sys.executable, "-c", f"import {', '.join(modules)}\n{then}"],
            capture_output=True,
            text=True,
            # A traceback in another locale's bytes is still a reason, not a crash of the boot.
            errors="replace",
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired:
        names = ", ".join(modules)
        print(f"[worker] WARNING: importing {names} took over {timeout:g}s; offered anyway", flush=True)
        return None
    except OSError as exc:
        return str(exc)
    if done.returncode == 0:
        return None
    return (done.stderr or done.stdout).strip()[-400:] or f"exited {done.returncode}"


#: What each mlx capability must import to run: demucs-mlx reads and writes audio through mlx_audio_io; the
#: in-process Mel-Band separator (`adapters/melband.py`) needs mlx and the model module it loads, whose
#: package imports the rest of mlx-audio's speech stack with it.
MLX_IMPORTS: dict[str, tuple[str, ...]] = {
    "stems": ("mlx.core", "mlx_audio_io"),
    "stems:melband-mlx": ("mlx.core", "mlx_audio.sts.models.mel_roformer"),
}

#: What runs after those imports. An mlx-audio-io built with another nanobind than mlx imports fine and fails
#: only when an array crosses the boundary (#5482), so `stems` reads a short silent WAV back.
MLX_SMOKE: dict[str, str] = {
    "stems": (
        "import tempfile, wave\n"
        "with tempfile.TemporaryDirectory() as d:\n"
        "    with wave.open(d + '/probe.wav', 'wb') as w:\n"
        "        w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(bytes(160))\n"
        "    mlx_audio_io.load(d + '/probe.wav')\n"
    ),
}


def mlx_blocked(caps: frozenset[str], *, backend: str) -> dict[str, str]:
    """The mlx capabilities in `caps` whose engine won't start here, each with the reason (#3581).

    `capabilities` proves the binary and module are INSTALLED; an mlx-audio-io built for another mlx is both,
    and exits 1 on every job. Tried once at boot, so the box stops offering it instead of failing each song.
    `stems` is probed only when demucs-mlx is installed in THIS environment: an ENCORE_MLX_BIN or PATH
    demucs-mlx runs its own Python, which this interpreter's imports say nothing about.
    """
    off: dict[str, str] = {}
    for cap, modules in MLX_IMPORTS.items():
        if cap not in caps:
            continue
        if cap == "stems" and (backend != "mlx" or not module_available("demucs_mlx")):
            continue
        why = import_fails(*modules, then=MLX_SMOKE.get(cap, ""))
        if why:
            off[cap] = why
    return off


def offered(caps: frozenset[str], blocked: dict[str, str]) -> frozenset[str]:
    """`caps` less what `mlx_blocked` found won't start. Mel-Band whose MLX runtime is blocked is still
    offered when the zoo is here to run it on torch (#6015), and dropped with it when not."""
    out = caps - set(blocked)
    if "stems:melband-mlx" in blocked and "stems:audiosep" not in out:
        out = out - {"stems:melband"}
    return out


def beside_python(name: str) -> str:
    """`name` from this interpreter's own `bin/` when it is installed there, else the bare name for PATH.

    A worker started as `.venv/bin/python -m encore_worker` (systemd, launchd) has no venv on PATH, so the
    bare name would miss the console script the same install put next to the interpreter.
    """
    beside = os.path.join(os.path.dirname(sys.executable), name)
    return beside if os.access(beside, os.X_OK) else name


def is_apple_silicon() -> bool:
    return platform.system() == "Darwin" and platform.machine() in ("arm64", "aarch64")


def container_engine(root: str = "/") -> str | None:
    """Docker writes /.dockerenv and Podman /run/.containerenv, as core's own check reads. Kubernetes and LXC
    are not detected."""
    if os.path.exists(os.path.join(root, ".dockerenv")):
        return "docker"
    if os.path.exists(os.path.join(root, "run/.containerenv")):
        return "podman"
    return None


def probe() -> Report:
    """Describe this box. Never raises — a diagnostic that fails a handshake is worse than a vague one."""
    try:
        cores: int | None = cpu_count()
        ram_gb = memory_gb()[0]
        contained: bool | None = is_contained()
    except Exception:  # noqa: BLE001 - a diagnostic, never a reason to fail the probe
        cores, ram_gb, contained = None, None, None
    base = Report(
        machine=platform.machine(),
        python=platform.python_version(),
        platform=platform.platform(),
        apple_silicon=is_apple_silicon(),
        container_engine=container_engine(),
        cpu_count=cores,
        memory_bytes=round(ram_gb * 1024**3) if ram_gb else None,
        contained=contained,
    )
    if not module_available("torch"):
        return base
    try:
        import torch  # noqa: PLC0415 - deliberately lazy; see the module docstring
    except Exception:  # noqa: BLE001 - a broken install must degrade to the base report
        return base

    accelerator, device_name, vram_bytes, device_count = gpu_of(torch)
    threads: int | None
    try:
        threads = int(torch.get_num_threads())
    except Exception:  # noqa: BLE001 - a diagnostic, never a reason to fail the probe
        threads = None

    return replace(
        base,
        accelerator=accelerator,
        torch_version=str(getattr(torch, "__version__", "")) or None,
        device_name=device_name,
        vram_bytes=vram_bytes,
        device_count=device_count,
        threads=threads,
        torch_cuda=getattr(getattr(torch, "version", None), "cuda", None) is not None,
    )


def gpu_of(torch: Any) -> tuple[str, str | None, int | None, int | None]:
    """(accelerator, device name, the first device's memory in bytes, device count) as `torch` sees them.

    An NVIDIA card first, then an Intel one (`torch.xpu`, only in an xpu build of torch), then Apple's, whose
    MPS shares the system RAM, so it reports no memory or count of its own (#4278). Each card has its own
    `try`, so a driver that raises skips that card alone and the next one is still checked.
    """
    for name, api in (("cuda", torch.cuda), ("xpu", getattr(torch, "xpu", None))):
        try:
            if api is not None and api.is_available():
                return name, api.get_device_name(0), _gpu_memory(api), _gpu_count(api)
        except Exception:  # noqa: BLE001 - probing a driver can fail on a misconfigured box
            continue
    try:
        if getattr(torch.backends, "mps", None) is not None and torch.backends.mps.is_available():
            return "mps", "Apple GPU", None, None
    except Exception:  # noqa: BLE001 - as above
        pass
    return "cpu", None, None, None


def card_report(device: str, report: Report, torch: Any = None) -> Report:
    """`report` with the name and memory of the card `device` names (`cuda:1`) instead of card 0's, so the
    ASR batch and core's record describe the card the models run on (#4747). Unchanged for card 0, for
    another kind than the probe found, or where the driver won't say."""
    kind, _, index = device.partition(":")
    if kind not in ("cuda", "xpu") or kind != report.accelerator or not index.isdigit() or int(index) == 0:
        return report
    try:
        # Already imported by the probe that found the card; a test passes its own.
        api = getattr(torch if torch is not None else importlib.import_module("torch"), kind)
        name = str(api.get_device_name(int(index)))
    except Exception:  # noqa: BLE001 - a diagnostic, as in `gpu_of`
        return report
    return replace(report, device_name=name, vram_bytes=_gpu_memory(api, int(index)))


def _gpu_memory(api: Any, index: int = 0) -> int | None:
    try:
        total = int(api.get_device_properties(index).total_memory)
    except Exception:  # noqa: BLE001 - a diagnostic: an older build without the call just leaves it out
        return None
    return total if total > 0 else None


def _gpu_count(api: Any) -> int | None:
    try:
        count = int(api.device_count())
    except Exception:  # noqa: BLE001 - as above
        return None
    return count if count > 0 else None


@dataclass(frozen=True, slots=True)
class Backend:
    """The resolved separator backend, and `why` — which is not decoration (docs/arch/05-worker.md §9.1)."""

    name: str
    why: str


def resolve_backend(
    configured: str | None, *, report: Report | None = None, mlx_bin: str = "demucs-mlx"
) -> Backend:
    """Which separator implementation will run. An EXPLICIT setting always wins, even where the box cannot
    honour it (docs/arch/05-worker.md §9.1). Auto only picks mlx when the CLI it runs is there, so a missing
    one falls back to torch rather than to no stems at all."""
    if configured:
        return Backend(configured, f"explicitly configured {configured}")
    box = report if report is not None else probe()
    if box.apple_silicon and module_available("demucs_mlx"):
        if binary_available(mlx_bin):
            return Backend("mlx", "auto-selected mlx (Apple Silicon, demucs_mlx present)")
        return Backend("torch", f"auto-selected torch (demucs-mlx not found: {mlx_bin})")
    return Backend("torch", "auto-selected torch")


def device_for(configured: str | None, report: Report) -> str:
    """The torch device string. Explicit config wins, else what the box actually has.

    Resolved ONCE at boot and threaded everywhere, so separation, alignment and diarization cannot end up on
    different devices, and `Hello.device` reports what the models were really built with.
    """
    if configured:
        return configured
    return {"cuda": "cuda", "xpu": "xpu", "mps": "mps"}.get(report.accelerator, "cpu")


def device_kind(device: str) -> str:
    """The device without its index: `cuda:1` is `cuda`."""
    return device.strip().split(":", 1)[0]


#: Words in a GPU's name that say nothing about which card it is ("NVIDIA GeForce RTX 3080" is `rtx3080`).
_NAME_NOISE = re.compile(r"\(r\)|\(tm\)|\b(nvidia|geforce|amd|intel|apple|graphics|gpu|laptop)\b")


def profile_label(report: Report, device: str, hand_set: tuple[str, ...]) -> str:
    """One short name for the setup this worker picked (#5999), stamped on every attempt: the device kind and
    what it is (`cpu-32c`, `cuda-rtx3080`, `mps`), plus `+manual` when any setting was set by hand."""
    kind = re.sub(r"[^a-z0-9]", "", device_kind(device).lower())[:8] or "cpu"
    if kind == "cpu":
        what = f"{report.cpu_count}c" if report.cpu_count else ""
    else:
        what = re.sub(r"[^a-z0-9]", "", _NAME_NOISE.sub("", (report.device_name or "").lower()))[:24]
    label = f"{kind}-{what}" if what else kind
    return label + ("+manual" if hand_set else "")


def has_device(device: str, report: Report) -> bool:
    """Whether this box can run on the torch device `device`: the CPU always, else only the accelerator the
    probe found, and an index (`cuda:1`) only below the device count when the probe knows it (#4547). torch
    has one CPU, so `cpu:7` is refused: saved from core, it would fail every boot after it."""
    kind, _, index = device.strip().partition(":")
    if kind == "cpu":
        return index in ("", "0")
    if kind != report.accelerator:
        return False
    if not index:
        return True
    if not index.isdigit():
        return False
    return report.device_count is None or int(index) < report.device_count


def auto_asr_compute(device: str) -> str:
    """The transcriber's compute type when none is set. float16 is an optimisation on CUDA alone, any index
    of it; elsewhere it reads as a bad transcription, not a dtype error. int8 is never picked: on CPU it
    dropped words and its slower alignment ate whisper's gain (#5625)."""
    return "float16" if device_kind(device) == "cuda" else "float32"


def enable_mps_fallback(env: MutableMapping[str, str], *, apple_silicon: bool) -> bool:
    """Let an op MPS lacks run on the CPU instead of failing the job: `PYTORCH_ENABLE_MPS_FALLBACK=1` on
    Apple Silicon, unless set by hand. Called before anything imports torch, which reads it then, and
    inherited by the separator children. @returns whether it set it."""
    if not apple_silicon or "PYTORCH_ENABLE_MPS_FALLBACK" in env:
        return False
    env["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"
    return True


def nvidia_gpu_seen() -> bool:
    """True when `nvidia-smi -L` lists a GPU. Bounded, as dev.sh's probe is: a wedged driver can hang it."""
    if not binary_available("nvidia-smi"):
        return False
    try:
        out = subprocess.run(
            ["nvidia-smi", "-L"], capture_output=True, text=True, errors="replace", timeout=10, check=False
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return out.returncode == 0 and "GPU" in out.stdout


#: PCI device ids of Intel's discrete Arc cards: Alchemist 0x56xx, Battlemage 0xe2xx. The built-in GPU every
#: Intel laptop has is left out, so the hint is not on every one. shortcut: two families; add the next one
#: when it ships.
_INTEL_ARC_PREFIXES = ("0x56", "0xe2")


def intel_arc_seen(drm: str = "/sys/class/drm") -> bool:
    """True when Linux lists an Intel Arc card (`vendor` 0x8086 and an Arc `device` id). False off Linux."""
    try:
        cards = [c for c in os.listdir(drm) if c.startswith("card") and "-" not in c]
    except OSError:
        return False
    for card in cards:
        vendor = _read(os.path.join(drm, card, "device", "vendor"))
        device = (_read(os.path.join(drm, card, "device", "device")) or "").lower()
        if vendor == "0x8086" and device.startswith(_INTEL_ARC_PREFIXES):
            return True
    return False


def faster_setup(
    report: Report,
    backend: Backend,
    *,
    device_set: bool,
    backend_set: bool,
    nvidia_seen: Callable[[], bool] = nvidia_gpu_seen,
    arc_seen: Callable[[], bool] = intel_arc_seen,
    env: Mapping[str, str] | None = None,
) -> str | None:
    """Why this box runs slower than its hardware allows, with the command that fixes it, or None. Only
    where `dev.sh` has the fix (no CUDA wheels for Linux aarch64), where torch was built for a GPU it cannot
    reach, or where an Intel Arc card sits beside a torch with no xpu support. A hand-set backend silences
    the Mac note; a hand-set device, or a GPU hidden with `CUDA_VISIBLE_DEVICES` "" or -1, silences the GPU
    ones."""
    if report.apple_silicon and backend.name == "torch" and not backend_set:
        return "Apple Silicon without demucs-mlx. Fix: bash dev.sh"
    if device_set or (os.environ if env is None else env).get("CUDA_VISIBLE_DEVICES") in ("", "-1"):
        return None
    if report.accelerator == "cpu" and report.torch_cuda is True:
        # Only a CUDA deploy builds these wheels (the image default is cpu), so a GPU was meant to be here.
        # No nvidia-smi gate: without the container toolkit it is missing too. Not a dev.sh fix: new wheels
        # would not help.
        return (
            "torch is a CUDA build but finds no GPU, so this box runs on CPU. Check the NVIDIA driver, "
            "nvidia-container-toolkit and the compose GPU reservation (docs/deploy/README.md)"
        )
    linux_x86 = report.platform.startswith("Linux") and report.machine == "x86_64"
    cpu_wheels = report.accelerator == "cpu" and report.torch_cuda is False
    if linux_x86 and cpu_wheels and nvidia_seen():
        # In a container the wheels are the image's, so the fix is a CUDA image, not dev.sh (#4551).
        if report.container_engine:
            return (
                "an NVIDIA GPU, but this image's torch is CPU-only. "
                "Fix: ENCORE_TORCH_EXTRA=cu128 ./dev.sh compose --cuda --stems up -d --build worker"
            )
        return "an NVIDIA GPU, but torch is CPU-only. Fix: ENCORE_TORCH_EXTRA=cu128 bash dev.sh"
    if linux_x86 and cpu_wheels and arc_seen():
        # The xpu extra (#3900). In a container the fix is the Intel override, which pins it (#4551).
        if report.container_engine:
            return (
                "an Intel Arc GPU, but this image's torch has no xpu support. "
                "Fix: docker compose -f docker/compose.yaml -f docker/compose.intel.yaml "
                "--profile stems up -d --build worker"
            )
        return "an Intel Arc GPU, but torch has no xpu support. Fix: ENCORE_TORCH_EXTRA=xpu bash dev.sh"
    return None


@dataclass(frozen=True, slots=True)
class Jobs:
    """torch demucs `-j`, and `why`, for the startup line like `Backend`."""

    count: int
    why: str


#: `-j` above 1 on CPU runs chunks in processes, each with its own model (`adapters.demucs_pool`, #1130):
#: demucs's own threads over one model returned NaN chunks, saved as silence (#1125).
DEMUCS_POOL = "chunks in worker processes, a model each"

#: Separator cores per `-j` worker: 8 cores get 2, 16 get 4. Per 4, not 8: songs alone 3-8% sooner on 8
#: cores, 3 queued 5-7% sooner on 8-32, stems within one 16-bit step (docs/arch/05-worker.md §2.6, #4679).
_CORES_PER_DEMUCS_JOB = 4
_MAX_DEMUCS_JOBS = 4
#: From this many cores, a song alone separates on half of them, at the `-j` the full count picks: on 32 cores
#: `-j 4` at 16 threads beat 32 in 7 of 7 interleaved rounds, median 12% (#1745). At 24 half was as fast, at
#: 16 every core separated 2-5% sooner in 2 of 2 pairs (docs/arch/05-worker.md §9.2, #4679).
_HALF_SEPARATOR_MIN_CORES = 24
#: Each pool worker adds about 1 GB while a song separates, on top of about 4 GB for the worker and its
#: models (#1284: 7.6 GB at `-j 4` against 4.0 GB at `-j 1`), so RAM caps the auto pick too.
_DEMUCS_WORKER_GB = 1.0
_WORKER_BASE_GB = 4.0


def _demucs_ram_cap(ram_gb: float | None, jobs_at_once: int) -> int | None:
    """The most pool workers each job's separator may start in RAM, or None when the OS would not say."""
    if ram_gb is None:
        return None
    return max(1, int((ram_gb - _WORKER_BASE_GB) / (_DEMUCS_WORKER_GB * max(1, jobs_at_once))))


CGROUP_ROOT = "/sys/fs/cgroup"


def _read(path: str) -> str | None:
    try:
        with open(path, encoding="ascii") as f:
            return f.read().strip()
    except (OSError, ValueError):
        return None


def _cgroup_cpus(root: str) -> int | None:
    """The CPU quota as whole cores (cgroup v2 `cpu.max`, then v1 cfs), or None when there is none."""
    quota: str | None = None
    period: str | None = None
    v2 = _read(f"{root}/cpu.max")
    if v2:
        quota, _, period = v2.partition(" ")
    else:
        quota, period = _read(f"{root}/cpu/cpu.cfs_quota_us"), _read(f"{root}/cpu/cpu.cfs_period_us")
    try:
        q, p = int(quota or ""), int(period or "")
    except ValueError:  # "max", missing, or junk: no quota
        return None
    return max(1, q // p) if q > 0 and p > 0 else None


def _cgroup_dirs(root: str) -> list[str]:
    """This process's own cgroup v2 directory and each parent up to `root`, own first (#4615).

    A systemd unit's `CPUQuota=`/`MemoryMax=`, or docker with `--cgroupns=host`, sets the limit on the
    process's own cgroup, not the mount root. Docker's private namespace reads `0::/`, which is just `root`.
    shortcut: v1 nests per controller (`N:cpu,cpuacct:/path`) and is read at the root only; v1 hosts are rare.
    """
    own = ""
    for line in (_read("/proc/self/cgroup") or "").splitlines():
        if line.startswith("0::"):
            own = line[3:].strip("/")
    dirs = [root]
    for part in own.split("/") if own else []:
        dirs.append(f"{dirs[-1]}/{part}")
    return [d for d in reversed(dirs) if d == root or os.path.isdir(d)]


def cpu_count(*, root: str | None = None) -> int:
    """Cores this process may run on: the affinity mask where the OS has one, so a cpuset counts, and no more
    than the tightest cgroup CPU quota (`docker --cpus`, a unit's `CPUQuota=`) allows."""
    try:
        n = len(os.sched_getaffinity(0))
    except AttributeError:  # macOS and Windows have no affinity call
        n = os.cpu_count() or 1
    quotas = [q for d in _cgroup_dirs(root or CGROUP_ROOT) if (q := _cgroup_cpus(d)) is not None]
    return min([n, *quotas])


CPU_SYSFS = "/sys/devices/system/cpu"


def physical_cores(logical: int, *, sysfs: str | None = None) -> int | None:
    """Physical cores among the CPUs this process may run on, SMT siblings counted once, and no more than
    `logical` (`cpu_count`, a quota counting). None where Linux sysfs topology can't be read (#5598)."""
    try:
        cpus = os.sched_getaffinity(0)
    except AttributeError:  # macOS and Windows: no affinity, no sysfs
        return None
    root = sysfs or CPU_SYSFS
    cores: set[str] = set()
    for cpu in cpus:
        topology = f"{root}/cpu{cpu}/topology"
        # `core_cpus_list` since Linux 5.3, `thread_siblings_list` before it: the CPUs sharing this core.
        siblings = _read(f"{topology}/core_cpus_list") or _read(f"{topology}/thread_siblings_list")
        if not siblings:
            return None
        cores.add(siblings)
    return min(len(cores), logical) if cores else None


def is_contained(*, root: str | None = None) -> bool:
    """Whether a cgroup CPU quota or memory limit is in force (`docker --cpus` / `--memory`)."""
    dirs = _cgroup_dirs(root or CGROUP_ROOT)
    return any(_cgroup_cpus(d) is not None or _cgroup_memory(d)[0] is not None for d in dirs)


def resolve_demucs_jobs(
    configured: int | None,
    *,
    device: str,
    cores: int = 1,
    ram_gb: float | None = None,
    jobs_at_once: int = 1,
) -> Jobs:
    """How many chunks torch demucs separates at once. `cores` is the separator's share of the box.

    demucs pools `-j` on CPU alone, so auto is 1 elsewhere; on CPU it is one worker per 4 cores, up to 4, and
    no more than the RAM holds at about 1 GB a worker (`_demucs_ram_cap`).
    """
    if configured:
        how = f": {DEMUCS_POOL}" if configured > 1 and device == "cpu" else ""
        return Jobs(configured, f"explicitly configured {configured} (ENCORE_DEMUCS_JOBS){how}")
    if device != "cpu":
        return Jobs(1, f"auto 1 ({device}: demucs runs -j on CPU only)")
    by_cores = max(1, min(_MAX_DEMUCS_JOBS, cores // _CORES_PER_DEMUCS_JOB))
    cap = _demucs_ram_cap(ram_gb, jobs_at_once)
    if cap is not None and cap < by_cores:
        held = f"{cores} separator cores but {ram_gb:.0f} GiB RAM"
        return Jobs(cap, f"auto {cap} (cpu, {held}; about 1 GiB a worker)")
    if by_cores == 1:
        return Jobs(1, f"auto 1 (cpu, {cores} separator cores; one worker per {_CORES_PER_DEMUCS_JOB})")
    return Jobs(by_cores, f"auto {by_cores} (cpu, {cores} separator cores: {DEMUCS_POOL})")


def _meminfo_gb(key: str) -> float | None:
    """One `/proc/meminfo` line in GB, or None off Linux."""
    for line in (_read("/proc/meminfo") or "").splitlines():
        name, _, rest = line.partition(":")
        if name == key and rest.split():
            return int(rest.split()[0]) / 1024**2
    return None


def _cgroup_memory(root: str) -> tuple[float | None, float | None]:
    """The cgroup's memory limit and use in GB (v2, then v1), each None where there is none.

    Use leaves out the inactive page cache (`inactive_file`), as docker and the kubelet do: the cgroup's
    `current` counts every checkpoint and stem the worker read, which the kernel drops under pressure (#4612).
    """
    limit = _read(f"{root}/memory.max") or _read(f"{root}/memory/memory.limit_in_bytes")
    used = _read(f"{root}/memory.current") or _read(f"{root}/memory/memory.usage_in_bytes")
    stat = _read(f"{root}/memory.stat") or _read(f"{root}/memory/memory.stat") or ""
    cache = 0
    for line in stat.splitlines():
        key, _, value = line.partition(" ")
        if key in ("inactive_file", "total_inactive_file") and value.isdigit():
            cache = int(value)

    def gb(raw: str | None) -> float | None:
        # v1 reports "no limit" as a huge number, so anything past 1 PB is no limit either.
        return int(raw) / 1024**3 if raw and raw.isdigit() and int(raw) < 2**50 else None

    in_use = gb(used)
    return gb(limit), None if in_use is None else max(0.0, in_use - cache / 1024**3)


def memory_gb(*, root: str | None = None) -> tuple[float | None, float | None]:
    """(total, available) RAM this process may use in GB, a cgroup limit (`docker --memory`) counting; either
    is None where the OS will not say, which every caller reads as "do not pick on it"."""
    try:
        total: float | None = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 1024**3
    except (AttributeError, ValueError, OSError):  # Windows has no sysconf
        total = None
    available = _meminfo_gb("MemAvailable")
    for cgroup in _cgroup_dirs(root or CGROUP_ROOT):  # own first; each parent's limit bounds it too (#4615)
        limit, used = _cgroup_memory(cgroup)
        if limit is None:
            continue
        total = min(total, limit) if total is not None else limit
        if used is not None:
            headroom = max(0.0, limit - used)
            available = min(available, headroom) if available is not None else headroom
    return total, available


def free_disk_gb(path: str) -> float | None:
    """Free space where `path` (or its nearest existing parent) lives, or None when it cannot be read."""
    while path and not os.path.exists(path):
        path = os.path.dirname(path)
    try:
        return shutil.disk_usage(path or ".").free / 1024**3
    except OSError:
        return None


#: Two jobs at once on CPU: one separates while another aligns; each separator takes `cores ÷ jobs running`.
#: From 8 cores: 3 queued songs 17-22% sooner at 8-12 cores (docs/arch/05-worker.md §9.2, #4679).
#: Physical cores where they can be read, so a 4-core 8-thread box keeps 1 (#5598).
TWO_JOBS_MIN_CORES = 8
#: 15, not 16: Linux reports a 16 GB box as about 15.5 GiB once the kernel's reserve is out (#4614). At 8
#: cores and 16 GB, 2 jobs finished 3 queued songs in 387 s against 476 s, peaking at 7.0 GiB RSS (#4679).
TWO_JOBS_MIN_RAM_GB = 15.0


def resolve_concurrency(
    configured: int | None,
    *,
    device: str = "cpu",
    cores: int = 1,
    ram_gb: float | None = None,
    physical: int | None = None,
) -> Jobs:
    """How many jobs this box runs at once. `ENCORE_WORKER_CONCURRENCY` wins; auto is 2 on a CPU box with the
    cores and RAM for two (`TWO_JOBS_MIN_*`), else 1. `physical` (`physical_cores`) is what the core count
    is read as when known; None counts the logical `cores`."""
    if configured:
        return Jobs(configured, f"explicitly configured {configured} (ENCORE_WORKER_CONCURRENCY)")
    if device != "cpu":
        return Jobs(1, f"auto 1 ({device}: the separators take turns on the card)")
    # GiB (1024³), as `memory_gb` measures and the admin worker view shows (#4278).
    ram = "unknown RAM" if ram_gb is None else f"{ram_gb:.0f} GiB RAM"
    counted = physical if physical is not None else cores
    box = f"{counted} cores" if counted == cores else f"{counted} cores, {cores} threads"
    if counted >= TWO_JOBS_MIN_CORES and ram_gb is not None and ram_gb >= TWO_JOBS_MIN_RAM_GB:
        return Jobs(2, f"auto 2 (cpu, {box}, {ram}: one song separates while another aligns)")
    need = f"2 needs {TWO_JOBS_MIN_CORES} cores and {TWO_JOBS_MIN_RAM_GB:.0f} GiB"
    return Jobs(1, f"auto 1 (cpu, {box}, {ram}; {need})")


#: Below either, the boot warm-up would crowd the first song or fill the disk with checkpoints, so auto skips
#: it and each job loads what it needs, as before the warm-up existed. About 1.5 GB of checkpoints, and the
#: loaded models take about 3 GB.
WARMUP_MIN_FREE_RAM_GB = 4.0
WARMUP_MIN_FREE_DISK_GB = 5.0


def resolve_warmup(configured: bool | None, *, free_ram_gb: float | None, disk_gb: float | None) -> Jobs:
    """Whether the boot warm-up runs (`count` 1 or 0). `ENCORE_WARMUP` wins; auto is on unless RAM or the
    model cache's disk is tight. A figure the OS would not give counts as not tight, as the warm-up was on."""
    if configured is not None:
        state = "on" if configured else "off"
        return Jobs(int(configured), f"explicitly {state} (ENCORE_WARMUP)")
    force = "ENCORE_WARMUP=1 runs it anyway"
    if free_ram_gb is not None and free_ram_gb < WARMUP_MIN_FREE_RAM_GB:
        tight = f"{free_ram_gb:.1f} GiB RAM free, under {WARMUP_MIN_FREE_RAM_GB:.0f}"
        return Jobs(0, f"auto off ({tight}; {force})")
    if disk_gb is not None and disk_gb < WARMUP_MIN_FREE_DISK_GB:
        tight = f"{disk_gb:.1f} GiB free for models, under {WARMUP_MIN_FREE_DISK_GB:.0f}"
        return Jobs(0, f"auto off ({tight}; {force})")
    return Jobs(1, "auto on (ENCORE_WARMUP=0 turns it off)")


#: RAM per alignment bundle kept loaded, and the most kept; a large bundle is ~1.2-1.8 GB
#: (docs/arch/05-worker.md §9.4).
ALIGN_MODEL_RAM_GB = 8.0
ALIGN_MODELS_MAX = 4


def resolve_align_models(configured: int | None, *, ram_gb: float | None) -> Jobs:
    """How many alignment bundles stay loaded at once, the least recently used freed first.
    `ENCORE_ALIGN_MODELS` wins; auto keeps one per `ALIGN_MODEL_RAM_GB` of RAM, 1 to `ALIGN_MODELS_MAX`, and 2
    when RAM is unknown."""
    if configured is not None:
        return Jobs(configured, "explicitly set (ENCORE_ALIGN_MODELS)")
    if ram_gb is None:
        return Jobs(2, "auto (RAM unknown)")
    # +1: a 16 GB box reports ~15.5 GiB, and a 24 GB one ~23.4 (#4614).
    keep = max(1, min(ALIGN_MODELS_MAX, int((ram_gb + 1) // ALIGN_MODEL_RAM_GB)))
    return Jobs(keep, f"auto ({ram_gb:.0f} GiB RAM)")


def resolve_warm_separator(
    configured: bool | None, *, device: str, free_ram_gb: float | None, workers: int, backend: str = "torch"
) -> Jobs:
    """Whether torch demucs stays loaded between songs (`count` 1 or 0; `adapters/demucs_warm`, #1357).
    `ENCORE_WARM_SEPARATOR` wins where it can be kept: only CPU torch keeps a separator (`TorchDemucs`), and
    one gives its RAM back under the warm-up's floor (`demucs_warm._tight`), so `1` reads off there (#4746).
    Auto is on for a CPU box with room for that floor plus the kept separator's `workers` pool workers, about
    1 GB each. Off on an accelerator, where it is unmeasured."""
    if configured is False:
        return Jobs(0, "explicitly off (ENCORE_WARM_SEPARATOR)")
    cpu = device_kind(device) == "cpu"  # `cpu:0` is the CPU too
    if configured:
        if not cpu or backend != "torch":
            where = device if not cpu else backend
            return Jobs(0, f"explicitly on, but {where}: only CPU torch keeps a separator loaded")
        if free_ram_gb is not None and free_ram_gb < WARMUP_MIN_FREE_RAM_GB:
            tight = f"{free_ram_gb:.1f} GiB RAM free, under {WARMUP_MIN_FREE_RAM_GB:.0f}"
            return Jobs(0, f"explicitly on, but {tight}: it gives its RAM back there")
        floor = f"{WARMUP_MIN_FREE_RAM_GB:.0f}"
        return Jobs(1, f"explicitly on (ENCORE_WARM_SEPARATOR; let go while under {floor} GiB RAM free)")
    if not cpu:
        return Jobs(0, f"auto off ({device}: measured on CPU only)")
    need = WARMUP_MIN_FREE_RAM_GB + max(1, workers) * _DEMUCS_WORKER_GB
    if free_ram_gb is not None and free_ram_gb < need:
        tight = f"{free_ram_gb:.1f} GiB RAM free, under {need:.0f}"
        return Jobs(0, f"auto off ({tight}; ENCORE_WARM_SEPARATOR=1 keeps it anyway)")
    return Jobs(1, "auto on (ENCORE_WARM_SEPARATOR=0 turns it off)")


#: CTranslate2's whisper threads ceiling: 4 measured fastest on a 32-core box, 16 no faster (#3899).
ASR_THREADS_CAP = 4

#: whisperx's own CLI default: 10-15% faster than unbatched on CPU with the same words (#3899).
ASR_BATCH = 8

#: Cohere's 30 s windows decoded by one `generate`: the same text per window as one at a time (#4679).
COHERE_BATCH = 8
#: shortcut: one window at a time on a CUDA card until the card bench measures 1, 2 and 4 (#4679;
#: docs/benchmarks/asr-cuda/README.md). Its GO line names the batch to set here.
COHERE_CUDA_BATCH = 1


def resolve_cohere_batch(cohere_batch: int | None, *, device: str = "cpu") -> Jobs:
    """Cohere windows per `generate`: `ENCORE_COHERE_BATCH`, else `COHERE_CUDA_BATCH` on a CUDA card and
    `COHERE_BATCH` elsewhere, where Cohere decodes on the CPU."""
    if cohere_batch:
        return Jobs(cohere_batch, f"explicitly configured {cohere_batch} (ENCORE_COHERE_BATCH)")
    if device_kind(device) == "cuda":
        return Jobs(COHERE_CUDA_BATCH, f"auto {COHERE_CUDA_BATCH} (cuda)")
    return Jobs(COHERE_BATCH, f"auto {COHERE_BATCH}")


def resolve_asr_threads(asr_threads: int | None, *, cores: int) -> Jobs:
    """CTranslate2's threads for whisper: `ENCORE_ASR_THREADS`, else the cores up to `ASR_THREADS_CAP`."""
    if asr_threads:
        return Jobs(asr_threads, f"explicitly configured {asr_threads} (ENCORE_ASR_THREADS)")
    picked = max(1, min(ASR_THREADS_CAP, cores))
    return Jobs(picked, f"auto {picked} ({cores} cores, at most {ASR_THREADS_CAP})")


#: Below this much free RAM a CPU box batches 4: about 0.5 GB less at the same words, about 18% slower on the
#: three KR songs (#4406). The warm-up's threshold, so a box that skips the warm-up also batches small.
ASR_BATCH_MIN_FREE_RAM_GB = WARMUP_MIN_FREE_RAM_GB
ASR_BATCH_SMALL = 4
#: shortcut: unmeasured here. whisperx's documented GPU batch, 16, from an 8 GB card; 8 from a 4 GB card, 4
#: below. Torch reports such cards as about 7.8 and 3.8 GiB, hence 7.5 and 3.5. Measure on a CUDA box.
ASR_BATCH_GPU = 16
ASR_BATCH_GPU_MIN_VRAM_GB = 7.5
ASR_BATCH_GPU_SMALL_VRAM_GB = 3.5


def resolve_asr_batch(
    asr_batch: int | None, *, device: str, free_ram_gb: float | None, vram_bytes: int | None
) -> Jobs:
    """VAD segments whisper decodes at once: `ENCORE_ASR_BATCH`, else a pick for the device's memory.

    Off CUDA whisper runs on the CPU (`ml.transcriber_device`), so mps batches as a CPU does. A song of four
    minutes or so is 8 chunks, so 8 decodes it in one pass and more buys nothing there.
    """
    if asr_batch:
        return Jobs(asr_batch, f"explicitly configured {asr_batch} (ENCORE_ASR_BATCH)")
    if device_kind(device) == "cuda":
        if vram_bytes is None:
            return Jobs(ASR_BATCH, f"auto {ASR_BATCH} (cuda, VRAM unknown)")
        vram = vram_bytes / 2**30
        if vram >= ASR_BATCH_GPU_MIN_VRAM_GB:
            picked = ASR_BATCH_GPU
        elif vram >= ASR_BATCH_GPU_SMALL_VRAM_GB:
            picked = ASR_BATCH
        else:
            picked = ASR_BATCH_SMALL
        return Jobs(picked, f"auto {picked} (cuda, {vram:.1f} GiB VRAM)")
    if free_ram_gb is not None and free_ram_gb < ASR_BATCH_MIN_FREE_RAM_GB:
        tight = f"{free_ram_gb:.1f} GiB RAM free, under {ASR_BATCH_MIN_FREE_RAM_GB:.0f}"
        return Jobs(ASR_BATCH_SMALL, f"auto {ASR_BATCH_SMALL} ({tight})")
    return Jobs(ASR_BATCH, f"auto {ASR_BATCH} ({device})")


#: What Cohere Transcribe 2.0 adds while loaded: 15.5 GiB peak on a whole song, 12.8 GiB on its 30 s windows
#: (#5700), 14.8 GiB on `COHERE_BATCH` at once (#4679), 15.5 beside the emission pass (#5972), rounded up.
#: It stays loaded, as whisper does.
COHERE_RAM_GB = 16.0
#: The RAM each job is counted at before Cohere: half the 23 GiB two jobs were first given. A number of its
#: own, not `TWO_JOBS_MIN_RAM_GB` halved, so a new concurrency bar cannot move Cohere's: at two jobs whisper's
#: worker peaked at 11.6 GiB and Cohere's at 19.8 (docs/arch/05-worker.md §9.5).
ONE_JOB_RAM_GB = 11.5
#: The transformers module Cohere's model lives in; 5.27 is the first to ship it.
COHERE_MODULE = "transformers.models.cohere_asr_v2"
#: The card VRAM (GiB, as torch reports it) auto needs to pick Cohere in float16 on CUDA. None until the card
#: bench's GO line gives it (docs/benchmarks/asr-cuda/README.md), so auto keeps whisper on CUDA (#4679).
COHERE_CUDA_VRAM_GB: float | None = None

#: The ASR engines `ENCORE_ASR_ENGINE` may name (#5700): `whisper` runs `asr_model`'s checkpoint, `cohere`
#: runs Cohere Transcribe 2.0 in its place (`ml.CohereTranscriber`). Unset, `resolve_asr_engine` picks.
#: `protocol.vocabulary` keeps the same names for hello, held to these by `test_wire_contract`.
AsrEngineName = Literal["whisper", "cohere"]
ASR_ENGINES: tuple[AsrEngineName, ...] = get_args(AsrEngineName)


def asr_engine(value: str) -> AsrEngineName | None:
    """`value` as an engine name, or None when it names none."""
    return next((name for name in ASR_ENGINES if name == value), None)


@dataclass(frozen=True, slots=True)
class AsrEngine:
    """The engine behind the default ASR (`ASR_ENGINES`), and `why`, for the startup line."""

    name: AsrEngineName
    why: str


def resolve_asr_engine(
    configured: AsrEngineName | None,
    *,
    checkpoint: str,
    checkpoint_by_hand: bool = False,
    device: str,
    ram_gb: float | None,
    jobs: int,
    available: bool,
    cached: bool = True,
    offline: bool = False,
    vram_gb: float | None = None,
    cuda_gate_gb: float | None = COHERE_CUDA_VRAM_GB,
) -> AsrEngine:
    """Which engine transcribes: `ENCORE_ASR_ENGINE` wins; auto is Cohere on a CPU box whose RAM holds the
    `jobs` it runs (`ONE_JOB_RAM_GB` each) plus `COHERE_RAM_GB`, else whisper: Cohere is the better text
    by far (#5700). Auto keeps whisper for a checkpoint other than base or one set by hand
    (`checkpoint_by_hand`, base included), on CUDA while `cuda_gate_gb` is None (until the RTX 3080 bench
    sets it, #4679) or the card's VRAM is unknown or under it, on other accelerators,
    with no Cohere in transformers, and offline without the weights (docs/benchmarks/asr-cuda/README.md)."""
    if configured == "cohere" and not available:
        # Set by hand, but every job would fail to load it: whisper transcribes instead.
        return AsrEngine("whisper", "ENCORE_ASR_ENGINE=cohere, but this transformers has no Cohere")
    if configured is not None:
        return AsrEngine(configured, "explicitly configured (ENCORE_ASR_ENGINE)")
    keep = "ENCORE_ASR_ENGINE=cohere runs it anyway"
    if checkpoint != "base" or checkpoint_by_hand:
        return AsrEngine("whisper", f"auto (ENCORE_ASR_MODEL={checkpoint}; {keep})")
    kind = device_kind(device)
    if kind == "cuda":
        if cuda_gate_gb is None:
            return AsrEngine(
                "whisper", f"auto ({device}: Cohere waits for the card bench's VRAM gate; {keep})"
            )
        if vram_gb is None or vram_gb < cuda_gate_gb:
            vram = "VRAM unknown" if vram_gb is None else f"{vram_gb:.1f} GiB VRAM"
            return AsrEngine("whisper", f"auto ({device}, {vram}; Cohere needs {cuda_gate_gb:.1f}; {keep})")
    elif kind != "cpu":
        return AsrEngine("whisper", f"auto ({device}: Cohere is measured on CPU only; {keep})")
    if not available:
        return AsrEngine("whisper", "auto (this transformers has no Cohere Transcribe; 5.27 is the first)")
    if offline and not cached:
        return AsrEngine("whisper", "auto (offline, and Cohere's weights are not cached)")
    if kind == "cuda":
        assert vram_gb is not None and cuda_gate_gb is not None  # the gate above returned otherwise
        return AsrEngine("cohere", f"auto ({device}, {vram_gb:.1f} GiB VRAM, {cuda_gate_gb:.1f} for Cohere)")
    need = cohere_ram_need(jobs)
    if ram_gb is None or ram_gb < need:
        ram = "RAM unknown" if ram_gb is None else f"{ram_gb:.0f} GiB RAM"
        return AsrEngine("whisper", f"auto ({ram}; Cohere at {jobs} at once needs {need:.1f}; {keep})")
    return AsrEngine("cohere", f"auto ({ram_gb:.0f} GiB RAM, {need:.1f} for Cohere at {jobs} at once)")


def cohere_ram_need(jobs: int) -> float:
    """GiB of RAM Cohere needs beside `jobs` jobs at once."""
    return jobs * ONE_JOB_RAM_GB + COHERE_RAM_GB


def cohere_jobs_refusal(jobs: int, ram_gb: float | None) -> str | None:
    """Why an auto-picked Cohere box may not take `jobs` jobs at once (a later `worker:config`), or None: the
    boot's RAM bar, checked again for the new count."""
    need = cohere_ram_need(jobs)
    if ram_gb is None or ram_gb >= need:
        return None
    return f"Cohere at {jobs} jobs at once needs {need:.1f} GiB RAM and this box has {ram_gb:.0f}"


@dataclass(frozen=True, slots=True)
class Profile:
    """Every performance setting this box boots with, each with the `why` the startup lines print."""

    concurrency: Jobs
    #: torch intra-op threads; `count` 0 means "torch's own default", which is what an accelerator keeps.
    threads: Jobs
    demucs_jobs: Jobs
    asr_compute: str
    asr_compute_why: str
    #: `count` 1 when the boot warm-up runs.
    warmup: Jobs
    #: OMP/MKL threads each separator child gets; 0 means it inherits this process's.
    separator_threads: Jobs = Jobs(0, "inherited")
    #: Cores the separators split between the jobs running when each starts (`separator_share`); 0 keeps
    #: `separator_threads` fixed, as an explicit ENCORE_THREADS or an accelerator does.
    split_cores: int = 0
    #: The most demucs pool workers RAM allows each job (`_demucs_ram_cap`), when `-j` is picked per job from
    #: its core share; 0 keeps `demucs_jobs` fixed, as ENCORE_DEMUCS_JOBS or an accelerator does.
    demucs_cap: int = 0
    #: `count` 1 when torch demucs stays loaded between songs (`resolve_warm_separator`).
    warm_separator: Jobs = Jobs(0, "off")
    #: torch threads for the pyannote models (whisperx's VAD, the diarizer) under `mlrt.threads_for`; 0 runs
    #: them at `threads` (`resolve_vad_threads`).
    vad_threads: Jobs = Jobs(0, "the process value")
    #: torch threads for every emission pass, prefetched or not (`resolve_emission_threads`); 0 runs it at
    #: the process value.
    emission_threads: Jobs = Jobs(0, "the process value")
    #: True when the warm-up times the VAD at `vad_thread_candidates` and replaces `vad_threads`' fallback
    #: pick with the fastest (proposal 40): auto on CPU, warm-up on, and neither thread count set by hand.
    measure_vad: bool = False
    #: The cores every pick here was sized for (`cpu_count`, read once); the VAD measurement's candidates
    #: come from them too.
    cores: int = 1
    #: CTranslate2's threads for whisper (`resolve_asr_threads`).
    asr_threads: Jobs = Jobs(ASR_THREADS_CAP, "default")
    #: VAD segments whisper decodes at once (`resolve_asr_batch`).
    asr_batch: Jobs = Jobs(ASR_BATCH, "default")
    #: The engine behind the default ASR (`resolve_asr_engine`).
    asr_engine: AsrEngine = AsrEngine("whisper", "default")
    #: Cohere windows per `generate` (`resolve_cohere_batch`).
    cohere_batch: Jobs = Jobs(COHERE_BATCH, "default")

    def separator_share(self, running: int) -> int:
        """A separator's OMP threads, given how many jobs are running as it starts (itself included). Two at
        once take half the cores each; a song alone takes them all, or half on a box of 24 or more."""
        if not self.split_cores:
            return self.separator_threads.count
        if running <= 1 and self.split_cores >= _HALF_SEPARATOR_MIN_CORES:
            return self.split_cores // 2
        return max(1, self.split_cores // max(1, running))

    def demucs_share(self, running: int) -> int:
        """demucs `-j` for a separator starting with `running` jobs: one worker per 4 of the cores that job's
        share of the box holds, capped. From the core share, not `separator_share`: halving a lone song's
        threads keeps its `-j` (#1177 lost time at `-j 2`)."""
        if not self.demucs_cap:
            return self.demucs_jobs.count
        cores = max(1, self.split_cores // max(1, running))
        return max(1, min(self.demucs_cap, cores // _CORES_PER_DEMUCS_JOB))

    def lines(self) -> tuple[str, ...]:
        """One line per setting, for the startup log."""
        threads = str(self.threads.count) if self.threads.count else "torch default"
        child = self.separator_threads
        shared = child.count and child.count != self.threads.count
        children = f"; separators {child.count} ({child.why})" if shared else ""
        demucs = self.demucs_jobs
        alone = self.demucs_share(1)
        solo = f"; {alone} for a song alone" if alone != demucs.count else ""
        warm = self.warmup
        jobs = f"demucs -j {demucs.count} ({demucs.why}{solo})"
        vad = self.vad_threads
        voice = f"; voice detection {vad.count} ({vad.why})" if vad.count else ""
        emit = self.emission_threads
        voice += f"; emission pass {emit.count} ({emit.why})" if emit.count else ""
        return (
            f"concurrency {self.concurrency.count} ({self.concurrency.why})",
            f"threads {threads} ({self.threads.why}){voice}{children}; {jobs}",
            f"asr compute {self.asr_compute} ({self.asr_compute_why}); threads {self.asr_threads.count} "
            f"({self.asr_threads.why}); batch {self.asr_batch.count} ({self.asr_batch.why})",
            f"asr engine {self.asr_engine.name} ({self.asr_engine.why}); "
            f"cohere batch {self.cohere_batch.count} ({self.cohere_batch.why})",
            f"warm-up {'on' if warm.count else 'off'} ({warm.why})",
            f"warm separator {'on' if self.warm_separator.count else 'off'} ({self.warm_separator.why})",
        )


#: The fallback pick's ceiling for the pyannote models' threads (`resolve_vad_threads`).
VAD_THREADS_CAP = 16


def vad_on_cpu(device: str) -> bool:
    """Whether whisperx's VAD runs on the CPU: everywhere but CUDA, as `ml.transcriber_device` loads whisper
    on the CPU for mps and xpu (#4661)."""
    return device_kind(device) != "cuda"


def resolve_vad_threads(vad_threads: int | None, *, threads: int | None, device: str, cores: int) -> Jobs:
    """torch threads for the pyannote models. On CPU their VAD pass is 5-12x slower at all 32 cores than at
    16, while alignment is fastest at all of them, so they get their own count (docs/arch/05-worker.md
    §9.2). `ENCORE_VAD_THREADS` wins, then `ENCORE_THREADS`, which sets every model."""
    if vad_threads:
        return Jobs(vad_threads, f"explicitly configured {vad_threads} (ENCORE_VAD_THREADS)")
    if threads:
        return Jobs(threads, f"explicitly configured {threads} (ENCORE_THREADS)")
    if not vad_on_cpu(device):
        return Jobs(0, f"auto ({device}: the work is on the accelerator)")
    # The fallback when the warm-up is off; with it on, `measured_vad_threads` replaces this at boot.
    picked = max(1, min(VAD_THREADS_CAP, cores // 2))
    return Jobs(picked, f"auto {picked} (half the {cores} cores, at most {VAD_THREADS_CAP})")


def resolve_emission_threads(
    emission_threads: int | None, *, threads: int | None, device: str, cores: int
) -> Jobs:
    """torch threads for the alignment model's emission pass, the same for a pass prefetched beside whisper
    and one run under the lock, so the matrix, and every word score, is one per box (#5526).
    `ENCORE_EMISSION_THREADS` wins, then `ENCORE_THREADS`. Off CPU the pass is on the accelerator. On CPU
    all the cores: the fastest of 8, 16 and 32 end to end, and the count torch already runs at, so a pass
    never resizes its thread pools (docs/arch/05-worker.md §9.2)."""
    if emission_threads:
        return Jobs(emission_threads, f"explicitly configured {emission_threads} (ENCORE_EMISSION_THREADS)")
    if threads:
        return Jobs(threads, f"explicitly configured {threads} (ENCORE_THREADS)")
    if device != "cpu":
        return Jobs(0, f"auto ({device}: the pass is on the accelerator)")
    return Jobs(cores, f"auto {cores} (all the {cores} cores)")


#: Median timings within 10 % or `VAD_TIE_SECONDS` of the fastest are a tie, going to fewer threads: a lighter
#: VAD leaves cores to a separator child. docs/arch/05-worker.md §9.2 has why (#5507).
VAD_TIE = 0.10
#: The tie's floor in seconds, for a fast box where both counts take ~0.2 s (#5507).
VAD_TIE_SECONDS = 0.05


def _vad_tied(took: float, best: float) -> bool:
    return took <= best + max(best * VAD_TIE, VAD_TIE_SECONDS)


def vad_thread_candidates(cores: int) -> tuple[int, ...]:
    """The thread counts the boot measurement times the VAD at: a quarter, half and all of the cores, each at
    most `VAD_THREADS_CAP`. Above it the VAD only got slower (32: 3.0-11.9 s against 0.2 s at 8 and 16 on the
    32-core box), so timing it costs the boot seconds and risks a noisy pass picking it."""
    return tuple(sorted({max(1, min(VAD_THREADS_CAP, part)) for part in (cores // 4, cores // 2, cores)}))


def vad_timing_turned(timings: Mapping[int, float]) -> bool:
    """True once the count just timed (counts go up) is slower than the best so far by more than a tie: past
    the knee the VAD only gets slower, and on a busy box the all-cores pass is the one that costs ~30 s."""
    *_, last = timings.values()
    return not _vad_tied(last, min(timings.values()))


def measured_vad_threads(timings: Mapping[int, float]) -> Jobs:
    """The fastest of the timed counts (each a median, `WhisperTranscriber.time_vad`), a tie going to fewer
    threads, with every timing in the `why`."""
    best = min(timings.values())
    picked = min(count for count, took in timings.items() if _vad_tied(took, best))
    said = ", ".join(f"{count}: {took:.2f} s" for count, took in sorted(timings.items()))
    return Jobs(picked, f"measured at boot ({said})")


def resolve_profile(
    *,
    concurrency: int | None,
    threads: int | None,
    demucs_jobs: int | None,
    asr_compute: str | None,
    warmup: bool | None,
    device: str,
    cores: int | None = None,
    ram_gb: float | None = None,
    free_ram_gb: float | None = None,
    disk_gb: float | None = None,
    warm_separator: bool | None = None,
    vad_threads: int | None = None,
    emission_threads: int | None = None,
    asr_threads: int | None = None,
    asr_batch: int | None = None,
    cohere_batch: int | None = None,
    vram_bytes: int | None = None,
    backend: str = "torch",
    physical: int | None = None,
    asr_engine: AsrEngineName | None = None,
    asr_model: str = "base",
    asr_model_by_hand: bool = False,
    cohere_available: bool = False,
    cohere_cached: bool = True,
    offline: bool = False,
) -> Profile:
    """The boot profile: each setting's explicit value when one was set, else the auto pick for this box. The
    RAM and disk figures come from `memory_gb` and `free_disk_gb`, the card's from `Report.vram_bytes`; None
    means the OS would not say. `backend` is the separator's (`resolve_backend`). `physical` is read from the
    box when `cores` is too; it moves only the concurrency pick, every thread count stays logical. The
    `asr_*`/`cohere_*` arguments are `resolve_asr_engine`'s, at the concurrency picked here. An auto
    concurrency drops to 1 when the RAM holds Cohere beside one job but not beside the count it picked."""
    n = cores if cores is not None else cpu_count()
    if physical is None and cores is None:
        physical = physical_cores(n)
    jobs = resolve_concurrency(concurrency, device=device, cores=n, ram_gb=ram_gb, physical=physical)

    def engine_at(count: int) -> AsrEngine:
        return resolve_asr_engine(
            asr_engine,
            checkpoint=asr_model,
            checkpoint_by_hand=asr_model_by_hand,
            device=device,
            ram_gb=ram_gb,
            vram_gb=None if vram_bytes is None else vram_bytes / 2**30,
            jobs=count,
            available=cohere_available,
            cached=cohere_cached,
            offline=offline,
        )

    engine = engine_at(jobs.count)
    if not concurrency and jobs.count > 1 and engine.name == "whisper" and engine_at(1).name == "cohere":
        # Accuracy first: Cohere at 1 job beats whisper at 2 on every fixed song's text and line timing, at
        # 0.63x of song length against 0.51x (docs/benchmarks/model-survey/results-asr-pick.md).
        engine = engine_at(1)
        jobs = Jobs(1, f"auto 1 ({ram_gb:.0f} GiB RAM holds Cohere beside 1 job, not {jobs.count})")
    split = 0
    if threads:
        picked_threads = Jobs(threads, f"explicitly configured {threads} (ENCORE_THREADS)")
        child = picked_threads
    elif device != "cpu":
        picked_threads = Jobs(0, f"auto ({device}: the work is on the accelerator)")
        child = picked_threads
    else:
        # The in-process models take turns behind ML_LOCK, so only the separator children share the cores, and
        # only with the jobs running when each starts (#1177); a lone pick takes half from 24 cores (#1745).
        picked_threads = Jobs(n, f"auto {n} (cpu, {n} cores; the models take turns)")
        each = max(1, n // jobs.count)
        alone = n // 2 if n >= _HALF_SEPARATOR_MIN_CORES else n
        child = Jobs(each, f"auto {each} ({n} cores / {jobs.count} at once; {alone} for a song alone)")
        split = n
    if asr_compute:
        compute, compute_why = asr_compute, "explicitly configured (ENCORE_ASR_COMPUTE)"
    else:
        compute = auto_asr_compute(device)
        compute_why = f"auto ({device})"
    auto_demucs = not demucs_jobs and device == "cpu" and bool(split)
    ram_cap = _demucs_ram_cap(ram_gb, jobs.count)
    profile = Profile(
        concurrency=jobs,
        threads=picked_threads,
        demucs_jobs=resolve_demucs_jobs(
            demucs_jobs, device=device, cores=child.count or n, ram_gb=ram_gb, jobs_at_once=jobs.count
        ),
        asr_compute=compute,
        asr_compute_why=compute_why,
        warmup=resolve_warmup(warmup, free_ram_gb=free_ram_gb, disk_gb=disk_gb),
        separator_threads=child,
        split_cores=split,
        demucs_cap=min(_MAX_DEMUCS_JOBS, ram_cap or _MAX_DEMUCS_JOBS) if auto_demucs else 0,
    )
    # Sized for the separator it would keep: a song alone's `-j`, the largest one this box runs.
    kept = resolve_warm_separator(
        warm_separator,
        device=device,
        free_ram_gb=free_ram_gb,
        workers=profile.demucs_share(1),
        backend=backend,
    )
    vad = resolve_vad_threads(vad_threads, threads=threads, device=device, cores=n)
    # One candidate left (64+ cores, or 1) is the fallback pick already: nothing to time.
    one = len(vad_thread_candidates(n)) == 1
    measure = (
        not vad_threads and not threads and vad_on_cpu(device) and bool(profile.warmup.count) and not one
    )
    return replace(
        profile,
        warm_separator=kept,
        vad_threads=vad,
        emission_threads=resolve_emission_threads(emission_threads, threads=threads, device=device, cores=n),
        measure_vad=measure,
        cores=n,
        asr_threads=resolve_asr_threads(asr_threads, cores=n),
        asr_batch=resolve_asr_batch(asr_batch, device=device, free_ram_gb=free_ram_gb, vram_bytes=vram_bytes),
        cohere_batch=resolve_cohere_batch(cohere_batch, device=device),
        asr_engine=engine,
    )


def apply_threads(threads: int) -> int | None:
    """Pin this process's torch threads, and the OMP/MKL threads every child inherits, to `threads`. 0 sets
    nothing. Returns the thread count torch now runs, or None without torch.

    Set in this process's environment too, for the children that are not given a share of their own.
    """
    if threads:
        # WRITTEN for the children, never read: not a setting docker/.env carries.
        os.environ.update(OMP_NUM_THREADS=str(threads), MKL_NUM_THREADS=str(threads))
    if not module_available("torch"):
        return threads or None
    try:
        import torch  # noqa: PLC0415 - deliberately lazy; see the module docstring

        if threads:
            torch.set_num_threads(threads)
        return int(torch.get_num_threads())
    except Exception:  # noqa: BLE001 - a broken install must not fail the boot over a thread count
        return threads or None


def capabilities(
    *, backend: str, ytdlp: str = "yt-dlp", ffmpeg: str = "ffmpeg", mlx_bin: str = "demucs-mlx"
) -> frozenset[str]:
    """What this box can PROVE it can do, so core only routes work it can finish.

    Every gate below is chosen to prove the last thing that could still be missing, and the table of what
    each one is for is docs/arch/05-worker.md §9.1.
    """
    caps: set[str] = set()
    if binary_available(ytdlp):
        caps.add("fetch:ytdlp")
    if module_available("whisperx"):
        caps.add("align")

    # Advertised but not routed on, and gated on the module rather than a binary
    # (docs/arch/05-worker.md §9.1).
    if module_available("pyannote.audio"):
        caps.add("diarize")

    # EVERY stems variant needs ffmpeg: the input is normalised by shelling it and the output verified by
    # shelling it (docs/arch/05-worker.md §9.1).
    if not binary_available(ffmpeg):
        return frozenset(caps)
    if _ffmpeg_shifts(ffmpeg):
        caps.add("shift")

    # The mlx engine runs as a CLI, so it is gated on the binary `build_separator` will exec, not the module.
    has_engine = binary_available(mlx_bin) if backend == "mlx" else module_available("demucs")
    if has_engine:
        caps.add("stems")
    # Gated on the CLI and not the module, which was a real bug (docs/arch/05-worker.md §9.1).
    if binary_available(beside_python("bs-roformer-infer")):
        caps.add("stems:roformer")
    # The runtime being INSTALLED, never the accelerator being Apple Silicon
    # (docs/arch/05-worker.md §9.1).
    if module_available("mlx_audio"):
        caps.add("stems:melband-mlx")
        caps.add("stems:melband")
    # The module is sufficient here in a way it was NOT for roformer, the zoo running in-process
    # (docs/arch/05-worker.md §9.1). Mel-Band runs on torch in the zoo's child where MLX is absent (#6015).
    # shortcut: a Mac whose MLX import `mlx_blocked` drops still builds the MLX one; prefer torch if seen.
    if module_available("audio_separator"):
        caps.add("stems:audiosep")
        caps.add("stems:melband")
    return frozenset(caps)


def youtube_gap(config_paths: tuple[str, ...], *, deno: str = "deno") -> str | None:
    """What yt-dlp is missing to download from YouTube, or None. A warning, not a capability gate: other
    sites still work, and `fetch:ytdlp` is about the binary.

    YouTube needs deno to solve its player challenge, and `--remote-components ejs:github` to fetch the
    solver. dev.sh and the image set both up (`docker/yt-dlp.conf`); a native boot outside them has neither,
    and every YouTube song fails with "Requested format is not available".
    """
    missing = []
    if not binary_available(deno):
        missing.append("deno on PATH")
    if not any(_mentions(path, "remote-components") for path in config_paths):
        # No path: this text goes to core for the host's Ready page. The boot log lists the files read.
        missing.append("--remote-components ejs:github in a yt-dlp config")
    return " and ".join(missing) or None


def _mentions(path: str, text: str) -> bool:
    """Does this config name `text` outside a comment? A `# --remote-components ...`, whole-line or
    trailing, sets nothing. shortcut: a `#` inside a quoted value also ends the line here, where yt-dlp's
    own parser would keep it; parse with `shlex` if a config ever needs that."""
    try:
        with open(path, encoding="utf-8") as fh:
            return any(text in line.split("#", 1)[0] for line in fh)
    except (OSError, UnicodeDecodeError):
        return False
