"""The model-survey bench (`docs/benchmarks/model-survey/bench_models.py`): the trust rule every download
passes, the error rates, the RMS segmentation and the shift check. The arms themselves download models."""

from __future__ import annotations

import fnmatch
import importlib.util
import sys
from pathlib import Path
from types import ModuleType

import numpy as np
import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "docs" / "benchmarks" / "model-survey" / "bench_models.py"


def _load() -> ModuleType:
    if "bench_models" in sys.modules:
        return sys.modules["bench_models"]
    spec = importlib.util.spec_from_file_location("bench_models", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["bench_models"] = module
    spec.loader.exec_module(module)
    return module


bm = _load()


def test_an_official_safetensors_repo_passes() -> None:
    files = ["config.json", "model.safetensors", "vocab.json"]
    assert bm.vet("reazon-research/japanese-wav2vec2-large-rs35kh", files, {"architectures": []}) == []


@pytest.mark.parametrize(
    ("repo", "files", "config", "says"),
    [
        ("17slever17/Nemotron-3.5-ForcedAligner-Ultra-V2", ["model.safetensors"], None, "not an official"),
        ("Qwen/x", ["pytorch_model.bin", "config.json"], {}, "no .safetensors or .onnx weights (has .bin)"),
        ("Aname-Tommy/Mel-Band-Roformer_Duality", ["model.ckpt"], None, "not an official org"),
        ("Qwen/x", ["model.safetensors", "modeling_x.py"], {}, "trust_remote_code"),
        ("Qwen/x", ["model.safetensors"], {"auto_map": {"AutoModel": "x.X"}}, "trust_remote_code"),
        ("loose-file", ["model.safetensors"], None, "not an official org"),
    ],
)
def test_the_trust_rule_refuses(
    repo: str, files: list[str], config: dict[str, object] | None, says: str
) -> None:
    problems = bm.vet(repo, files, config)
    assert any(says in p for p in problems), problems


def test_a_download_with_a_pickle_in_it_is_found(tmp_path: Path) -> None:
    (tmp_path / "model.safetensors").write_bytes(b"")
    (tmp_path / "sub").mkdir()
    (tmp_path / "sub" / "head.pt").write_bytes(b"")
    assert bm.pickles_in(tmp_path) == ["sub/head.pt"]


def test_an_official_onnx_repo_passes_and_its_graph_and_data_are_downloaded() -> None:
    files = [".gitattributes", "README.md", "core_t1100.onnx", "core_t1100.onnx.data"]
    assert bm.vet("musetric/mel-band-roformer-duality-student-onnx", files, None) == []
    assert {"*.onnx", "*.onnx.data"} <= set(bm.DOWNLOAD_PATTERNS)
    assert not any(p.endswith(bm.PICKLE_SUFFIXES) for p in bm.DOWNLOAD_PATTERNS)


def test_parakeet_is_fetched_as_safetensors_and_its_nemo_is_never_downloaded(tmp_path: Path) -> None:
    files = ["config.json", "model.safetensors", "parakeet-tdt-0.6b-v3.nemo", "parakeet.q8_0.gguf"]
    assert bm.vet("nvidia/parakeet-tdt-0.6b-v3", files, {"architectures": ["ParakeetForTDT"]}) == []
    kept = [f for f in files if any(fnmatch.fnmatch(f, p) for p in bm.DOWNLOAD_PATTERNS)]
    assert kept == ["config.json", "model.safetensors"]
    (tmp_path / "parakeet-tdt-0.6b-v3.nemo").write_bytes(b"")
    assert bm.pickles_in(tmp_path) == ["parakeet-tdt-0.6b-v3.nemo"]  # fetch refuses a download holding one


def test_an_auto_map_in_any_downloaded_json_is_found(tmp_path: Path) -> None:
    (tmp_path / "config.json").write_text('{"model_type": "x"}')
    (tmp_path / "tokenizer.json").write_text('{"model": {"vocab": {"auto_map": 7}}}')  # a token, not code
    (tmp_path / "processor_config.json").write_text('{"tokenizer": {"auto_map": {"AutoTokenizer": "x"}}}')
    (tmp_path / "tokenizer_config.json").write_text('{"auto_map": {"AutoTokenizer": ["o/r--t.T", null]}}')
    assert bm.remote_code_in(tmp_path) == ["processor_config.json", "tokenizer_config.json"]


@pytest.mark.parametrize("arm", ["sep-cpu", "sep-ceiling"])
def test_refused_arms_exit_2(arm: str) -> None:
    with pytest.raises(SystemExit) as stopped:
        bm.main([arm])
    assert stopped.value.code == 2


@pytest.mark.parametrize(("arm", "says"), [("align-ja", "amll.py"), ("align-en-xl", "jamendo.py")])
def test_an_alignment_arm_without_its_corpus_is_skipped_with_how_to_fetch_it(
    arm: str, says: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("ENCORE_BENCH_ROOT", str(tmp_path / "empty"))
    monkeypatch.setenv("BENCH_SKIP_LOG", str(tmp_path / "skipped.log"))
    with pytest.raises(SystemExit) as stopped:
        bm.main([arm, "--out", str(tmp_path / "out")])
    assert stopped.value.code == bm.SKIPPED_EXIT
    line = capsys.readouterr().err.strip()
    assert line.startswith(f"bench-models: SKIPPED {arm}: ") and says in line and "\n" not in line
    assert (tmp_path / "skipped.log").read_text().strip() == line


def test_a_child_that_skips_skips_its_arm_rather_than_failing_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ENCORE_BENCH_ROOT", str(tmp_path / "empty"))
    with pytest.raises(SystemExit) as stopped:
        bm.run_child(["e2e-ja", "control", str(tmp_path)])
    assert stopped.value.code == bm.SKIPPED_EXIT


def test_the_sizes_arm_runs_only_checkpoints_and_batches_the_worker_takes() -> None:
    from encore_worker.host.config import ASR_MODELS

    for model_id in bm.ASR_SIZE_MODELS:
        checkpoint, _, batch = model_id.removeprefix("shipped:whisper-").partition("@")
        assert checkpoint in ASR_MODELS and int(batch) in (4, 8, 16), model_id
    assert "shipped:whisper-base@16" in bm.ASR_SIZE_MODELS  # the GPU's shipped pick is the baseline row


def test_only_torchaudio_bundles_load_as_pickles(tmp_path: Path) -> None:
    assert {"HUBERT_ASR_LARGE", "HUBERT_ASR_XLARGE"} == bm.TORCHAUDIO_BUNDLES
    with pytest.raises(SystemExit) as stopped:
        bm.e2e_en("some/checkpoint.pt", tmp_path, 30.0)
    assert stopped.value.code == 2


@pytest.mark.parametrize("length", [1, 100_000, bm.CORE_SAMPLES, 3 * bm.CORE_SAMPLES + 7])
def test_the_separation_windows_cover_every_sample_twice(length: int) -> None:
    padded, starts = bm.overlap_windows(length)
    cover = np.zeros(padded, dtype=int)
    for start in starts:
        assert start + bm.CORE_SAMPLES <= padded
        cover[start : start + bm.CORE_SAMPLES] += 1
    step = bm.CORE_SAMPLES // 2
    # 3 where an odd-sized window's last sample meets the next window's first.
    assert (cover[step : step + length] >= 2).all()


def test_error_rates_are_wer_for_english_and_cer_for_cjk() -> None:
    assert bm.error_rate("♪ Come and fly, away ♪", "come and fly away", "en") == (0, 4)
    assert bm.error_rate("come and fly away", "come fly away now", "en") == (2, 4)
    assert bm.error_rate("月亮代表我的心", "月亮代表你的心", "zh") == (1, 7)


def test_rms_segments_bridge_short_gaps_and_split_long_ones() -> None:
    rate = 16000
    tone = 0.3 * np.sin(np.linspace(0, 2000 * np.pi, rate)).astype(np.float32)
    silence = np.zeros(rate * 2, dtype=np.float32)
    short = np.zeros(rate // 5, dtype=np.float32)
    audio = np.concatenate([tone, short, tone, silence, tone])
    spans = bm.rms_segments(audio, rate)
    assert len(spans) == 2
    assert spans[0][0] == pytest.approx(0.0) and spans[0][1] == pytest.approx(2.2, abs=0.06)
    assert spans[1][0] == pytest.approx(4.2, abs=0.06)


def test_chunks_pack_spans_into_30_second_windows() -> None:
    assert bm.chunks([(0, 10), (12, 20), (25, 40)]) == [(0, 20), (25, 40)]
    assert bm.chunks([(0, 70)]) == [(0, 30), (30, 60), (60, 70)]


@pytest.mark.parametrize("shift", [-5, -1, 1, 3, 6])
def test_semitone_shift_reads_the_interval_off_the_chroma(shift: int) -> None:
    before = np.zeros(12)
    before[[0, 4, 7]] = (0.5, 0.3, 0.2)
    assert bm.semitone_shift(before, np.roll(before, shift)) == shift
