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


def _batch(device: str, *, free_ram_gb: float | None = None, vram_gb: float | None = None) -> hardware.Jobs:
    return hardware.resolve_profile(
        concurrency=None, threads=None, demucs_jobs=None, asr_compute=None, warmup=False, device=device,
        cores=16, free_ram_gb=free_ram_gb, vram_bytes=None if vram_gb is None else int(vram_gb * 2**30),
    ).asr_batch  # fmt: skip


def test_the_batch_on_a_cpu_is_eight_and_four_when_ram_is_tight() -> None:
    # A song's VAD chunks all fit one batch of 8 (the KR songs are 8 each); 4 saves about 0.5 GB.
    assert _batch("cpu", free_ram_gb=32).count == hardware.ASR_BATCH == 8
    assert _batch("cpu", free_ram_gb=None).count == 8
    tight = _batch("cpu", free_ram_gb=hardware.ASR_BATCH_MIN_FREE_RAM_GB - 0.5)
    assert tight.count == 4 and "RAM free" in tight.why


def test_mps_batches_as_a_cpu_since_whisper_runs_there() -> None:
    assert _batch("mps", free_ram_gb=32, vram_gb=64).count == 8
    assert _batch("mps", free_ram_gb=1).count == 4


def test_the_batch_on_cuda_follows_the_card_memory() -> None:
    assert _batch("cuda", free_ram_gb=1, vram_gb=24).count == 16
    # An 8 GB and a 4 GB card, as torch reports them.
    eight = _batch("cuda", vram_gb=7.8)
    assert eight.count == 16 and "7.8 GiB" in eight.why
    assert _batch("cuda", vram_gb=3.8).count == 8
    assert _batch("cuda", vram_gb=6).count == 8
    assert _batch("cuda", vram_gb=3).count == 4
    unknown = _batch("cuda", vram_gb=None)
    assert unknown.count == 8 and "VRAM" in unknown.why


def test_an_indexed_cuda_device_sizes_its_batch_and_compute_as_cuda() -> None:
    """`ENCORE_DEVICE=cuda:1` is the second GPU, not a CPU (#4547)."""
    assert _batch("cuda:1", vram_gb=6).count == _batch("cuda", vram_gb=6).count == 8
    assert hardware.auto_asr_compute("cuda:1") == hardware.auto_asr_compute("cuda") == "float16"
    assert hardware.auto_asr_compute("mps") == "float32"


def test_the_env_batch_wins_over_every_pick() -> None:
    for device in ("cpu", "cuda"):
        picked = hardware.resolve_asr_batch(3, device=device, free_ram_gb=1, vram_bytes=2**40)
        assert (picked.count, "ENCORE_ASR_BATCH" in picked.why) == (3, True)


def test_one_cache_root_for_the_zoo_and_the_other_models() -> None:
    assert Config.from_env({"XDG_CACHE_HOME": "/c"}).cache_dir == "/c"
    config = Config.from_env({"HOME": "/h"})
    assert config.cache_dir == os.path.join("/h", ".cache")
    assert config.zoo_model_dir.startswith(config.cache_dir + os.sep)


def test_hello_carries_the_asr_threads_and_batch() -> None:
    wire = f.Hello("w", (), 1, "v", asr_threads=4, asr_batch=8).to_wire()
    assert (wire["asrThreads"], wire["asrBatch"]) == (4, 8)


def test_the_cohere_batch_is_eight_unless_set_by_hand_and_hello_carries_it() -> None:
    auto = Config.from_env({"HOME": "/h"})
    assert auto.cohere_batch is None and "cohereBatch" not in auto.hand_set()
    hand = Config.from_env({"ENCORE_COHERE_BATCH": "2"})
    assert hand.cohere_batch == 2 and "cohereBatch" in hand.hand_set()
    for config, count, why in ((auto, hardware.COHERE_BATCH, "auto 8"), (hand, 2, "ENCORE_COHERE_BATCH")):
        profile = hardware.resolve_profile(
            concurrency=None, threads=None, demucs_jobs=None, asr_compute=None, warmup=False, device="cpu",
            cores=32, cohere_batch=config.cohere_batch,
        )  # fmt: skip
        assert profile.cohere_batch.count == count and why in profile.lines()[3]
    assert f.Hello("w", (), 1, "v", cohere_batch=8).to_wire()["cohereBatch"] == 8


def test_a_directly_built_config_caches_under_an_absolute_root() -> None:
    assert os.path.isabs(Config().cache_dir)
