#!/usr/bin/env python
"""The model-survey bench arms (docs/benchmarks/MODEL-SURVEY.md §7), one arm a run.

Run by `bench-models.sh <arm>` from `worker/` in the worker venv. Each arm prints its metrics, appends one
JSON row per (arm, model) to `<out>/results.jsonl` and writes `<out>/results-<arm>.md`.

The trust rule for every model this script fetches (`fetch`): an official org on `OFFICIAL_ORGS`, safetensors
or ONNX weights only (pickle files are never downloaded, and a repo with neither is refused), no remote code,
and the resolved commit recorded in the row. Models the worker already ships (`shipped:` rows) load exactly as
production loads them: they are the baseline, not a candidate. The one exception is `TORCHAUDIO_BUNDLES`:
torchaudio's own pipeline bundles, loaded through the worker's aligner exactly as it loads HUBERT_ASR_LARGE.

`--clip SEC` (bench-models.sh's `BENCH_CLIP`) cuts every input to a SEC-second window from its first sung
line and keeps one song, so a dry run proves the arm end to end on a CPU in minutes.
"""

from __future__ import annotations

import argparse
import importlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import time
import unicodedata
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import asdict, dataclass, replace
from pathlib import Path
from typing import Any, NoReturn

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
SONGS_DIR = REPO / "docs" / "benchmarks" / "benchmark-songs"
ALIGN_SCRIPTS = REPO / "docs" / "benchmarks" / "forced-alignment" / "scripts"
SEPARATION_SCRIPTS = REPO / "docs" / "benchmarks" / "stem-separation" / "scripts"
FIXED_SONGS = ("tfr-chosen", "tfr-flyaway", "tfr-mayday")
RATE = 16000


def script(folder: Path, name: str) -> Any:
    """A sibling bench script (`e2e`, `bench_3955`): not a package and untyped, so it is imported from its
    folder at run time and read as Any."""
    if str(folder) not in sys.path:
        sys.path.insert(0, str(folder))
    return importlib.import_module(name)


# ── trust (pure) ───────────────────────────────────────────────────────────────────────────────────

#: Orgs that publish their OWN models. A personal account or a re-upload of someone else's model is refused.
#: musetric trained and publishes the Duality students (Apache-2.0), so its students are its own models.
OFFICIAL_ORGS = frozenset({"openai", "Qwen", "reazon-research", "musetric", "CohereLabs", "nvidia"})
#: Python pickle and archives holding one: loading any of them can run code.
PICKLE_SUFFIXES = (".bin", ".pt", ".pth", ".ckpt", ".pkl", ".pickle", ".nemo", ".th", ".joblib", ".npz")
#: Weight formats that hold tensors and no code: safetensors, and an ONNX graph (+ its external data file),
#: which onnxruntime runs with its own kernels only (no custom-op library is ever registered here).
WEIGHT_SUFFIXES = (".safetensors", ".onnx")
#: The only files `fetch` downloads: safetensors or ONNX weights, then config, vocabulary and templates.
DOWNLOAD_PATTERNS = (
    "*.safetensors", "*.onnx", "*.onnx.data", "*.json", "*.txt", "*.jinja", "*.model", "*.tiktoken",
)  # fmt: skip
#: torchaudio's own pipeline bundles, the first-party exception to "no pickle": the worker already loads
#: HUBERT_ASR_LARGE this way (torchaudio's URL, `_ensure_bundle_checkpoint`); no other bundle is allowed.
TORCHAUDIO_BUNDLES = frozenset({"HUBERT_ASR_LARGE", "HUBERT_ASR_XLARGE"})


class Refused(SystemExit):
    """A model or an arm the trust rule refuses. Exit 2, so a refusal is never read as a pass."""

    def __init__(self, message: str) -> None:
        print(f"bench-models: REFUSED: {message}", file=sys.stderr)
        super().__init__(2)


SKIPPED_EXIT = 4
#: How each dataset gets onto the machine (docs/benchmarks/forced-alignment/README.md, "Reproducing").
FETCH_STEMS = "bench-models.sh fetches them before its arms (docs/benchmarks/fetch.py, then prepare.py)"
FETCH_EN = (
    "git clone https://github.com/f90/jamendolyrics "
    '"${ENCORE_BENCH_ROOT:-$HOME/encore-bench}/jamendolyrics", then from worker/: '
    ".venv/bin/python ../docs/benchmarks/forced-alignment/scripts/jamendo.py and "
    ".venv/bin/python ../docs/benchmarks/forced-alignment/scripts/e2e.py --prepare-tfr "
    '(docs/benchmarks/forced-alignment/README.md, "Reproducing")'
)
FETCH_JA = (
    "each song's audio is a local copy, sourced by hand into <bench root>/amll/<slug>/ (mix.wav and "
    "mix/vocals.wav) per docs/benchmarks/forced-alignment/LOG.md, 'W8: the non-Latin truth set'; "
    "then from worker/: .venv/bin/python ../docs/benchmarks/forced-alignment/scripts/amll.py"
)


class Skipped(SystemExit):
    """An arm whose dataset is not on this machine: one line saying what is missing and how to fetch it, then
    exit 4, which bench-models.sh reports as skipped (not failed) before it goes on to the next arm. The line
    is also appended to $BENCH_SKIP_LOG when set, for the shell's summary."""

    def __init__(self, arm: str, missing: str, fetch: str) -> None:
        line = f"bench-models: SKIPPED {arm}: {missing}. To fetch it: {fetch}"
        print(line, file=sys.stderr, flush=True)
        if log := os.environ.get("BENCH_SKIP_LOG"):
            with open(log, "a", encoding="utf-8") as summary:
                summary.write(line + "\n")
        super().__init__(SKIPPED_EXIT)


def vet(repo_id: str, files: Sequence[str], config: Mapping[str, Any] | None) -> list[str]:
    """Why `repo_id` may not be fetched; empty means it may. Pure, so the rule is tested without a network."""
    problems = []
    org = repo_id.split("/", 1)[0] if "/" in repo_id else ""
    if org not in OFFICIAL_ORGS:
        problems.append(f"{repo_id}: publisher {org or '(none)'!r} is not an official org on the allowlist")
    if not any(f.endswith(WEIGHT_SUFFIXES) for f in files):
        pickles = sorted({Path(f).suffix for f in files if f.endswith(PICKLE_SUFFIXES)})
        problems.append(f"{repo_id}: no .safetensors or .onnx weights (has {', '.join(pickles) or 'none'})")
    if any(f.endswith(".py") for f in files) or (config is not None and "auto_map" in config):
        problems.append(f"{repo_id}: ships model code, so loading it needs trust_remote_code")
    return problems


def pickles_in(folder: Path) -> list[str]:
    return sorted(str(p.relative_to(folder)) for p in folder.rglob("*") if p.name.endswith(PICKLE_SUFFIXES))


def _has_auto_map(value: Any) -> bool:
    """`auto_map` at the top or one level down (a processor config embeds its tokenizer's and feature
    extractor's). Not deeper, where tokenizer.json's vocabulary could hold that string as a token."""
    if not isinstance(value, dict):
        return False
    return "auto_map" in value or any(isinstance(v, dict) and "auto_map" in v for v in value.values())


def remote_code_in(folder: Path) -> list[str]:
    """Every downloaded JSON (config, processor, preprocessor, tokenizer) naming remote code by `auto_map`:
    transformers would otherwise only ask on a prompt before loading another repo's code."""
    return sorted(
        str(p.relative_to(folder))
        for p in folder.rglob("*.json")
        if _has_auto_map(json.loads(p.read_text(encoding="utf-8")))
    )


