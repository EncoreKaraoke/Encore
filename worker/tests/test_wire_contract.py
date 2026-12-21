"""The core <-> worker frames, checked across the two languages (#3844).

`worker-wire.core.json` is one frame of every `WorkerCommand`, written by core's `worker-wire.test.ts`:
each must parse here, and every key in it must change what it parses to unless `IGNORED` says why (a
dropped key is how `mediaStore` went unread). `worker-wire.worker.json` is one frame of every `ToCore`
class, written below; core runs each through `validateWorkerMessage`. REGENERATE, never hand-edit:
`cd worker && .venv/bin/python -m tests.test_wire_contract`.
"""

from __future__ import annotations

import json
import typing
from pathlib import Path
from typing import Any

import pytest

from encore_worker.host import config, hardware
from encore_worker.protocol import frames as f
from encore_worker.protocol.vocabulary import AsrEngineName, Stage

CORE_FIXTURE = "tests/unit/contract/worker-wire.core.json"
WORKER_FIXTURE = "tests/unit/contract/worker-wire.worker.json"
LISTS_FIXTURE = "tests/unit/contract/worker-lists.worker.json"

#: A core key the worker reads nothing from, and why that is right for now.
IGNORED: dict[tuple[str, str], str] = {
    ("worker:welcome", "mediaStore"): (
        "core's sample is `local`, the same as no key; an `object` one is read (Welcome.media_bucket, #3976)"
    ),
    ("worker:welcome", "ackTimeoutSec"): "core's own timer on its assignment; the worker accepts at once",
    ("job:cancel", "reason"): "the worker stops the job whatever the cause; the reason is for core's log",
}

_NOTE = f.Note(code="lyrics-offline", text="LRCLIB is unreachable", detail="URLError")
_MODEL = f.ModelInfo(id="htdemucs_ft", label="Demucs FT", downloaded=True, rank=2, mem_gb=1.5, gpu_only=False)

#: One frame of every class the worker sends, every optional field set, so a renamed key shows on both sides.
SAMPLES: tuple[f.ToCore, ...] = (
    f.Hello(
        worker_id="w1",
        capabilities=("stems", "align"),
        concurrency=2,
        version="1.0.0",
        backend="torch",
        device="cpu",
        threads=8,
        vad_threads=2,
        emission_threads=16,
        align_models=2,
        demucs_jobs=4,
        asr_compute="int8",
        asr_engine="cohere",
        cohere_batch=8,
        warmup=True,
        warm_separator=False,
        hand_set=("threads",),
        profile="cpu-8c+manual",
        # The real probe's shape, every field set (#4256, #4278), so a renamed host key shows in core too.
        host=hardware.Report(
            machine="x86_64",
            python="3.12.11",
            platform="Linux",
            accelerator="cuda",
            torch_version="2.8.0",
            device_name="RTX 3060",
            container_engine="docker",
            cpu_count=8,
            memory_bytes=32 * 1024**3,
            vram_bytes=12 * 1024**3,
            device_count=1,
            contained=False,
        ).to_wire(),
        warnings=(_NOTE,),
        lanes={"fetch": 1, "compute": 2},
    ),
    f.Catalogue(
        worker_id="w1",
        capabilities=("stems", "stems:model:htdemucs_ft"),
        separators=(
            f.SeparatorOffer(
                token="htdemucs_ft",
                label="Demucs FT",
                architecture="demucs",
                upstream_instrumental_sdr=17.2,
                upstream_vocals_sdr=10.1,
                role_source="published",
            ),
        ),
        stems=(_MODEL,),
        aligners=(f.ModelInfo(id="whisperx", label="WhisperX", downloaded=False, rank=1),),
        asr=(f.ModelInfo(id="base", label="Base", downloaded=True, rank=1),),
    ),
    f.Warnings(worker_id="w1", warnings=(_NOTE,)),
    f.ConfigAck(worker_id="w1", config_id="c1", ok=False, error="no such model", restarting=False),
    f.Heartbeat(
        worker_id="w1",
        slots_free=1,
        running_job_ids=("j1",),
        lanes_free={"fetch": 1, "compute": 0},
        lanes={"fetch": 1, "compute": 2},
        vad_threads=8,
    ),
    f.Accept(worker_id="w1", job_id="j1"),
    f.Reject(worker_id="w1", job_id="j1", reason="no free slots"),
    f.Progress(worker_id="w1", job_id="j1", stage=Stage.SEPARATING, pct=40, eta_sec=90),
    f.State(
        worker_id="w1", job_id="j1", state="aligning", attempt=2, knob="vocals", verdict="retry", why="low"
    ),
    f.Complete(
        worker_id="w1",
        job_id="j1",
        media_uri="derived/stems/m1-instrumental.flac",
        artifacts={"stems": {"instrumental": "derived/stems/m1-instrumental.flac"}},
        facts={"device": "cpu"},
        selection={"engine": "demucs"},
        stages=({"name": "separate", "ms": 1200},),
        trail=({"state": "separating"},),
    ),
    f.Failed(worker_id="w1", job_id="j1", error="ffmpeg exited 1", retryable=True),
    f.Claim(worker_id="w1", job_ids=("j1", "j2")),
)


