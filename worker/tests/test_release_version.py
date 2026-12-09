"""The version a worker sends in `hello`, and the wire revision beside it (#4134)."""

from __future__ import annotations

import pytest

from encore_worker.host import config
from encore_worker.host.config import Config
from encore_worker.protocol import frames as f


def test_the_set_version_wins_then_the_image_stamp_then_git_then_dev(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "_described", lambda: "v0.2.0-148-gef83168")
    base = {"ENCORE_CORE_URL": "ws://core.test/ws?role=worker"}
    assert Config.from_env({**base, "ENCORE_WORKER_VERSION": "9", "ENCORE_VERSION": "v1"}).version == "9"
    assert Config.from_env({**base, "ENCORE_VERSION": "v0.3.0"}).version == "v0.3.0"
    # Not a version (a line break could forge a log line): git's answer stands.
    assert Config.from_env({**base, "ENCORE_VERSION": "v1\nfake"}).version == "v0.2.0-148-gef83168"
    assert Config.from_env(base).version == "v0.2.0-148-gef83168"
    monkeypatch.setattr(config, "_described", lambda: None)
    assert Config.from_env(base).version == "dev"


def test_hello_sends_the_protocol() -> None:
    wire = f.Hello(worker_id="w1", capabilities=(), concurrency=1, version="1").to_wire()
    assert wire["protocol"] == f.PROTOCOL == 1