def fetch(repo_id: str) -> tuple[Path, str]:
    """Vet `repo_id` at its current commit, download only `DOWNLOAD_PATTERNS` at that commit, re-check."""
    from huggingface_hub import HfApi, hf_hub_download, snapshot_download

    info = HfApi().model_info(repo_id)
    files = [s.rfilename for s in info.siblings or ()]
    config = None
    if "config.json" in files:
        config = json.loads(Path(hf_hub_download(repo_id, "config.json", revision=info.sha)).read_text())
    problems = vet(repo_id, files, config)
    if problems:
        raise Refused("; ".join(problems))
    folder = Path(snapshot_download(repo_id, revision=info.sha, allow_patterns=list(DOWNLOAD_PATTERNS)))
    if found := pickles_in(folder):
        raise Refused(f"{repo_id}: pickle files in the download: {', '.join(found)}")
    if found := remote_code_in(folder):
        raise Refused(f"{repo_id}: auto_map (remote code) in {', '.join(found)}")
    return folder, str(info.sha)


# ── metrics (pure) ─────────────────────────────────────────────────────────────────────────────────

CJK = frozenset({"zh", "ja", "ko"})


def tokens(text: str, language: str) -> list[str]:
    """Words for a spaced language, characters for zh/ja/ko (so the rate is WER or CER)."""
    folded = re.sub(r"[^\w\s']", " ", unicodedata.normalize("NFKC", text).lower()).replace("_", " ")
    if language in CJK:
        return [c for c in folded if not c.isspace()]
    return folded.split()


def edit_distance(ref: Sequence[str], hyp: Sequence[str]) -> int:
    row = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        prev, row[0] = row[0], i
        for j, h in enumerate(hyp, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (r != h))
    return row[-1]


def error_rate(ref: str, hyp: str, language: str) -> tuple[int, int]:
    """(edits, reference tokens): WER for en, CER for zh/ja/ko. Summed over songs before dividing."""
    r, h = tokens(ref, language), tokens(hyp, language)
    return edit_distance(r, h), len(r)


def rate_label(language: str) -> str:
    return f"{'CER' if language in CJK else 'WER'} {language} %"


def rms_segments(
    audio: np.ndarray, rate: int, *, floor_db: float = -45.0, below_peak_db: float = 35.0, gap: float = 0.6
) -> list[tuple[float, float]]:
    """Sung spans of a vocals stem by RMS energy: 50 ms frames above max(floor, peak - below_peak), with
    gaps shorter than `gap` seconds bridged. The stem is silent between lines, which a speech VAD is not
    trained for."""
    hop = int(rate * 0.05)
    frames = len(audio) // hop
    if frames == 0:
        return []
    power = np.square(audio[: frames * hop].astype(np.float64)).reshape(frames, hop).mean(axis=1)
    level = 10 * np.log10(np.maximum(power, 1e-12))
    loud = level > max(floor_db, float(level.max()) - below_peak_db)
    spans: list[tuple[float, float]] = []
    for i in np.flatnonzero(loud):
        start, end = i * 0.05, (i + 1) * 0.05
        if spans and start - spans[-1][1] <= gap:
            spans[-1] = (spans[-1][0], end)
        else:
            spans.append((start, end))
    return spans


def chunks(spans: Iterable[tuple[float, float]], limit: float = 30.0) -> list[tuple[float, float]]:
    """Consecutive spans packed into windows no longer than `limit` seconds, as whisper decodes them."""
    out: list[tuple[float, float]] = []
    for start, end in spans:
        while end - start > limit:
            out.append((start, start + limit))
            start += limit
        if out and end - out[-1][0] <= limit:
            out[-1] = (out[-1][0], end)
        else:
            out.append((start, end))
    return out


def semitone_shift(before: np.ndarray, after: np.ndarray) -> int:
    """The roll of the 12-bin chroma (`key.chromagram`) that best maps `before` onto `after`: the shift a
    listener would hear, in -5..6 semitones."""
    scores = [float(np.dot(np.roll(before, k), after)) for k in range(12)]
    k = int(np.argmax(scores))
    return k - 12 if k > 6 else k


# ── data ───────────────────────────────────────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class Case:
    slug: str
    language: str
    audio: str
    text: str
    seconds: float


def _lines(path: Path) -> list[dict[str, Any]]:
    return list(json.loads(path.read_text(encoding="utf-8"))["lines"])


def _window(lines: Sequence[Mapping[str, Any]], clip: float | None) -> tuple[float, float | None, str]:
    """The clip window (start, end) and the truth text sung wholly inside it; the whole song when no clip."""
    if clip is None:
        return 0.0, None, " ".join(str(line["text"]) for line in lines)
    start = max(0.0, float(lines[0]["start"]) - 1.0)
    end = start + clip
    inside = [x for x in lines if float(x["start"]) >= start and float(x["end"]) <= end]
    return start, end, " ".join(str(x["text"]) for x in inside)


def _write_case(
    slug: str, language: str, source: Path, lines: Sequence[Mapping[str, Any]], clip: float | None, work: Path
) -> Case:
    import whisperx

    audio = whisperx.load_audio(str(source))
    start, end, text = _window(lines, clip)
    audio = audio[int(start * RATE) : None if end is None else int(end * RATE)]
    path = work / "inputs" / f"{slug}.wav"
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(path, audio, RATE, subtype="FLOAT")
    return Case(slug, language, str(path), text, len(audio) / RATE)


def corpus_cases(clip: float | None, work: Path, arm: str = "asr") -> list[Case]:
    """The 3 fixed songs' artist vocals (needs prepare.py), then every corpus song whose vocals stem exists
    under the alignment bench root (Jamendo 20, the authored-caption songs, the AMLL zh/ja/ko set). A clip
    keeps only the first song."""
    cases: list[Case] = []
    for slug in FIXED_SONGS:
        vocals = SONGS_DIR / slug / "reference-vocals.wav"
        if vocals.is_file():
            truth = _lines(SONGS_DIR / slug / "truth-lines.json")
            cases.append(_write_case(slug, "en", vocals, truth, clip, work))
            if clip:
                return cases
    lib = script(ALIGN_SCRIPTS, "e2e_lib")

    for corpus in lib.CORPORA:
        try:
            songs = lib.discover(lib.bench_root(), corpus=corpus)
        except (OSError, ValueError) as missing:  # no bench root, or this corpus not built: the rest run
            print(f"bench-models: {corpus} corpus skipped ({missing})", file=sys.stderr)
            continue
        for song in songs:
            if song.slug in FIXED_SONGS or song.missing_files():
                continue
            lines = [{"start": t.start, "end": t.end, "text": t.text} for t in song.truth]
            language = lib.nonlatin_language_of(song.slug) or "en"
            cases.append(_write_case(song.slug, language, song.vocals, lines, clip, work))
            if clip:
                return cases
    if not cases:
        raise Skipped(arm, "no input songs (the 3 fixed songs' vocals, or a corpus song)", FETCH_STEMS)
    return cases


# ── machine, rows, report ──────────────────────────────────────────────────────────────────────────


def device() -> str:
    import torch

    named = os.environ.get("BENCH_DEVICE")
    if named:
        return named
    if torch.cuda.is_available():
        return "cuda"
    return "mps" if torch.backends.mps.is_available() else "cpu"


def machine() -> dict[str, Any]:
    from importlib import metadata

    def version(dist: str) -> str:
        try:
            return metadata.version(dist)
        except metadata.PackageNotFoundError:
            return "-"

    return {
        "machine": f"{platform.machine()}, {os.cpu_count()} cores, {platform.platform()}",
        "python": platform.python_version(),
        "versions": {d: version(d) for d in ("torch", "transformers", "whisperx", "faster-whisper", "mlx")},
        "load": [round(x, 2) for x in os.getloadavg()],
    }


