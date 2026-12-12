"""`host.log`: a dropped exception still says why, and a once-only source says it once (#5466)."""

from __future__ import annotations

import pytest

from encore_worker.host import log


def test_a_dropped_exception_names_its_type_and_reason(capsys: pytest.CaptureFixture[str]) -> None:
    log.dropped("no captions for j1", ValueError("no track"))
    assert capsys.readouterr().out == "[worker] no captions for j1 (ValueError: no track)\n"


def test_a_once_only_source_warns_once(
    capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(log, "_SAID", set())
    log.dropped_once("fugashi", RuntimeError("a"))
    log.dropped_once("fugashi", RuntimeError("b"))
    log.dropped_once("OpenCC", OSError("c"))
    assert capsys.readouterr().out.splitlines() == [
        "[worker] fugashi failed, falling back (RuntimeError: a)",
        "[worker] OpenCC failed, falling back (OSError: c)",
    ]
