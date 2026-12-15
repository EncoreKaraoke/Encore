"""D-15 B7: `worker:config` applied all or nothing and answered with `worker:config-ack`, and the boot-time
settings a restart takes."""

from __future__ import annotations

import asyncio
import threading
from dataclasses import replace
from pathlib import Path

import pytest

from encore_worker import __main__ as main
from encore_worker.host import hardware, overrides
from encore_worker.host.config import Config, ConfigError
from encore_worker.protocol import frames as f
from encore_worker.steps.align_steps import Adapters
from tests.test_client import FakeSocket, LiveSocket, Session, _until, assign, client


def _config(**fields: object) -> dict[str, object]:
    return {"type": "worker:config", "configId": "c1", **fields}


def _ack(socket: FakeSocket) -> dict[str, object]:
    return socket.first("worker:config-ack")


def test_a_config_frame_parses_each_field_and_refuses_junk() -> None:
    cfg = f.parse(
        _config(concurrency=3, threads=8, device="cpu", aligner="HUBERT_ASR_LARGE", asrModel="small")
    )
    assert cfg == f.Configure(
        "c1", concurrency=3, threads=8, device="cpu", aligner="HUBERT_ASR_LARGE", asr_model="small"
    )
    for bad in (
        {"concurrency": -1},
        {"concurrency": True},
        {"threads": 500},
        {"device": ""},
        {"configId": None},
    ):
        with pytest.raises(f.ProtocolError):
            f.parse({**_config(), **bad})


def test_an_ack_omits_what_it_does_not_say() -> None:
    assert f.ConfigAck("w1", "c1", ok=True).to_wire() == {
        "type": "worker:config-ack",
        "workerId": "w1",
        "configId": "c1",
        "ok": True,
    }


async def test_a_concurrency_change_is_applied_live_and_acked() -> None:
    socket = FakeSocket([_config(concurrency=3)])
    c = client(socket)
    async with Session(c, socket):
        await _until(lambda: "worker:config-ack" in socket.types())
    assert _ack(socket) == {
        "type": "worker:config-ack",
        "workerId": c.config.worker_id,
        "configId": "c1",
        "ok": True,
    }
    assert c.live_concurrency == 3 and c._lane_sizes()["compute"] == 3
    # A heartbeat after the ack says the new free slots at once.
    kinds = socket.types()
    assert "worker:heartbeat" in kinds[kinds.index("worker:config-ack") :]
    # #5047: and its lanes' new SIZE, which core capped every free count at from the hello's.
    beat = socket.sent[kinds.index("worker:heartbeat", kinds.index("worker:config-ack"))]
    assert beat["lanes"] == {"fetch": 1, "compute": 3}


async def test_concurrency_zero_goes_back_to_the_boot_pick() -> None:
    socket = FakeSocket(
        [_config(concurrency=4), {"type": "worker:config", "configId": "c2", "concurrency": 0}]
    )
    c = client(socket)
    async with Session(c, socket):
        await _until(lambda: socket.types().count("worker:config-ack") == 2)
    assert c.live_concurrency is None and c._lane_sizes()["compute"] == c.config.concurrency


async def test_a_model_that_will_not_load_is_refused_with_its_line_and_nothing_changes() -> None:
    socket = FakeSocket([_config(concurrency=5, aligner="HUBERT_ASR_XLARGE")])
    c = client(socket)
    asked: list[tuple[str, str]] = []

    def load(kind: str, model: str) -> str | None:
        asked.append((kind, model))
        return "OSError: no space left on device"

    c.load_model = load
    async with Session(c, socket):
        await _until(lambda: "worker:config-ack" in socket.types())
    assert _ack(socket)["ok"] is False
    assert _ack(socket)["error"] == "OSError: no space left on device"
    assert asked == [("aligner", "HUBERT_ASR_XLARGE")]
    assert c.live_concurrency is None, "a refused change applies none of its fields"


async def test_more_slots_than_cohere_s_ram_bar_holds_are_refused() -> None:
    socket = FakeSocket([_config(concurrency=2)])
    c = client(socket)
    c.jobs_refusal = lambda jobs: hardware.cohere_jobs_refusal(jobs, hardware.cohere_ram_need(1))
    async with Session(c, socket):
        await _until(lambda: "worker:config-ack" in socket.types())
    assert _ack(socket)["ok"] is False and "Cohere at 2 jobs" in str(_ack(socket)["error"])
    assert c.live_concurrency is None