def write_rows(
    out: Path, arm: str, rows: Sequence[Mapping[str, Any]], columns: Sequence[str], note: str
) -> None:
    """Append the rows to results.jsonl, print them, and write results-<arm>.md (one table, newest run)."""
    out.mkdir(parents=True, exist_ok=True)
    facts = machine()
    stamp = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    with (out / "results.jsonl").open("a", encoding="utf-8") as log:
        for row in rows:
            log.write(json.dumps({"arm": arm, "at": stamp, **row, **facts}) + "\n")
    lines = [f"## bench-models: {arm}", "", note, "", "| " + " | ".join(columns) + " |"]
    lines.append("|" + " --- |" * len(columns))
    lines += ["| " + " | ".join(_cell(row.get(c)) for c in columns) + " |" for row in rows]
    lines += ["", f"- machine: {facts['machine']}", f"- versions: {facts['versions']}"]
    lines.append(f"- load: {facts['load']}")
    text = "\n".join(lines) + "\n"
    (out / f"results-{arm}.md").write_text(text, encoding="utf-8")
    print("\n" + text)


def _cell(value: Any) -> str:
    if value is None:
        return "-"
    if isinstance(value, float):
        return f"{value:.3f}" if abs(value) < 10 else f"{value:.1f}"
    return str(value)


def run_child(argv: Sequence[str], python: str = sys.executable) -> tuple[dict[str, Any], float]:
    """Run one model in its own process (in `python`'s environment), so its peak RAM is its own. Returns its
    JSON result and peak MiB."""
    proc = subprocess.Popen([python, __file__, *argv], stdout=subprocess.PIPE, text=True)
    stdout = proc.stdout.read() if proc.stdout else ""
    _, status, usage = os.wait4(proc.pid, 0)
    proc.returncode = os.waitstatus_to_exitcode(status)
    peak = usage.ru_maxrss / (2**20 if sys.platform == "darwin" else 2**10)
    if proc.returncode == SKIPPED_EXIT:  # the child printed its SKIPPED line; the arm is skipped with it
        raise SystemExit(SKIPPED_EXIT)
    if proc.returncode != 0:
        raise SystemExit(f"bench-models: {' '.join(argv[:2])} failed (exit {proc.returncode})")
    return json.loads(stdout.strip().splitlines()[-1]), round(peak)


def write_cases(out: Path, cases: Sequence[Case]) -> Path:
    path = out / "cases.json"
    path.write_text(json.dumps([asdict(c) for c in cases]), encoding="utf-8")
    return path


def read_cases(path: Path) -> list[Case]:
    return [Case(**c) for c in json.loads(path.read_text())]


def add_edits(edits: dict[str, list[int]], case: Case, text: str) -> None:
    e, n = error_rate(case.text, text, case.language)
    tally = edits.setdefault(case.language, [0, 0])
    tally[0] += e
    tally[1] += n


def rates_of(edits: Mapping[str, Sequence[int]]) -> dict[str, float | None]:
    return {lang: round(100 * e / n, 2) if n else None for lang, (e, n) in edits.items()}


# ── asr ────────────────────────────────────────────────────────────────────────────────────────────

ASR_MODELS = (
    "shipped:whisper-base",
    "openai/whisper-large-v3-turbo",
    "Qwen/Qwen3-ASR-0.6B-hf",
    "Qwen/Qwen3-ASR-1.7B-hf",
    "nvidia/parakeet-tdt-0.6b-v3",
    "CohereLabs/cohere-transcribe-2.0",
)
#: The `asr-sizes` arm (#4679 item 3): the worker's own path at each checkpoint `ENCORE_ASR_MODEL` takes
#: and each `ENCORE_ASR_BATCH` the GPU pick chooses from, `shipped:whisper-<checkpoint>@<batch>`.
ASR_SIZE_MODELS = tuple(f"shipped:whisper-{m}@{b}" for m in ("base", "small", "medium") for b in (4, 8, 16))
#: The `asr-beam` arm (#5738): the worker's path, base at batch 8, at each beam size, `...@<batch>/b<beam>`.
#: Beam 5 is whisperx's own default, and the worker's.
ASR_BEAM_MODELS = tuple(f"shipped:whisper-base@8/b{n}" for n in (1, 2, 5))
QWEN_LANGUAGE = {"en": "English", "zh": "Chinese", "ja": "Japanese", "ko": "Korean"}
#: Models that do not cover all of en/zh/ja/ko: only these languages' songs are decoded (per the model card).
ASR_LANGUAGES = {"nvidia/parakeet-tdt-0.6b-v3": frozenset({"en"})}
#: Cohere Transcribe 2 needs transformers >= 5.27, newer than the worker's, so it runs in its own venv
#: (bench-models.sh builds it); the worker's environment is never changed for it.
OWN_VENV = {"CohereLabs/cohere-transcribe-2.0": "BENCH_COHERE_PYTHON"}


