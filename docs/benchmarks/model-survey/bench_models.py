#!/usr/bin/env python
"""The model-survey bench arms (docs/benchmarks/MODEL-SURVEY.md §7), one arm a run.

Run by `bench-models.sh <arm>` from `worker/` in the worker venv. Each arm prints its metrics, appends one
JSON row per (arm, model) to `<out>/results.jsonl` and writes `<out>/results-<arm>.md`.

The trust rule for every model this script fetches (`fetch`): an official org on `OFFICIAL_ORGS`, safetensors
weights only (pickle files are never downloaded, and a repo without safetensors is refused), no remote code,
and the resolved commit recorded in the row. Models the worker already ships (`shipped:` rows) load exactly as
production loads them: they are the baseline, not a candidate.

`--clip SEC` (bench-models.sh's `BENCH_CLIP`) cuts every input to a SEC-second window from its first sung
line and keeps one song, so a dry run proves the arm end to end on a CPU in minutes.
"""

from __future__ import annotations

import argparse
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
from typing import Any

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
SONGS_DIR = REPO / "docs" / "benchmarks" / "benchmark-songs"
ALIGN_SCRIPTS = REPO / "docs" / "benchmarks" / "forced-alignment" / "scripts"
SEPARATION_SCRIPTS = REPO / "docs" / "benchmarks" / "stem-separation" / "scripts"
FIXED_SONGS = ("tfr-chosen", "tfr-flyaway", "tfr-mayday")
RATE = 16000

# ── trust (pure) ───────────────────────────────────────────────────────────────────────────────────

#: Orgs that publish their OWN models. A personal account or a re-upload of someone else's model is refused.
OFFICIAL_ORGS = frozenset({"openai", "Qwen", "reazon-research"})
#: Python pickle and archives holding one: loading any of them can run code.
PICKLE_SUFFIXES = (".bin", ".pt", ".pth", ".ckpt", ".pkl", ".pickle", ".nemo", ".th", ".joblib", ".npz")
#: The only files `fetch` downloads. Weights are safetensors; the rest is config, vocabulary and templates.
DOWNLOAD_PATTERNS = ("*.safetensors", "*.json", "*.txt", "*.jinja", "*.model", "*.tiktoken")


class Refused(SystemExit):
    """A model or an arm the trust rule refuses. Exit 2, so a refusal is never read as a pass."""

    def __init__(self, message: str) -> None:
        print(f"bench-models: REFUSED: {message}", file=sys.stderr)
        super().__init__(2)


def vet(repo_id: str, files: Sequence[str], config: Mapping[str, Any] | None) -> list[str]:
    """Why `repo_id` may not be fetched; empty means it may. Pure, so the rule is tested without a network."""
    problems = []
    org = repo_id.split("/", 1)[0] if "/" in repo_id else ""
    if org not in OFFICIAL_ORGS:
        problems.append(f"{repo_id}: publisher {org or '(none)'!r} is not an official org on the allowlist")
    if not any(f.endswith(".safetensors") for f in files):
        pickles = sorted({Path(f).suffix for f in files if f.endswith(PICKLE_SUFFIXES)})
        problems.append(f"{repo_id}: no .safetensors weights (has {', '.join(pickles) or 'none'})")
    if any(f.endswith(".py") for f in files) or (config is not None and "auto_map" in config):
        problems.append(f"{repo_id}: ships model code, so loading it needs trust_remote_code")
    return problems


def pickles_in(folder: Path) -> list[str]:
    return sorted(str(p.relative_to(folder)) for p in folder.rglob("*") if p.name.endswith(PICKLE_SUFFIXES))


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


def corpus_cases(clip: float | None, work: Path) -> list[Case]:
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
    sys.path.insert(0, str(ALIGN_SCRIPTS))
    import e2e_lib as lib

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
        raise SystemExit("bench-models: no input songs: run docs/benchmarks/fetch.py and prepare.py first")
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


def run_child(argv: Sequence[str]) -> tuple[dict[str, Any], float]:
    """Run one model in its own process, so its peak RAM is its own. Returns its JSON result and peak MiB."""
    proc = subprocess.Popen([sys.executable, __file__, *argv], stdout=subprocess.PIPE, text=True)
    stdout = proc.stdout.read() if proc.stdout else ""
    _, status, usage = os.wait4(proc.pid, 0)
    proc.returncode = os.waitstatus_to_exitcode(status)
    peak = usage.ru_maxrss / (2**20 if sys.platform == "darwin" else 2**10)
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
)
QWEN_LANGUAGE = {"en": "English", "zh": "Chinese", "ja": "Japanese", "ko": "Korean"}