async def test_a_worker_that_cannot_load_models_refuses_a_model_change() -> None:
    socket = FakeSocket([_config(asrModel="small")])
    c = client(socket)
    async with Session(c, socket):
        await _until(lambda: "worker:config-ack" in socket.types())
    assert _ack(socket)["error"] == "this worker cannot load models"


async def test_a_device_change_saves_it_acks_restarting_and_restarts() -> None:
    socket = FakeSocket([_config(device="cpu", threads=6)])
    c = client(socket)
    c.device, c.threads = "cuda", 12
    saved: list[dict[str, str]] = []
    c.restart_with = saved.append
    async with Session(c, socket):
        await _until(lambda: bool(saved))
    assert _ack(socket)["restarting"] is True and _ack(socket)["ok"] is True
    assert saved == [{"ENCORE_DEVICE": "cpu", "ENCORE_THREADS": "6"}]


async def test_an_unchanged_device_needs_no_restart() -> None:
    socket = FakeSocket([_config(device="cuda", threads=12)])
    c = client(socket)
    c.device, c.threads = "cuda", 12
    saved: list[dict[str, str]] = []
    c.restart_with = saved.append
    async with Session(c, socket):
        await _until(lambda: "worker:config-ack" in socket.types())
    assert "restarting" not in _ack(socket) and saved == []


async def test_a_restart_is_refused_while_a_job_runs_or_when_the_worker_cannot_restart() -> None:
    socket = FakeSocket([_config(device="cpu")])
    c = client(socket)
    async with Session(c, socket):
        await _until(lambda: "worker:config-ack" in socket.types())
    assert "restart" in str(_ack(socket)["error"])

    gate = asyncio.Event()

    async def slow(a: f.Assign) -> f.Complete:
        await gate.wait()
        return f.Complete(worker_id=c2.config.worker_id, job_id=a.job_id, media_uri="media/m1.mp3")

    socket2 = FakeSocket([assign("j1"), _config(device="cpu")])
    c2 = client(socket2, run_job=slow)
    c2.restart_with = lambda _u: None
    async with Session(c2, socket2):
        await _until(lambda: "worker:config-ack" in socket2.types())
        gate.set()
    assert "job(s) are running" in str(_ack(socket2)["error"])


async def test_a_job_assigned_while_a_restart_loads_its_model_is_refused() -> None:
    """#4560: the idle check passes before the model load, so an assign in that wait must not start a job
    under a process about to end."""
    loading, release = threading.Event(), threading.Event()

    def load(_kind: str, _model: str) -> str | None:
        loading.set()
        release.wait(5.0)
        return None

    sock = LiveSocket([_config(device="cpu", aligner="HUBERT_ASR_LARGE")])
    c = client(sock)
    c.device = "cuda"
    c.load_model = load
    saved: list[dict[str, str]] = []
    c.restart_with = saved.append
    async with Session(c, sock):
        await asyncio.to_thread(loading.wait, 5.0)
        await sock.feed(assign("j1"))
        release.set()
        await _until(lambda: bool(saved))
        await sock.later.put(None)
    rejected = [s for s in sock.sent if s.get("type") == "job:reject"]
    assert [r["jobId"] for r in rejected] == ["j1"]
    assert "job:accept" not in sock.types()
    assert saved == [{"ENCORE_DEVICE": "cpu"}]


async def test_a_restart_cut_off_by_a_dropped_session_takes_jobs_again_and_answers_nothing() -> None:
    """A change ends with the session it came on: core sends the saved settings again after the next hello,
    and a change left running would answer on that socket, or hold the worker refusing jobs."""
    loading, release = threading.Event(), threading.Event()

    def load(_kind: str, _model: str) -> str | None:
        loading.set()
        release.wait(5.0)
        return None

    sock = LiveSocket([_config(device="cpu", aligner="HUBERT_ASR_LARGE")])
    c = client(sock)
    c.device = "cuda"
    c.load_model = load
    saved: list[dict[str, str]] = []
    c.restart_with = saved.append
    async with Session(c, sock):
        await asyncio.to_thread(loading.wait, 5.0)
        await sock.later.put(None)  # the connection drops while the model loads
    try:
        await _until(lambda: not c._configuring)
    finally:
        release.set()
    assert c._restarting is False
    assert saved == [] and "worker:config-ack" not in sock.types()


async def test_a_restart_whose_model_will_not_load_takes_jobs_again() -> None:
    sock = LiveSocket([_config(device="cpu", aligner="HUBERT_ASR_XLARGE")])
    c = client(sock)
    c.device = "cuda"
    c.load_model = lambda _k, _m: "OSError: no space left on device"
    c.restart_with = lambda _u: None
    async with Session(c, sock):
        await _until(lambda: "worker:config-ack" in sock.types())
        await sock.feed(assign("j1"))
        await _until(lambda: "job:accept" in sock.types())
        await sock.later.put(None)
    assert _ack(sock)["ok"] is False