def windows(audio: np.ndarray, limit: float = 30.0) -> list[np.ndarray]:
    step = int(limit * RATE)
    return [audio[i : i + step] for i in range(0, len(audio), step) if len(audio[i : i + step]) > RATE // 10]


def transcriber(model_id: str) -> tuple[Callable[[np.ndarray, str], str], str]:
    """A `(audio, language) -> text` for one model, and the commit it loaded. Whisper and Qwen decode the
    same fixed 30 s windows; the shipped row runs the worker's own transcriber, VAD included."""
    if model_id.startswith("shipped:whisper-"):
        from encore_worker.adapters.ml import WhisperTranscriber
        from encore_worker.host.hardware import ASR_BATCH

        checkpoint, _, batch = model_id.removeprefix("shipped:whisper-").partition("@")
        batch, _, beam = batch.partition("/b")
        shipped = WhisperTranscriber(
            device="cpu" if device() == "mps" else device(),
            checkpoint=checkpoint,
            batch_size=int(batch) if batch else ASR_BATCH,
        )
        if beam:
            # The loaded pipeline's own options, as whisperx's `asr_options={"beam_size": n}` would set
            # them; the worker itself decodes at whisperx's 5 (#5738 measured 1 and 2 and kept it).
            import dataclasses

            pipe = shipped._model()
            pipe.options = dataclasses.replace(pipe.options, beam_size=int(beam), best_of=int(beam))

        def run_shipped(audio: np.ndarray, language: str) -> str:
            path = Path(os.environ["BENCH_WORK"]) / "shipped-input.wav"
            sf.write(path, audio, RATE, subtype="FLOAT")
            return " ".join(str(s["text"]) for s in shipped.transcribe(str(path), language=language).segments)

        named = f"worker path, {checkpoint}" + (f", batch {batch}" if batch else "")
        return run_shipped, named + (f", beam {beam}" if beam else "")
    import torch

    folder, sha = fetch(model_id)
    dev = device()
    dtype = torch.float32 if dev == "cpu" else torch.float16
    if model_id.startswith("openai/"):
        from transformers import WhisperForConditionalGeneration, WhisperProcessor

        processor = WhisperProcessor.from_pretrained(folder, trust_remote_code=False)
        whisper = WhisperForConditionalGeneration.from_pretrained(
            folder, use_safetensors=True, trust_remote_code=False, dtype=dtype
        ).to(dev)  # type: ignore[arg-type]  # transformers types .to() through a decorator that drops self

        def run_whisper(audio: np.ndarray, language: str) -> str:
            texts = []
            for piece in windows(audio):
                features = processor(piece, sampling_rate=RATE, return_tensors="pt").input_features
                with torch.inference_mode():
                    ids = whisper.generate(features.to(dev, dtype), language=language, task="transcribe")
                decoded = processor.batch_decode(ids, skip_special_tokens=True)  # type: ignore[no-untyped-call]  # untyped lib
                texts.append(decoded[0])
            return " ".join(texts)

        return run_whisper, sha
    if model_id.startswith("nvidia/"):
        from transformers import AutoModelForTDT, AutoProcessor

        tdt_processor = AutoProcessor.from_pretrained(folder, trust_remote_code=False)  # type: ignore[no-untyped-call]
        tdt = AutoModelForTDT.from_pretrained(
            folder, use_safetensors=True, trust_remote_code=False, dtype=dtype
        ).to(dev)

        def run_tdt(audio: np.ndarray, language: str) -> str:
            texts = []
            for piece in windows(audio):
                inputs = tdt_processor(piece, sampling_rate=RATE, return_tensors="pt").to(dev, dtype)
                with torch.inference_mode():
                    out = tdt.generate(**inputs, return_dict_in_generate=True)
                text = tdt_processor.decode(out.sequences, skip_special_tokens=True)
                texts.append(str(text[0] if isinstance(text, list) else text))
            return " ".join(texts)

        return run_tdt, sha
    if model_id.startswith("CohereLabs/"):
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

        cohere_processor = AutoProcessor.from_pretrained(folder, trust_remote_code=False)  # type: ignore[no-untyped-call]
        cohere = AutoModelForSpeechSeq2Seq.from_pretrained(
            folder, use_safetensors=True, trust_remote_code=False, dtype=dtype
        ).to(dev)

        def run_cohere(audio: np.ndarray, language: str) -> str:
            # The whole input: the processor splits audio over 35 s at quiet points and rejoins it (card).
            request = cohere_processor.apply_transcription_request(audio, language=language)
            inputs = request.to(dev, dtype=dtype)
            with torch.inference_mode():
                out = cohere.generate(**inputs)
            text = cohere_processor.decode(
                out, skip_special_tokens=True, audio_chunk_index=inputs["audio_chunk_index"]
            )
            return str(text[0])

        return run_cohere, sha
    from transformers import AutoModelForMultimodalLM, AutoProcessor

    qwen_processor = AutoProcessor.from_pretrained(folder, trust_remote_code=False)  # type: ignore[no-untyped-call]
    qwen = AutoModelForMultimodalLM.from_pretrained(
        folder, use_safetensors=True, trust_remote_code=False, dtype=dtype
    ).to(dev)

    def run_qwen(audio: np.ndarray, language: str) -> str:
        texts = []
        for piece in windows(audio):
            request = qwen_processor.apply_transcription_request(
                audio=piece, language=QWEN_LANGUAGE.get(language)
            )
            inputs = request.to(dev, dtype)
            with torch.inference_mode():
                ids = qwen.generate(**inputs, max_new_tokens=448)
            new = ids[:, inputs["input_ids"].shape[1] :]
            texts.append(qwen_processor.decode(new, return_format="transcription_only")[0])
        return " ".join(texts)

    return run_qwen, sha


def asr_one(model_id: str, cases_file: Path) -> dict[str, Any]:
    """One model over every case: per-language error rate, RTF, the raw text for a reader to check."""
    cases = read_cases(cases_file)
    if model_id in ASR_LANGUAGES:
        cases = [c for c in cases if c.language in ASR_LANGUAGES[model_id]]
    if not cases:
        return {"model": model_id, "revision": "-", "rates": {}, "rtf": None, "seconds": 0.0, "heard": {}}
    run, sha = transcriber(model_id)
    run(sf.read(cases[0].audio, dtype="float32")[0][: 10 * RATE], cases[0].language)  # warm: load, first call
    edits: dict[str, list[int]] = {}
    took = audio_sec = 0.0
    heard = {}
    for case in cases:
        audio, _ = sf.read(case.audio, dtype="float32")
        began = time.perf_counter()
        text = run(audio, case.language)
        took += time.perf_counter() - began
        audio_sec += case.seconds
        add_edits(edits, case, text)
        heard[case.slug] = text[:300]
    return {
        "model": model_id,
        "revision": sha,
        "rates": rates_of(edits),
        "rtf": round(took / audio_sec, 3),
        "seconds": round(took, 1),
        "heard": heard,
    }


def arm_asr(out: Path, cases: Sequence[Case], models: Sequence[str] = ASR_MODELS, arm: str = "asr") -> None:
    cases_file = write_cases(out, cases)
    rows = []
    for model_id in models:
        print(f"\n=== asr: {model_id} on {len(cases)} songs ===", flush=True)
        python = sys.executable
        if model_id in OWN_VENV:
            python = os.environ.get(OWN_VENV[model_id], "")
            if not python:
                raise SystemExit(f"bench-models: {model_id} needs its own venv: set {OWN_VENV[model_id]}")
        result, peak = run_child(["asr-one", model_id, str(cases_file)], python)
        rates = {rate_label(lang): rate for lang, rate in sorted(result["rates"].items())}
        kept = {k: result[k] for k in ("model", "revision", "rtf", "seconds")}
        rows.append({**kept, "peak_mib": peak, **rates})
        name = model_id.replace("/", "_").replace(":", "_")
        (out / f"{arm}-{name}.json").write_text(json.dumps(result, indent=1, ensure_ascii=False))
    rate_columns = sorted({k for r in rows for k in r if k.endswith("%")})
    columns = ["model", "revision", *rate_columns, "rtf", "seconds", "peak_mib"]
    if arm == "asr-beam":
        note = (
            f"The worker's own whisper path (whisperx, VAD, CTranslate2 on {device()}, CPU on mps), base at "
            "batch 8, at beam 1, 2 and 5 (whisperx's default). WER (en) / CER (zh, ja, ko) against the truth "
            "lyrics, summed over songs; RTF = decode time / audio time, warm. A smaller beam needs every "
            "language within 0.5 points of beam 5, then the same timed words end to end (#5738)."
        )
        write_rows(out, arm, rows, columns, note)
        return
    if arm == "asr-sizes":
        note = (
            f"The worker's own whisper path (whisperx, VAD, CTranslate2 on {device()}, CPU on mps) at each "
            "checkpoint and batch. WER (en) / CER (zh, ja, ko) against the truth lyrics, summed over songs; "
            "RTF = decode time / audio time, warm. A bigger default needs a lower error rate in every "
            "language at an RTF this device can afford (#4679)."
        )
        write_rows(out, arm, rows, columns, note)
        return
    note = (
        "WER (en) / CER (zh, ja, ko) against the truth lyrics, summed over songs; RTF = decode time / audio "
        "time, warm. Shipped = the worker's own path (whisperx, VAD, CTranslate2 on CPU); the others decode "
        "fixed 30 s windows on this device (Cohere splits at quiet points itself, in its own venv); "
        "Parakeet decodes the en songs only. GO: every language below shipped, with no song's text gone "
        "(asr-*.json holds each song's text)."
    )
    write_rows(out, arm, rows, columns, note)


# ── vad ────────────────────────────────────────────────────────────────────────────────────────────

VAD_METHODS = ("shipped:pyannote", "silero-v6-onnx", "rms-stem")


def vad_one(method: str, cases_file: Path) -> dict[str, Any]:
    """One segmentation in front of the shipped whisper base: its time, its speech share, the error rate."""
    cases = read_cases(cases_file)
    edits: dict[str, list[int]] = {}
    vad_sec = total = audio_sec = kept = 0.0
    if method == "shipped:pyannote":
        run, _ = transcriber("shipped:whisper-base")
        run(sf.read(cases[0].audio, dtype="float32")[0][: 10 * RATE], cases[0].language)  # warm
    else:
        from faster_whisper import WhisperModel
        from faster_whisper.vad import VadOptions, get_speech_timestamps

        model = WhisperModel("base", device="cpu", compute_type="float32")
    for case in cases:
        audio, _ = sf.read(case.audio, dtype="float32")
        began = time.perf_counter()
        if method == "shipped:pyannote":
            text = run(audio, case.language)
        else:
            if method == "silero-v6-onnx":
                stamps = get_speech_timestamps(audio, VadOptions())
                spans = [(s["start"] / RATE, s["end"] / RATE) for s in stamps]
            else:
                spans = rms_segments(audio, RATE)
            vad_sec += time.perf_counter() - began
            kept += sum(e - s for s, e in spans)
            parts = []
            for start, end in chunks(spans):
                piece = audio[int(start * RATE) : int(end * RATE)]
                segments, _ = model.transcribe(
                    piece, language=case.language, vad_filter=False, condition_on_previous_text=False
                )
                parts.append(" ".join(s.text.strip() for s in segments))
            text = " ".join(parts)
        total += time.perf_counter() - began
        audio_sec += case.seconds
        add_edits(edits, case, text)
    shipped = method == "shipped:pyannote"  # whisperx keeps its VAD's spans and time to itself
    return {
        "model": method,
        "rates": rates_of(edits),
        "vad_seconds": None if shipped else round(vad_sec, 2),
        "seconds": round(total, 1),
        "speech_share": None if shipped else round(kept / audio_sec, 3),
    }


def arm_vad(out: Path, cases: Sequence[Case]) -> None:
    cases_file = write_cases(out, cases)
    rows = []
    for method in VAD_METHODS:
        print(f"\n=== vad: {method} on {len(cases)} songs ===", flush=True)
        result, peak = run_child(["vad-one", method, str(cases_file)])
        rates = {rate_label(lang): rate for lang, rate in sorted(result.pop("rates").items())}
        rows.append({**result, "peak_mib": peak, **rates})
    rate_columns = sorted({k for r in rows for k in r if k.endswith("%")})
    columns = ["model", *rate_columns, "vad_seconds", "seconds", "speech_share", "peak_mib"]
    note = (
        "Each segmentation feeds the shipped whisper base (CTranslate2, CPU). shipped:pyannote is the "
        "worker's own fallback path end to end; its VAD time is inside `seconds`. GO: error rate not worse "
        "than shipped and `seconds` down."
    )
    write_rows(out, "vad", rows, columns, note)


# ── align-ja ───────────────────────────────────────────────────────────────────────────────────────

JA_CANDIDATE = "reazon-research/japanese-wav2vec2-large-rs35kh"
JA_SHIPPED = "jonatasgrosman/wav2vec2-large-xlsr-53-japanese"


def use_ja_candidate(folder: str) -> None:
    """Route ja to `folder` the way the worker resolves it (whisperx's table), and give it a PROVISIONAL
    calibration row copied from the shipped ja row, so the wrong-text gate runs instead of switching off.
    A GO still needs `lift_gate.py` to fit the real row before any default changes."""
    from whisperx import alignment

    from encore_worker.domain.lyrics import lexical

    alignment.DEFAULT_ALIGN_MODELS_HF["ja"] = folder
    shipped = lexical.CALIBRATED[(JA_SHIPPED, "ja")]
    lexical.CALIBRATED[(folder, "ja")] = replace(shipped, model=folder)


def corpus_songs(corpus: str) -> list[Any]:
    """The bench root's songs of `corpus` whose audio is there (none if the root or the corpus is absent)."""
    lib = script(ALIGN_SCRIPTS, "e2e_lib")
    try:
        songs = lib.discover(lib.bench_root(), corpus=corpus)
    except (OSError, ValueError):
        songs = []
    return [s for s in songs if not s.missing_files()]


def ja_songs() -> list[Any]:
    lib = script(ALIGN_SCRIPTS, "e2e_lib")
    return [s for s in corpus_songs(lib.NONLATIN_CORPUS) if lib.nonlatin_language_of(s.slug) == "ja"]


def skip_align_ja() -> NoReturn:
    root = script(ALIGN_SCRIPTS, "e2e_lib").bench_root()
    raise Skipped("align-ja", f"no AMLL ja songs with audio under {root}/amll", FETCH_JA)


def e2e_ja(side: str, out: Path, clip: float | None) -> None:
    """One side of the ja lane through the shipped `run_align` path (`e2e.py`); prints one JSON row."""
    revision = "worker default"
    if side == "candidate":
        folder, revision = fetch(JA_CANDIDATE)
        use_ja_candidate(str(folder))
    e2e = script(ALIGN_SCRIPTS, "e2e")
    songs = ja_songs()
    if not songs:
        if clip is None:
            skip_align_ja()
        print(json.dumps(ja_plumbing(side, revision)))
        return
    run_dir = out / f"align-ja-{side}"
    shutil.rmtree(run_dir, ignore_errors=True)
    argv = ["--corpus", "nonlatin", "--language", "ja", "--level", "run_align", "--modes", "truth,wrongtext"]
    argv += ["--out", str(run_dir), "--tag", f"align-ja-{side}", "--emissions-cache", "off"]
    if device() != "cpu":
        argv += ["--device", device()]
    began = time.perf_counter()
    code = e2e.main(argv)
    summary = json.loads((run_dir / "summary.json").read_text())["summary"]
    truth = summary["truth"]["nonlatin"]
    wrong = summary.get("wrongtext", {}).get("nonlatin", {}).get("lines", {})
    row = {
        "model": JA_CANDIDATE if side == "candidate" else JA_SHIPPED,
        "revision": revision,
        "songs": len(songs),
        "lines ±500 %": truth["lines"].get("w500_pct"),
        "gross": truth["lines"].get("gross"),
        "syll ±100 %": truth["syllables"].get("w100_pct"),
        "syll ±300 %": truth["syllables"].get("w300_pct"),
        "wrong published": wrong.get("published"),
        "wrong cases": wrong.get("cases"),
        "seconds": round(time.perf_counter() - began, 1),
        "e2e exit": code,
    }
    print(json.dumps(row, ensure_ascii=False))


def ja_plumbing(side: str, revision: str) -> dict[str, Any]:
    """The dry run without the AMLL corpus: load the ja bundle through the worker's own resolution, run its
    emissions on a 30 s clip, and check the calibration row the gates will read."""
    import torch
    import whisperx

    from encore_worker.adapters.ml import align_model_name
    from encore_worker.domain.lyrics import lexical

    named = align_model_name("ja")
    model, meta = whisperx.load_align_model(language_code="ja", device="cpu")
    clip = whisperx.load_audio(str(SONGS_DIR / "tfr-flyaway" / "reference-vocals.wav"))[: 30 * RATE]
    with torch.inference_mode():
        frames = model(torch.from_numpy(clip)[None]).logits.shape[1]
    return {
        "model": JA_CANDIDATE if side == "candidate" else named,  # the candidate resolves to a cache path
        "revision": revision,
        "songs": 0,
        "plumbing": "ok",
        "emission frames": frames,
        "vocab": len(meta["dictionary"]),
        "calibrated": lexical.is_calibrated(named, "ja"),
    }


def arm_align_ja(out: Path, clip: float | None) -> None:
    if clip is None and not ja_songs():  # before the candidate is downloaded; a dry run checks the plumbing
        skip_align_ja()
    rows = []
    for side in ("control", "candidate"):
        print(f"\n=== align-ja: {side} ===", flush=True)
        result, peak = run_child(["e2e-ja", side, str(out)] + (["--clip", str(clip)] if clip else []))
        rows.append({**result, "peak_mib": peak})
    columns = [c for c in rows[0] if c != "e2e exit"]
    note = (
        "The AMLL ja songs through the shipped run_align path, truth and wrong-text modes. The candidate "
        "runs on a PROVISIONAL calibration row (the shipped ja row's bands). GO: lines and syllables up, "
        "gross 0, no wrong text published; then fit its own row with lift_gate.py before a default changes."
    )
    write_rows(out, "align-ja", rows, columns, note)


# ── align-en-xl ────────────────────────────────────────────────────────────────────────────────────

EN_SHIPPED = "HUBERT_ASR_LARGE"
EN_CANDIDATE = "HUBERT_ASR_XLARGE"


def _get(tree: Mapping[str, Any], *keys: str) -> Any:
    for key in keys:
        if not isinstance(tree, Mapping):
            return None
        tree = tree.get(key)  # type: ignore[assignment]
    return tree


def en_songs() -> list[Any]:
    return corpus_songs(script(ALIGN_SCRIPTS, "e2e_lib").ENGLISH_CORPUS)


def skip_align_en() -> NoReturn:
    root = script(ALIGN_SCRIPTS, "e2e_lib").bench_root()
    raise Skipped("align-en-xl", f"no English corpus songs with audio under {root}", FETCH_EN)


def e2e_en(bundle: str, out: Path, clip: float | None) -> None:
    """One English bundle through the shipped `run_align` path (`e2e.py --model`); prints one JSON row."""
    if bundle not in TORCHAUDIO_BUNDLES:
        raise Refused(f"{bundle}: not one of torchaudio's pipeline bundles this bench allows")
    e2e = script(ALIGN_SCRIPTS, "e2e")
    songs = en_songs()
    if not songs:
        if clip is None:
            skip_align_en()
        print(json.dumps(en_plumbing(bundle)))
        return
    run_dir = out / f"align-en-{bundle}"
    shutil.rmtree(run_dir, ignore_errors=True)
    argv = ["--level", "run_align", "--modes", "truth,wrongtext", "--model", bundle]
    argv += ["--out", str(run_dir), "--tag", f"align-en-{bundle}"]
    if device() != "cpu":
        argv += ["--device", device()]
    began = time.perf_counter()
    code = e2e.main(argv)
    summary = json.loads((run_dir / "summary.json").read_text())["summary"]
    row = {
        "model": bundle,
        "songs": len(songs),
        "lines ±500 %": _get(summary, "truth", "all", "lines", "w500_pct"),
        "gross": _get(summary, "truth", "all", "lines", "gross"),
        "jamendo words ±100 %": _get(summary, "truth", "jamendo", "words", "w100_pct"),
        "jamendo words ±300 %": _get(summary, "truth", "jamendo", "words", "w300_pct"),
        "aae ms": _get(summary, "truth", "jamendo", "words", "aae_ms"),
        "wrong published": _get(summary, "wrongtext", "all", "lines", "published"),
        "wrong cases": _get(summary, "wrongtext", "all", "lines", "cases"),
        "seconds": round(time.perf_counter() - began, 1),
        "e2e exit": code,
    }
    print(json.dumps(row, ensure_ascii=False))


def en_plumbing(bundle: str) -> dict[str, Any]:
    """The dry run without the English corpus: the worker's own aligner loads `bundle` (torchaudio's URL,
    checkpoint check), computes emissions on 30 s of a fixed song, and the gates' calibration row is read."""
    from encore_worker.adapters.ml import WhisperXAligner
    from encore_worker.domain.lyrics import lexical

    began = time.perf_counter()
    clip = SONGS_DIR / "tfr-chosen" / "reference-vocals.wav"
    audio, rate = sf.read(clip, dtype="float32", always_2d=True)
    path = Path(os.environ.get("BENCH_WORK", ".")) / f"en-plumbing-{bundle}.wav"
    sf.write(path, audio[int(30 * rate) : int(60 * rate)], rate, subtype="FLOAT")
    emissions = WhisperXAligner(device=device(), model=bundle).emissions(str(path), "en")
    return {
        "model": bundle,
        "songs": 0,
        "plumbing": "ok",
        "emission frames": emissions.frames,
        "vocab": len(emissions.dictionary),
        "emissions model": emissions.model,
        "calibrated": lexical.is_calibrated(bundle, "en"),
        "seconds": round(time.perf_counter() - began, 1),
    }


def arm_align_en_xl(out: Path, clip: float | None) -> None:
    if clip is None and not en_songs():  # a dry run checks the plumbing instead
        skip_align_en()
    rows = []
    for bundle in (EN_SHIPPED, EN_CANDIDATE):
        print(f"\n=== align-en-xl: {bundle} ===", flush=True)
        result, peak = run_child(["e2e-en", bundle, str(out)] + (["--clip", str(clip)] if clip else []))
        rows.append({**result, "peak_mib": peak})
    columns = [c for c in rows[0] if c != "e2e exit"]
    note = (
        "The recorded English set through the shipped run_align path, truth and wrong-text modes, one "
        "torchaudio bundle a run (both have their own calibration row). GO for XLARGE: lines and Jamendo "
        "words up, gross 0, no wrong text published, and its time on MPS acceptable."
    )
    write_rows(out, "align-en-xl", rows, columns, note)


# ── sep-duality ────────────────────────────────────────────────────────────────────────────────────

SEP_CANDIDATES = (
    "musetric/mel-band-roformer-duality-student-onnx",
    "musetric/mel-band-roformer-duality-kara2-student-onnx",
)
SEP_REFUSED = {
    "Aname-Tommy/Mel-Band-Roformer_Duality": "a personal upload with .ckpt (pickle) weights only",
    "musetric/aname-mel-band-roformer-duality-onnx": (
        "an ONNX re-export of that personal upload, so its publisher is not the model's own"
    ),
}
#: The students' core (model cards): stereo 44.1 kHz, STFT n_fft 2048 / hop 441, one static 1100-frame window.
SEP_RATE, N_FFT, HOP, CORE_FRAMES = 44100, 2048, 441, 1100
CORE_SAMPLES = HOP * (CORE_FRAMES - 1)  # a centred STFT of this many samples has exactly CORE_FRAMES frames


def overlap_windows(length: int, size: int = CORE_SAMPLES) -> tuple[int, list[int]]:
    """Half-overlapping window starts covering `length` samples twice everywhere, and the padded length."""
    step = size // 2
    padded = max(length + 2 * step, size + step)
    padded += -(padded - size) % step
    return padded, list(range(0, padded - size + 1, step))


def sep_session(folder: Path) -> tuple[Any, str]:
    import onnxruntime as ort  # type: ignore[import-untyped]  # untyped lib

    # The Hub cache's files are symlinks into blobs/, which onnxruntime refuses as external data escaping the
    # model's folder; so the graph and its data are copied side by side first.
    real = Path(os.environ.get("BENCH_WORK", ".")) / "onnx" / folder.parent.parent.name
    real.mkdir(parents=True, exist_ok=True)
    for src in folder.glob("*.onnx*"):
        if not (real / src.name).is_file() or (real / src.name).stat().st_size != src.stat().st_size:
            shutil.copyfile(src, real / src.name)
    graph = next(real.glob("*.onnx"))
    providers = [p for p in ("CoreMLExecutionProvider",) if p in ort.get_available_providers()]
    for chosen in ([*providers, "CPUExecutionProvider"], ["CPUExecutionProvider"]):
        try:
            session = ort.InferenceSession(str(graph), providers=chosen)
            return session, session.get_providers()[0]
        except Exception as failed:  # a provider refusing the graph: the CPU one is the fallback
            print(f"bench-models: {chosen[0]} refused the graph ({failed}); trying the CPU", file=sys.stderr)
    raise SystemExit(f"bench-models: onnxruntime cannot load {graph.name}")


def onnx_vocals(session: Any, mix: np.ndarray) -> np.ndarray:
    """`mix` (samples, 2) at 44.1 kHz -> vocals (samples, 2): the host side the model cards describe (STFT,
    `(freq, stereo)`-interleaved complex input, complex mask, iSTFT), windows half-overlapped, Hann-faded."""
    import torch

    window = torch.hann_window(N_FFT)
    padded, starts = overlap_windows(len(mix))
    step = CORE_SAMPLES // 2
    audio = np.zeros((padded, 2), dtype=np.float32)
    audio[step : step + len(mix)] = mix
    total = np.zeros_like(audio)
    weight = np.zeros(padded, dtype=np.float32)
    fade = np.hanning(CORE_SAMPLES).astype(np.float32) + 1e-4
    output = session.get_outputs()[0].name
    for start in starts:
        chunk = torch.from_numpy(np.ascontiguousarray(audio[start : start + CORE_SAMPLES].T))
        spec = torch.stft(chunk, N_FFT, HOP, window=window, return_complex=True)  # (2, 1025, T)
        rep = torch.view_as_real(spec).permute(1, 0, 2, 3).reshape(1, 2 * spec.shape[1], CORE_FRAMES, 2)
        masks = session.run([output], {"stft_repr": rep.numpy()})[0]
        mask = torch.from_numpy(masks[0]).reshape(spec.shape[1], 2, CORE_FRAMES, 2).permute(1, 0, 2, 3)
        vocals = torch.istft(
            spec * torch.view_as_complex(mask.contiguous()), N_FFT, HOP, window=window, length=CORE_SAMPLES
        )
        total[start : start + CORE_SAMPLES] += vocals.numpy().T * fade[:, None]
        weight[start : start + CORE_SAMPLES] += fade
    return (total / weight[:, None])[step : step + len(mix)]


def sep_inputs(work: Path, clip: float | None) -> list[dict[str, str]]:
    """The 3 fixed songs' stem-built mix and its true stems (prepare.py); a clip cuts 30 s in, one song."""
    inputs = []
    for slug in FIXED_SONGS:
        files = {r: SONGS_DIR / slug / f"reference-{r}.wav" for r in ("mix", "vocals", "instrumental")}
        if not all(p.is_file() for p in files.values()):
            continue
        entry = {"slug": slug, **{r: str(p) for r, p in files.items()}}
        if clip:
            for role, src in files.items():
                audio, rate = sf.read(src, dtype="float32", always_2d=True)
                dst = work / "inputs" / f"{slug}-{role}.wav"
                dst.parent.mkdir(parents=True, exist_ok=True)
                sf.write(dst, audio[int(30 * rate) : int((30 + clip) * rate)], rate, subtype="FLOAT")
                entry[role] = str(dst)
        inputs.append(entry)
        if clip:
            break
    if not inputs:
        raise Skipped("sep-duality", "no reference stems of the 3 fixed songs", FETCH_STEMS)
    return inputs


def _shipped_separator(engine: str) -> Any:
    from encore_worker.adapters import separate
    from encore_worker.host.hardware import beside_python

    model = "melband-kim-vocal-2" if engine == "melband" else None
    return separate.build_separator(
        "torch", engine=engine if engine == "melband" else None, model=model, device=device(),
        mlx_bin=beside_python("demucs-mlx"), ffmpeg_bin="ffmpeg",
    )  # fmt: skip


def sep_one(model: str, inputs_file: Path, out: Path) -> dict[str, Any]:
    """One separator over every input: vocals and instrumental SI-SDR against the true stems, the #3955 stem
    checks, and the real-time factor. A `shipped:` model goes through the worker's own separator."""
    bench_3955 = script(SEPARATION_SCRIPTS, "bench_3955")
    si_sdr, stem_problems = bench_3955.si_sdr, bench_3955.stem_problems

    inputs = json.loads(inputs_file.read_text())
    revision, provider = "worker default", "worker"
    session = separator = None
    if model.startswith("shipped:"):
        separator = _shipped_separator(model.split(":", 1)[1])
        if separator is None:
            raise SystemExit(f"bench-models: the worker cannot build {model} here")
    else:
        folder, revision = fetch(model)
        session, provider = sep_session(folder)
    work = out / "sep-duality" / model.replace("/", "--").replace(":", "-")
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    if separator is not None:  # load the model on a 10 s clip first, so no timed run includes it (bench_3955)
        warm, rate = sf.read(inputs[0]["mix"], dtype="float32", always_2d=True, frames=10 * SEP_RATE)
        sf.write(work / "warm.wav", warm, rate, subtype="FLOAT")
        separator.separate(str(work / "warm.wav"), str(work / "warm"))
    took = audio_sec = 0.0
    vocal_sdr, inst_sdr, problems = [], [], []
    for entry in inputs:
        mix, rate = sf.read(entry["mix"], dtype="float32", always_2d=True)
        began = time.perf_counter()
        if separator is not None:
            stems = separator.separate(entry["mix"], str(work / entry["slug"]))
            vocals = None
            if stems.vocals_path:
                vocals = sf.read(stems.vocals_path, dtype="float32", always_2d=True)[0]
            inst = sf.read(stems.instrumental_path, dtype="float32", always_2d=True)[0]
        else:
            if rate != SEP_RATE or mix.shape[1] != 2:
                raise SystemExit(f"bench-models: {entry['mix']} is not 44.1 kHz stereo")
            vocals = onnx_vocals(session, mix)
            inst = mix - vocals
            sf.write(work / f"{entry['slug']}-vocals.wav", vocals, rate, subtype="FLOAT")
            sf.write(work / f"{entry['slug']}-instrumental.wav", inst, rate, subtype="FLOAT")
        took += time.perf_counter() - began
        audio_sec += len(mix) / rate
        for role, est in (("vocals", vocals), ("instrumental", inst)):
            problems += [f"{entry['slug']} {p}" for p in stem_problems(role, est, rate, len(mix), rate)]
        truth_v = sf.read(entry["vocals"], dtype="float32", always_2d=True)[0]
        truth_i = sf.read(entry["instrumental"], dtype="float32", always_2d=True)[0]
        if vocals is not None:
            vocal_sdr.append(si_sdr(truth_v, vocals))
        inst_sdr.append(si_sdr(truth_i, inst))

    def med(values: Sequence[float]) -> float | None:
        return round(float(np.median(values)), 2) if values else None

    return {
        "model": model,
        "revision": revision,
        "provider": provider,
        "songs": len(inputs),
        "vocals si-sdr": med(vocal_sdr),
        "inst si-sdr": med(inst_sdr),
        "rtf": round(took / audio_sec, 3) if audio_sec else None,
        "seconds": round(took, 1),
        "checks": "pass" if not problems else "; ".join(problems[:3]),
    }


def arm_sep_duality(out: Path, clip: float | None) -> None:
    for repo, why in SEP_REFUSED.items():
        print(f"bench-models: REFUSED {repo}: {why}", flush=True)
    inputs = sep_inputs(out / "sep-duality", clip)
    inputs_file = out / "sep-inputs.json"
    inputs_file.write_text(json.dumps(inputs), encoding="utf-8")
    controls = ["shipped:melband"] if sys.platform == "darwin" else []
    rows = []
    for model in (*controls, "shipped:htdemucs", *SEP_CANDIDATES):
        print(f"\n=== sep-duality: {model} ===", flush=True)
        result, peak = run_child(["sep-one", model, str(inputs_file), str(out)])
        rows.append({**result, "peak_mib": peak})
    columns = ["model", "provider", "songs", "vocals si-sdr", "inst si-sdr", "rtf", "seconds", "checks"]
    note = (
        "The 3 fixed songs' stem-built mix; SI-SDR (dB) of each stem against the producer's true stem, "
        "median over songs. The students run as the ONNX core with the host-side STFT their cards give; "
        "the kara2 student's lead/backing split is not scored. GO for a student: both SI-SDRs at or above "
        "the shipped Mac separator's (melband), every check passing; then wire it into the worker and run "
        "bench-3955.sh."
    )
    write_rows(out, "sep-duality", rows, [*columns, "peak_mib"], note)


# ── shift ──────────────────────────────────────────────────────────────────────────────────────────

SEMITONES = (-5, -3, -1, 1, 3, 5)
ShiftArgv = Callable[[str, str, int], list[str]]


def shift_variants() -> dict[str, ShiftArgv]:
    from encore_worker.adapters.encode import shift_argv

    def formant(src: str, dst: str, n: int) -> list[str]:
        argv = shift_argv(src, dst, n)
        i = argv.index("-af") + 1
        argv[i] = argv[i].replace("rubberband=", "rubberband=formant=preserved:", 1)
        return argv

    def r3(src: str, dst: str, n: int) -> list[str]:
        return ["rubberband", "-q", "-3", "-p", str(n), src, dst]

    variants: dict[str, ShiftArgv] = {"shipped (R2, ffmpeg)": shift_argv, "R2 formant preserved": formant}
    if shutil.which("rubberband"):
        variants["R3 (rubberband -3)"] = r3
    return variants


def shift_inputs(work: Path, clip: float | None) -> list[tuple[str, str, Path, np.ndarray, int]]:
    inputs = []
    for slug in FIXED_SONGS:
        for role in ("vocals", "instrumental"):
            src = SONGS_DIR / slug / f"reference-{role}.wav"
            if not src.is_file():
                continue
            audio, rate = sf.read(src, dtype="float32", always_2d=True)
            if clip:
                audio = audio[int(30 * rate) : int((30 + clip) * rate)]
            path = work / f"{slug}-{role}.wav"
            path.parent.mkdir(parents=True, exist_ok=True)
            sf.write(path, audio, rate, subtype="FLOAT")
            inputs.append((slug, role, path, audio, rate))
        if clip and inputs:
            break
    if not inputs:
        raise Skipped("shift", "no reference stems of the 3 fixed songs", FETCH_STEMS)
    return inputs


def arm_shift(out: Path, clip: float | None) -> None:
    """Every variant on each fixed song's vocals and instrumental at ±1/3/5 semitones: render time, the
    #3955 stem checks, and whether the chroma moved by the asked interval."""
    from encore_worker.domain.audio.key import chromagram

    stem_problems = script(SEPARATION_SCRIPTS, "bench_3955").stem_problems

    work = out / "shift"
    inputs = shift_inputs(work, clip)
    if not shutil.which("rubberband"):
        print("bench-models: no rubberband CLI, so R3 is not measured (macOS: brew install rubberband)")
    rows = []
    for name, argv_of in shift_variants().items():
        took = audio_sec = 0.0
        right = total = 0
        problems: list[str] = []
        for slug, role, path, audio, rate in inputs:
            if name.startswith("R2 formant") and role != "vocals":
                continue
            before = chromagram(audio.mean(axis=1), rate)
            for n in SEMITONES:
                dst = work / f"{slug}-{role}-{name.split()[0]}-{n:+d}.wav"
                began = time.perf_counter()
                subprocess.run(argv_of(str(path), str(dst), n), check=True, capture_output=True)
                took += time.perf_counter() - began
                audio_sec += len(audio) / rate
                shifted, out_rate = sf.read(dst, dtype="float32", always_2d=True)
                found = stem_problems(role, shifted, out_rate, len(audio), rate)
                problems += [f"{slug} {role} {n:+d}: {p}" for p in found]
                total += 1
                right += semitone_shift(before, chromagram(shifted.mean(axis=1), out_rate)) == n
        rows.append(
            {
                "model": name,
                "renders": total,
                "interval right": f"{right}/{total}",
                "rtf": round(took / audio_sec, 3) if audio_sec else None,
                "seconds": round(took, 1),
                "checks": "pass" if not problems else "; ".join(problems[:3]),
            }
        )
    note = (
        "Each fixed song's artist vocals and instrumental at ±1/3/5 semitones. `interval right`: the chroma "
        "moved by the asked interval. Renders stay in shift/ for a listening check. GO for a variant: every "
        "check passes, every interval right, and it sounds better on vocals."
    )
    write_rows(out, "shift", rows, ["model", "renders", "interval right", "rtf", "seconds", "checks"], note)


# ── refused arms ───────────────────────────────────────────────────────────────────────────────────

REFUSED_ARMS = {
    "sep-cpu": "SCNet XL IHF ships .ckpt (pickle) weights only, from a personal release.",
    "sep-ceiling": "BS-RoFormer Leap Xe is a personal upload with no licence and .ckpt (pickle) weights.",
}
ARMS = (
    "asr", "asr-sizes", "asr-beam", "vad", "align-ja", "align-en-xl", "sep-duality", "shift", *REFUSED_ARMS,
)  # fmt: skip


def main(argv: Sequence[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("arm", choices=(*ARMS, "asr-one", "vad-one", "e2e-ja", "e2e-en", "sep-one"))
    ap.add_argument("rest", nargs="*")
    ap.add_argument("--out", default=os.environ.get("BENCH_OUT") or str(Path.home() / "encore-bench-models"))
    ap.add_argument("--clip", type=float, default=None, help="cut every input to this many seconds (dry run)")
    args = ap.parse_args(argv)
    if args.arm == "asr-one":
        print(json.dumps(asr_one(args.rest[0], Path(args.rest[1])), ensure_ascii=False))
        return
    if args.arm == "vad-one":
        print(json.dumps(vad_one(args.rest[0], Path(args.rest[1]))))
        return
    if args.arm == "e2e-ja":
        e2e_ja(args.rest[0], Path(args.rest[1]), args.clip)
        return
    if args.arm == "e2e-en":
        e2e_en(args.rest[0], Path(args.rest[1]), args.clip)
        return
    if args.arm == "sep-one":
        print(json.dumps(sep_one(args.rest[0], Path(args.rest[1]), Path(args.rest[2]))))
        return
    if args.arm in REFUSED_ARMS:
        raise Refused(f"{args.arm}: {REFUSED_ARMS[args.arm]} See docs/benchmarks/MODEL-SURVEY.md §7.")
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    os.environ["BENCH_WORK"] = str(out)
    if args.arm in ("asr", "vad", "asr-sizes", "asr-beam"):
        cases = corpus_cases(args.clip, out, args.arm)
        if args.arm in ("asr-sizes", "asr-beam"):
            arm_asr(out, cases, ASR_SIZE_MODELS if args.arm == "asr-sizes" else ASR_BEAM_MODELS, args.arm)
        else:
            (arm_asr if args.arm == "asr" else arm_vad)(out, cases)
    elif args.arm == "align-ja":
        arm_align_ja(out, args.clip)
    elif args.arm == "align-en-xl":
        arm_align_en_xl(out, args.clip)
    elif args.arm == "sep-duality":
        arm_sep_duality(out, args.clip)
    else:
        arm_shift(out, args.clip)


if __name__ == "__main__":
    main()
