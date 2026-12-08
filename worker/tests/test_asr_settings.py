"""whisper's CTranslate2 threads and batch, annotation and the cache root: read once in `Config`, picked by
the boot profile when unset, and reported in hello (#3831, #3899)."""

from __future__ import annotations

import os

from encore_worker.host import hardware
from encore_worker.host.config import Config
from encore_worker.protocol import frames as f


def test_unset_asr_settings_are_auto_and_not_hand_set() -> None:
    config = Config.from_env({"HOME": "/h"})
    assert (config.asr_threads, config.asr_batch, config.annotate) == (None, None, True)
    assert not {"asrThreads", "asrBatch"} & set(config.hand_set())


def test_asr_settings_set_by_hand_win_and_are_reported() -> None:
    config = Config.from_env({"ENCORE_ASR_THREADS": "6", "ENCORE_ASR_BATCH": "2", "ENCORE_ANNOTATE": "off"})
    assert (config.asr_threads, config.asr_batch, config.annotate) == (6, 2, False)
    assert {"asrThreads", "asrBatch"} <= set(config.hand_set())
    profile = hardware.resolve_profile(
        concurrency=None, threads=None, demucs_jobs=None, asr_compute=None, warmup=False, device="cpu",
        cores=32, asr_threads=config.asr_threads, asr_batch=config.asr_batch,
    )  # fmt: skip
    assert (profile.asr_threads.count, profile.asr_batch.count) == (6, 2)
    assert "ENCORE_ASR_THREADS" in profile.lines()[2] and "ENCORE_ASR_BATCH" in profile.lines()[2]


def test_the_auto_pick_caps_threads_at_the_measured_four_and_batches_eight() -> None:
    for cores, threads in ((2, 2), (4, 4), (64, 4)):
        profile = hardware.resolve_profile(
            concurrency=None, threads=None, demucs_jobs=None, asr_compute=None, warmup=False, device="cpu",
            cores=cores,
        )  # fmt: skip
        assert (profile.asr_threads.count, profile.asr_batch.count) == (threads, hardware.ASR_BATCH)


def test_one_cache_root_for_the_zoo_and_the_other_models() -> None:
    assert Config.from_env({"XDG_CACHE_HOME": "/c"}).cache_dir == "/c"
    config = Config.from_env({"HOME": "/h"})
    assert config.cache_dir == os.path.join("/h", ".cache")
    assert config.zoo_model_dir.startswith(config.cache_dir + os.sep)


def test_hello_carries_the_asr_threads_and_batch() -> None:
    wire = f.Hello("w", (), 1, "v", asr_threads=4, asr_batch=8).to_wire()
    assert (wire["asrThreads"], wire["asrBatch"]) == (4, 8)


def test_a_directly_built_config_caches_under_an_absolute_root() -> None:
    assert os.path.isabs(Config().cache_dir)