def windows(audio: np.ndarray, limit: float = 30.0) -> list[np.ndarray]:
    step = int(limit * RATE)
    return [audio[i : i + step] for i in range(0, len(audio), step) if len(audio[i : i + step]) > RATE // 10]


def transcriber(model_id: str) -> tuple[Callable[[np.ndarray, str], str], str]:
    """A `(audio, language) -> text` for one model, and the commit it loaded. Whisper and Qwen decode the
    same fixed 30 s windows; the shipped row runs the worker's own transcriber, VAD included."""
    if model_id == "shipped:whisper-base":
        from encore_worker.adapters.ml import WhisperTranscriber

        shipped = WhisperTranscriber(device="cpu" if device() == "mps" else device(), checkpoint="base")

        def run_shipped(audio: np.ndarray, language: str) -> str:
            path = Path(os.environ["BENCH_WORK"]) / "shipped-input.wav"
            sf.write(path, audio, RATE, subtype="FLOAT")
            return " ".join(s["text"] for s in shipped.transcribe(str(path), language=language).segments)

        return run_shipped, "worker default"
    import torch

    folder, sha = fetch(model_id)
    dev = device()
    dtype = torch.float32 if dev == "cpu" else torch.float16
    if model_id.startswith("openai/"):
        from transformers import WhisperForConditionalGeneration, WhisperProcessor

        processor = WhisperProcessor.from_pretrained(folder)
        whisper = WhisperForConditionalGeneration.from_pretrained(
            folder, use_safetensors=True, trust_remote_code=False, dtype=dtype
        ).to(dev)

        def run_whisper(audio: np.ndarray, language: str) -> str:
            texts = []
            for piece in windows(audio):
                features = processor(piece, sampling_rate=RATE, return_tensors="pt").input_features
                with torch.inference_mode():
                    ids = whisper.generate(features.to(dev, dtype), language=language, task="transcribe")
                texts.append(processor.batch_decode(ids, skip_special_tokens=True)[0])
            return " ".join(texts)

        return run_whisper, sha
    from transformers import AutoModelForMultimodalLM, AutoProcessor

    qwen_processor = AutoProcessor.from_pretrained(folder)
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


def arm_asr(out: Path, cases: Sequence[Case]) -> None:
    cases_file = write_cases(out, cases)
    rows = []
    for model_id in ASR_MODELS:
        print(f"\n=== asr: {model_id} on {len(cases)} songs ===", flush=True)
        result, peak = run_child(["asr-one", model_id, str(cases_file)])
        rates = {rate_label(lang): rate for lang, rate in sorted(result["rates"].items())}
        kept = {k: result[k] for k in ("model", "revision", "rtf", "seconds")}
        rows.append({**kept, "peak_mib": peak, **rates})
        name = model_id.replace("/", "_").replace(":", "_")
        (out / f"asr-{name}.json").write_text(json.dumps(result, indent=1, ensure_ascii=False))
    rate_columns = sorted({k for r in rows for k in r if k.endswith("%")})
    note = (
        "WER (en) / CER (zh, ja, ko) against the truth lyrics, summed over songs; RTF = decode time / audio "
        "time, warm. Shipped = the worker's own path (whisperx, VAD, CTranslate2 on CPU); the others decode "
        "fixed 30 s windows on this device. GO: every language below shipped, with no song's text gone "
        "(asr-*.json holds each song's text)."
    )
    write_rows(out, "asr", rows, ["model", "revision", *rate_columns, "rtf", "seconds", "peak_mib"], note)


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


def e2e_ja(side: str, out: Path, clip: float | None) -> None:
    """One side of the ja lane through the shipped `run_align` path (`e2e.py`); prints one JSON row."""
    sys.path.insert(0, str(ALIGN_SCRIPTS))
    revision = "worker default"
    if side == "candidate":
        folder, revision = fetch(JA_CANDIDATE)
        use_ja_candidate(str(folder))
    import e2e
    import e2e_lib as lib

    try:
        corpus = lib.discover(lib.bench_root(), corpus=lib.NONLATIN_CORPUS)
    except (OSError, ValueError):
        corpus = []
    songs = [s for s in corpus if lib.nonlatin_language_of(s.slug) == "ja" and not s.missing_files()]
    if not songs:
        if clip is None:
            raise SystemExit(
                "bench-models: no AMLL ja songs with audio under the bench root "
                "(docs/benchmarks/forced-alignment/LOG.md, 'W8: the non-Latin truth set')"
            )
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
        raise SystemExit(
            "bench-models: no reference stems: run docs/benchmarks/fetch.py and prepare.py first"
        )
    return inputs


def arm_shift(out: Path, clip: float | None) -> None:
    """Every variant on each fixed song's vocals and instrumental at ±1/3/5 semitones: render time, the
    #3955 stem checks, and whether the chroma moved by the asked interval."""
    from encore_worker.domain.audio.key import chromagram

    sys.path.insert(0, str(SEPARATION_SCRIPTS))
    from bench_3955 import stem_problems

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
    "sep-duality": (
        "MelBand Duality v1 is a personal upload with .ckpt (pickle) weights only; the musetric students' "
        "safetensors need musetric's own model code (custom bands, pooling), which no installed package has. "
        "No separation candidate meets official org + safetensors + no remote code."
    ),
    "sep-cpu": "SCNet XL IHF ships .ckpt (pickle) weights only, from a personal release.",
    "sep-ceiling": "BS-RoFormer Leap Xe is a personal upload with no licence and .ckpt (pickle) weights.",
    "align-en-xl": (
        "HUBERT_ASR_XLARGE is a torchaudio .pth (pickle) bundle; its safetensors twin on the Hub "
        "(facebook/hubert-xlarge-ls960-ft) is a HubertForCTC the worker's aligner does not load, and the "
        "calibration row belongs to the torchaudio bundle."
    ),
}
ARMS = ("asr", "vad", "align-ja", "shift", *REFUSED_ARMS)


def main(argv: Sequence[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("arm", choices=(*ARMS, "asr-one", "vad-one", "e2e-ja"))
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
    if args.arm in REFUSED_ARMS:
        raise Refused(f"{args.arm}: {REFUSED_ARMS[args.arm]} See docs/benchmarks/MODEL-SURVEY.md §7.")
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    os.environ["BENCH_WORK"] = str(out)
    if args.arm in ("asr", "vad"):
        cases = corpus_cases(args.clip, out)
        (arm_asr if args.arm == "asr" else arm_vad)(out, cases)
    elif args.arm == "align-ja":
        arm_align_ja(out, args.clip)
    else:
        arm_shift(out, args.clip)


if __name__ == "__main__":
    main()
