"""#5526: the alignment model's emission pass runs at one torch count, prefetched beside whisper or run under
the lock, so a box's word scores never hang on which path made the matrix or on the VAD's count.
`ENCORE_EMISSION_THREADS` wins, then `ENCORE_THREADS`, then the measured rule."""

from __future__ import annotations

import pytest

from encore_worker.host import hardware
from encore_worker.host.config import Config, ConfigError


@pytest.mark.parametrize("cores", [1, 8, 32, 64])
def test_auto_on_cpu_is_every_core(cores: int) -> None:
    got = hardware.resolve_emission_threads(None, threads=None, device="cpu", cores=cores)
    assert got.count == cores and "auto" in got.why


def test_encore_emission_threads_wins_then_encore_threads_then_off_cpu_changes_nothing() -> None:
    hand = hardware.resolve_emission_threads(8, threads=12, device="cpu", cores=32)
    assert hand.count == 8 and "ENCORE_EMISSION_THREADS" in hand.why
    by_all = hardware.resolve_emission_threads(None, threads=12, device="cpu", cores=32)
    assert by_all.count == 12 and "ENCORE_THREADS" in by_all.why
    for device in ("cuda", "cuda:1", "mps"):
        assert hardware.resolve_emission_threads(None, threads=None, device=device, cores=32).count == 0


def test_the_profile_carries_the_count_and_the_boot_line_names_it() -> None:
    profile = hardware.resolve_profile(
        concurrency=None,
        threads=None,
        demucs_jobs=None,
        asr_compute=None,
        warmup=None,
        device="cpu",
        cores=32,
        emission_threads=16,
    )
    assert profile.emission_threads.count == 16
    assert "emission pass 16 (explicitly configured 16 (ENCORE_EMISSION_THREADS))" in profile.lines()[1]


def test_encore_emission_threads_is_parsed_and_refused_when_bad() -> None:
    assert Config.from_env({"ENCORE_EMISSION_THREADS": "16"}).emission_threads == 16
    assert Config.from_env({}).emission_threads is None
    for bad in ("0", "-2", "many"):
        with pytest.raises(ConfigError, match="ENCORE_EMISSION_THREADS"):
            Config.from_env({"ENCORE_EMISSION_THREADS": bad})