async def test_a_restart_that_cannot_save_its_setting_takes_jobs_again() -> None:
    """An OSError from `overrides.write` leaves the process up, so it must not refuse jobs for good."""
    tried: list[dict[str, str]] = []

    def restart(updates: dict[str, str]) -> None:
        tried.append(updates)
        raise OSError(28, "No space left on device")

    sock = LiveSocket([_config(device="cpu")])
    c = client(sock)
    c.device = "cuda"
    c.restart_with = restart
    async with Session(c, sock):
        await _until(lambda: bool(tried))
        await sock.feed(assign("j1"))
        await _until(lambda: "job:accept" in sock.types())
        await sock.later.put(None)
    assert tried == [{"ENCORE_DEVICE": "cpu"}]
    assert "job:reject" not in sock.types()


CPU_BOX = hardware.Report(machine="x86_64", python="3.12", platform="Linux")


async def test_a_device_this_box_does_not_have_is_refused_and_nothing_is_saved() -> None:
    socket = FakeSocket([_config(device="cuda")])
    c = client(socket)
    c.device = "cpu"
    saved: list[dict[str, str]] = []
    c.restart_with = saved.append
    c.has_device = lambda device: hardware.has_device(device, CPU_BOX)
    async with Session(c, socket):
        await _until(lambda: "worker:config-ack" in socket.types())
    assert _ack(socket)["ok"] is False and _ack(socket)["error"] == "this box has no cuda device"
    assert saved == []


def test_has_device_takes_the_cpu_and_the_probed_accelerator_only() -> None:
    gpu = hardware.Report(machine="x86_64", python="3.12", platform="Linux", accelerator="cuda")
    assert hardware.has_device("cpu", CPU_BOX) and not hardware.has_device("cuda", CPU_BOX)
    assert hardware.has_device("cuda:1", gpu) and not hardware.has_device("mps", gpu)


def test_has_device_rejects_an_index_past_the_probed_count() -> None:
    one = hardware.Report(
        machine="x86_64", python="3.12", platform="Linux", accelerator="cuda", device_count=1
    )
    assert hardware.has_device("cuda:0", one) and hardware.has_device("cuda", one)
    assert not hardware.has_device("cuda:5", one) and not hardware.has_device("cuda:x", one)
    assert hardware.has_device("cuda:5", replace(one, device_count=None))  # count unknown: torch decides


def test_a_saved_device_the_box_lacks_is_dropped_at_boot_and_its_own_pick_stands(tmp_path: Path) -> None:
    env = {"XDG_CACHE_HOME": str(tmp_path)}
    overrides.write(env, {"ENCORE_DEVICE": "cuda", "ENCORE_THREADS": "6"})
    config = main.saved_device_checked(Config.from_env(overrides.environment(env)), CPU_BOX, env)
    assert config.device is None and hardware.device_for(config.device, CPU_BOX) == "cpu"
    assert overrides.read(env) == {"ENCORE_THREADS": "6"}, "only the bad device is forgotten"
    # A device set by hand is the operator's, never dropped, and wins over a saved one, which is kept.
    overrides.write(env, {"ENCORE_DEVICE": "mps"})
    by_hand = {**env, "ENCORE_DEVICE": "cpu"}
    checked = main.saved_device_checked(Config.from_env(overrides.environment(by_hand)), CPU_BOX, by_hand)
    assert checked.device == "cpu"
    assert overrides.read(env)["ENCORE_DEVICE"] == "mps"


@pytest.mark.parametrize("device", ["cuda", "xpu", "mps", "cuda:1"])
def test_a_device_set_by_hand_that_the_box_lacks_stops_the_boot(tmp_path: Path, device: str) -> None:
    """docs/deploy: "a named device that cannot be reached is a hard error" (#4745), not a boot whose every
    job then fails at its model load."""
    env = {"XDG_CACHE_HOME": str(tmp_path), "ENCORE_DEVICE": device}
    with pytest.raises(
        ConfigError, match=rf"ENCORE_DEVICE='{device}' is not on this box: the probe found cpu"
    ):
        main.saved_device_checked(Config.from_env(env), CPU_BOX, env)
    one_card = replace(CPU_BOX, accelerator="cuda", device_count=1)
    with pytest.raises(ConfigError, match="the probe found cuda, 1 of them"):
        main.saved_device_checked(Config.from_env({**env, "ENCORE_DEVICE": "cuda:1"}), one_card, env)
    assert main.saved_device_checked(Config.from_env({**env, "ENCORE_DEVICE": "cuda"}), one_card, env).device