def _core_file(relative: str) -> Path:
    for parent in Path(__file__).resolve().parents:
        core = parent / "core"
        if (core / "package.json").is_file():
            return core / relative
    raise AssertionError("could not find core/ above this test: the wire contract is UNCHECKED")


def dump() -> str:
    return json.dumps([s.to_wire() for s in SAMPLES], indent="\t", sort_keys=True) + "\n"


def dump_lists() -> str:
    """The worker's own name lists that core mirrors (`PROFILE_SETTINGS`, `ASR_ENGINES`, `ASR_COMPUTE_TYPES`):
    core's `worker-lists.test.ts` holds its copies to these, so one side adding a name reds CI."""
    lists = {
        "asrComputeTypes": list(config.ASR_COMPUTE_TYPES),
        "asrEngines": list(hardware.ASR_ENGINES),
        "handSettings": list(config.HAND_SETTINGS),
    }
    return json.dumps(lists, indent="\t", sort_keys=True) + "\n"


def test_the_lists_fixture_is_the_worker_own_lists() -> None:
    assert _core_file(LISTS_FIXTURE).read_text(encoding="utf-8") == dump_lists(), (
        "regenerate: cd worker && .venv/bin/python -m tests.test_wire_contract"
    )


def test_the_wire_names_the_engines_the_host_runs() -> None:
    # `host` may not import `protocol`, so hello's engine type is a copy of `hardware`'s, held equal here.
    assert typing.get_args(AsrEngineName) == hardware.ASR_ENGINES


def test_hand_settings_are_every_name_hand_set_can_report() -> None:
    assert tuple(config.Config.from_env({}).hand_choices()) == config.HAND_SETTINGS


def _core_frames() -> list[dict[str, Any]]:
    frames: list[dict[str, Any]] = json.loads(_core_file(CORE_FIXTURE).read_text(encoding="utf-8"))
    return frames


def test_the_samples_cover_every_frame_the_worker_sends() -> None:
    assert {type(s) for s in SAMPLES} == set(typing.get_args(f.ToCore))


def test_the_worker_fixture_is_what_the_worker_sends() -> None:
    assert _core_file(WORKER_FIXTURE).read_text(encoding="utf-8") == dump(), (
        "regenerate: cd worker && .venv/bin/python -m tests.test_wire_contract"
    )


def test_every_frame_core_sends_parses_and_is_one_the_worker_reads() -> None:
    sent = {frame["type"] for frame in _core_frames()}
    assert sent == {cls.TYPE for cls in typing.get_args(f.FromCore)}


@pytest.mark.parametrize("frame", _core_frames(), ids=lambda frame: str(frame["type"]))
def test_every_key_core_sends_is_read(frame: dict[str, Any]) -> None:
    whole = f.parse(frame)
    assert type(whole).TYPE == frame["type"]
    for key in sorted(set(frame) - {"type"}):
        less = {k: v for k, v in frame.items() if k != key}
        try:
            read = f.parse(less) != whole
        except f.ProtocolError:
            read = True  # required, so read
        ignored = (frame["type"], key) in IGNORED
        why = "read now, so drop it from IGNORED" if read else "the worker drops it; read it or IGNORE it"
        assert read != ignored, f"{frame['type']}.{key}: {why}"


if __name__ == "__main__":
    for relative, text in ((WORKER_FIXTURE, dump()), (LISTS_FIXTURE, dump_lists())):
        path = _core_file(relative)
        path.write_text(text, encoding="utf-8")
        print(f"wrote {path}")
