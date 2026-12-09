"""A worker's id is saved beside its durable state and kept on restart; an explicit one still wins (#3584).

Core keys a worker by its id and treats a repeated id as the same worker reconnecting (`registry.hello`
REPLACES the session). Two live workers sharing one id therefore collapse into one registry entry, commands
flip between their sockets, and when either quits the other is deregistered while still connected. A worker
whose id changes on restart is a new worker each time, and /workers keeps a row for every old one.
"""

from __future__ import annotations

import hashlib
import itertools
import os
import re
from pathlib import Path

import pytest

from encore_worker.host.config import Config, ConfigError, with_saved_worker_id, worker_id_file

ID = re.compile(r"worker-[0-9a-f]{6}")


def _on_machine(monkeypatch: pytest.MonkeyPatch, hostname: str, mac: int) -> None:
    monkeypatch.setattr("socket.gethostname", lambda: hostname)
    monkeypatch.setattr("uuid.getnode", lambda: mac)


def _boot(state: Path, **env: str) -> str:
    """The id a worker boots with, its durable state at `state`."""
    return with_saved_worker_id(Config.from_env({"ENCORE_DBOS_DB": str(state), **env})).worker_id


def test_parsing_the_environment_saves_nothing(tmp_path: Path) -> None:
    """`from_env` stays a pure parse: the boot saves the id."""
    config = Config.from_env({"ENCORE_DBOS_DB": str(tmp_path / "w.sqlite")})
    assert config.auto_worker_id and not list(tmp_path.iterdir())


def test_a_new_worker_saves_a_random_id_beside_its_state(tmp_path: Path) -> None:
    state = tmp_path / "state" / "worker.sqlite"
    worker_id = _boot(state)
    assert ID.fullmatch(worker_id)
    assert Path(worker_id_file(str(state))).read_text() == f"{worker_id}\n"
    assert worker_id_file(str(state)) == f"{state}.worker-id"


def test_a_restart_keeps_the_id_even_when_the_mac_changes(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """A box with no readable MAC gets a random `getnode` every call: the id must not follow it."""
    macs = itertools.count(0x0242AC110002)
    monkeypatch.setattr("uuid.getnode", lambda: next(macs))
    state = tmp_path / "worker.sqlite"
    first = _boot(state)
    state.write_bytes(b"")  # DBOS made its state file on the first boot
    assert _boot(state) == first
    assert _boot(state) == first


def test_two_workers_with_separate_state_get_separate_ids(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _on_machine(monkeypatch, "gpu-box", 0x0242AC110002)
    a = _boot(tmp_path / "a" / "encore-worker.sqlite")
    b = _boot(tmp_path / "b" / "encore-worker.sqlite")
    # Two state files in one directory, too.
    c = _boot(tmp_path / "c.sqlite")
    d = _boot(tmp_path / "d.sqlite")
    assert len({a, b, c, d}) == 4


def test_an_upgraded_worker_keeps_the_id_it_had(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """A state file from before the id was saved: the id derived from the MAC and the path is written once,
    and kept from then on even if the MAC changes."""
    state = tmp_path / "encore-worker.sqlite"
    state.write_bytes(b"")
    _on_machine(monkeypatch, "gpu-box", 0x0242AC110002)
    # The id the old derivation gave: worker- plus sha256("0242ac110002:<path>")[:6].
    old = f"worker-{hashlib.sha256(f'0242ac110002:{state}'.encode()).hexdigest()[:6]}"
    assert _boot(state) == old
    _on_machine(monkeypatch, "gpu-box", 0x0242AC110003)
    assert _boot(state) == old


def test_the_id_never_carries_the_hostname(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Every guest sees the id on /metrics, and a hostname like `Alices-MacBook-Pro` names the owner."""
    _on_machine(monkeypatch, "Alices-MacBook-Pro.local", 0x0242AC110002)
    worker_id = _boot(tmp_path / "w.sqlite")
    assert "alice" not in worker_id.lower() and "macbook" not in worker_id.lower()


def test_an_explicit_id_wins_and_saves_nothing(tmp_path: Path) -> None:
    state = tmp_path / "w.sqlite"
    saved = _boot(state)
    assert _boot(state, ENCORE_WORKER_ID=" stage-left ") == "stage-left"
    assert Path(worker_id_file(str(state))).read_text() == f"{saved}\n"
    fresh = tmp_path / "fresh.sqlite"
    assert _boot(fresh, ENCORE_WORKER_ID="stage-left") == "stage-left"
    assert not Path(worker_id_file(str(fresh))).exists()


def test_a_saved_id_core_would_refuse_fails_at_startup(tmp_path: Path) -> None:
    state = tmp_path / "w.sqlite"
    Path(worker_id_file(str(state))).write_text("w" * 65)
    with pytest.raises(ConfigError, match=r"w\.sqlite\.worker-id: .*longer than 64.*delete the file"):
        _boot(state)
    Path(worker_id_file(str(state))).write_text("  my-stage  \n")
    assert _boot(state) == "my-stage", "a hand-written id is the worker's"


def test_an_explicit_id_core_would_refuse_fails_at_startup() -> None:
    """Core refuses an id over 64 UTF-16 units or a control character (DL-BLD-35): fail before connecting."""
    assert Config.from_env({"ENCORE_WORKER_ID": "w" * 64}).worker_id == "w" * 64
    with pytest.raises(ConfigError, match="longer than 64"):
        Config.from_env({"ENCORE_WORKER_ID": "w" * 65})
    # 32 emoji are 64 UTF-16 units, as core counts them; one more is over.
    assert Config.from_env({"ENCORE_WORKER_ID": "🎤" * 32}).worker_id == "🎤" * 32
    with pytest.raises(ConfigError, match="longer than 64"):
        Config.from_env({"ENCORE_WORKER_ID": "🎤" * 33})
    for bad in ("stage\nleft", "stage\x1bleft", "stage\x7fleft"):
        with pytest.raises(ConfigError, match="control character"):
            Config.from_env({"ENCORE_WORKER_ID": bad})


@pytest.mark.skipif(os.name != "posix" or os.geteuid() == 0, reason="root reads and writes any folder")
def test_a_state_folder_this_user_cannot_use_names_the_folder(tmp_path: Path) -> None:
    """#4257: `--user <uid>` on a folder another uid owns stopped the worker with a bare PermissionError."""
    locked = tmp_path / "state"
    locked.mkdir()
    locked.chmod(0o500)
    try:
        named = rf"{re.escape(str(locked))} is not readable and writable.*ENCORE_DBOS_DB"
        with pytest.raises(ConfigError, match=named):
            _boot(locked / "encore-worker.sqlite")
    finally:
        locked.chmod(0o700)


def test_the_image_lets_any_uid_use_home_cache_and_state() -> None:
    """#4257: uid 10001 stays the default, and a `--user` run can still write HOME, its cache and state."""
    dockerfile = (Path(__file__).resolve().parents[2] / "docker" / "worker.Dockerfile").read_text()
    assert "chmod 1777 /home/worker /home/worker/.cache /home/worker/state" in dockerfile
    assert "useradd --create-home --uid 10001 worker" in dockerfile and "\nUSER worker\n" in dockerfile


def test_compose_leaves_the_id_to_the_worker() -> None:
    """A fixed fallback in compose would hand every Docker worker the same id, whatever the worker saves."""
    compose = (Path(__file__).resolve().parents[2] / "docker" / "compose.yaml").read_text()
    assert "- ENCORE_WORKER_ID=${ENCORE_WORKER_ID:-}\n" in compose