def test_a_roformer_device_the_box_lacks_stops_the_boot(tmp_path: Path) -> None:
    """Like ENCORE_DEVICE (#4745): otherwise every roformer job fails at `bs-roformer-infer`'s load."""
    env = {"XDG_CACHE_HOME": str(tmp_path), "ENCORE_ROFORMER_DEVICE": "mps"}
    refused = r"ENCORE_ROFORMER_DEVICE='mps' is not on this box: the probe found cpu"
    with pytest.raises(ConfigError, match=refused):
        main.saved_device_checked(Config.from_env(env), CPU_BOX, env)
    mac = replace(CPU_BOX, accelerator="mps")
    assert main.saved_device_checked(Config.from_env(env), mac, env).roformer_device == "mps"
    cpu = {**env, "ENCORE_ROFORMER_DEVICE": "cpu"}
    assert main.saved_device_checked(Config.from_env(cpu), mac, cpu).roformer_device == "cpu"


def test_has_device_refuses_a_cpu_index_torch_does_not_have() -> None:
    """torch has one CPU: a saved `cpu:7` would fail every boot after it (1706's nit 5)."""
    assert hardware.has_device("cpu:0", CPU_BOX) and not hardware.has_device("cpu:7", CPU_BOX)


def test_saved_boot_settings_fill_only_what_the_environment_leaves_unset(tmp_path: Path) -> None:
    env = {"XDG_CACHE_HOME": str(tmp_path)}
    assert overrides.read(env) == {}
    overrides.write(env, {"ENCORE_DEVICE": "cpu", "ENCORE_THREADS": "6", "PATH": "/evil"})
    assert overrides.read(env) == {"ENCORE_DEVICE": "cpu", "ENCORE_THREADS": "6"}
    merged = overrides.environment({**env, "ENCORE_THREADS": "4"})
    assert (merged["ENCORE_DEVICE"], merged["ENCORE_THREADS"]) == ("cpu", "4"), "set by hand wins"
    merged = overrides.environment({**env, "ENCORE_DEVICE": "mps"})
    assert (merged["ENCORE_DEVICE"], merged["ENCORE_THREADS"]) == ("mps", "6"), "a hand-set device wins too"
    assert "PATH" not in merged or merged.get("PATH") != "/evil"
    (tmp_path / "encore-worker" / "config-overrides.json").write_text("not json")
    assert overrides.read(env) == {}


class _Warmable:
    def __init__(self, fail: Exception | None = None) -> None:
        self.fail = fail
        self.warmed: list[str] = []

    def warm(self) -> None:
        if self.fail:
            raise self.fail


class _Aligner:
    def __init__(self) -> None:
        self.loaded: list[str] = []

    def with_english(self, model: str) -> _Warmable:
        self.loaded.append(model)
        return _Warmable()


def test_load_model_loads_a_calibrated_bundle_or_says_why_not() -> None:
    aligner = _Aligner()
    adapters = Adapters(aligner=aligner)  # type: ignore[arg-type]
    assert main.load_model(adapters, Config(), "aligner", "HUBERT_ASR_XLARGE") is None
    assert aligner.loaded == ["HUBERT_ASR_XLARGE"]
    assert "calibration" in str(main.load_model(adapters, Config(), "aligner", "NOT_A_BUNDLE"))
    pinned = Config(align_model="WAV2VEC2_ASR_BASE_960H")
    assert "by hand" in str(main.load_model(adapters, pinned, "aligner", "HUBERT_ASR_XLARGE"))
    assert main.load_model(Adapters(), Config(), "aligner", "HUBERT_ASR_LARGE") == "this worker cannot align"


def test_load_model_warms_the_checkpoint_and_returns_its_failure_as_one_line() -> None:
    good = Adapters(transcriber_for=lambda _m: _Warmable())  # type: ignore[arg-type,return-value]
    assert main.load_model(good, Config(), "asr", "small") is None
    bad = Adapters(transcriber_for=lambda _m: _Warmable(RuntimeError("no space\nleft")))  # type: ignore[arg-type,return-value]
    assert main.load_model(bad, Config(), "asr", "small") == "RuntimeError: no space left"
    assert "not a whisper checkpoint" in str(main.load_model(good, Config(), "asr", "huge"))
    assert main.load_model(Adapters(), Config(), "asr", "small") == "this worker cannot transcribe"
