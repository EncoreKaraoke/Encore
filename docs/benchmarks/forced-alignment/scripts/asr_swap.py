#!/usr/bin/env python
"""The ASR fallback swap, end to end: another model's transcript as the ASR tier, through the shipped ladder.

`transcribe <model> <out.json>` decodes every Jamendo vocals stem once (whisper-base through the worker's own
transcriber, VAD included; Qwen3-ASR and Cohere Transcribe on fixed 30 s windows, one segment each) and keeps
the seconds. `ladder <transcripts.json> <tag> [e2e args]` runs `e2e.py --level run_align` unchanged with the
lyrics hidden (no captions, no provider text), so the search goes straight to ASR, and that transcript serves
the tier. `score <tag>...` reads what each job published against truth.
Readings: docs/benchmarks/MODEL-SURVEY.md §8.
"""

from __future__ import annotations

import difflib
import json
import os
import statistics
import sys
import time
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

RATE = 16000
WINDOW_SEC = 30.0
#: The commits the ASR survey rows measured (docs/benchmarks/MODEL-SURVEY.md §8).
REVISIONS = {
    "qwen3-asr-0.6b": ("Qwen/Qwen3-ASR-0.6B-hf", "7f1569a48a89f3e3f4dc3a5c9d28bddd903bc76c"),
    "cohere-transcribe-2.0": ("CohereLabs/cohere-transcribe-2.0", "9a3e4a35285e4d7a390bd632bc6a90c871fc7531"),
}
WEIGHTS = ["*.safetensors", "*.json", "*.txt", "*.jinja", "*.model", "*.tiktoken"]


def stems(root: Path) -> list[tuple[str, Path]]:
    jamendo = root / "jamendo"
    return [
        (d.name, d / "mix" / "vocals.wav")
        for d in sorted(jamendo.iterdir())
        if (d / "mix" / "vocals.wav").is_file()
    ]


def _decoder(model: str):  # noqa: ANN202 - returns (decode(audio) -> segments, revision)
    if model == "whisper-base":
        from encore_worker.adapters import ml  # noqa: PLC0415

        shipped = ml.build_transcriber(device="cpu", checkpoint="base")
        return (
            lambda path, _audio: [dict(s) for s in shipped.transcribe(str(path), language="en").segments]
        ), "base"
    import torch  # noqa: PLC0415
    from huggingface_hub import snapshot_download  # noqa: PLC0415

    repo, sha = REVISIONS[model]
    folder = snapshot_download(repo, revision=sha, allow_patterns=WEIGHTS)
    if model.startswith("qwen"):
        from transformers import AutoModelForMultimodalLM, AutoProcessor  # noqa: PLC0415

        processor = AutoProcessor.from_pretrained(folder)
        net = AutoModelForMultimodalLM.from_pretrained(folder, use_safetensors=True, dtype=torch.float32)

        def text(piece) -> str:  # noqa: ANN001
            inputs = processor.apply_transcription_request(audio=piece, language="English").to(
                "cpu", torch.float32
            )
            with torch.inference_mode():
                ids = net.generate(**inputs, max_new_tokens=448)
            return processor.decode(
                ids[:, inputs["input_ids"].shape[1] :], return_format="transcription_only"
            )[0]
    else:
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor  # noqa: PLC0415

        processor = AutoProcessor.from_pretrained(folder)
        net = AutoModelForSpeechSeq2Seq.from_pretrained(folder, use_safetensors=True, dtype=torch.float32)

        def text(piece) -> str:  # noqa: ANN001
            inputs = processor.apply_transcription_request(piece, language="en").to(
                "cpu", dtype=torch.float32
            )
            with torch.inference_mode():
                out = net.generate(**inputs)
            return str(
                processor.decode(
                    out, skip_special_tokens=True, audio_chunk_index=inputs["audio_chunk_index"]
                )[0]
            )

    def windows(_path: Path, audio) -> list[dict]:  # noqa: ANN001
        step = int(WINDOW_SEC * RATE)
        out = []
        for i in range(0, len(audio), step):
            piece = audio[i : i + step]
            if len(piece) > RATE // 10 and (said := text(piece).strip()):
                out.append({"start": i / RATE, "end": (i + len(piece)) / RATE, "text": said})
        return out

    return windows, sha


def load(path: Path):  # noqa: ANN201 - 16 kHz mono float32, decoded by ffmpeg as whisperx.load_audio does
    import subprocess  # noqa: PLC0415

    import numpy as np  # noqa: PLC0415

    cmd = [
        "ffmpeg",
        "-nostdin",
        "-v",
        "error",
        "-i",
        str(path),
        "-f",
        "f32le",
        "-ac",
        "1",
        "-ar",
        str(RATE),
        "-",
    ]
    return np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.float32)


def transcribe(model: str, out: Path) -> int:
    decode, revision = _decoder(model)
    songs = stems(Path(os.environ["ENCORE_BENCH_ROOT"]))  # no e2e_lib: Cohere's venv has no worker packages
    decode(songs[0][1], load(songs[0][1])[: 10 * RATE])  # warm: the first call pays one-off setup
    result: dict = {"model": model, "revision": revision, "songs": {}}
    for slug, path in songs:
        audio = load(path)
        began = time.perf_counter()
        segments = decode(path, audio)
        took = time.perf_counter() - began
        result["songs"][slug] = {
            "segments": segments,
            "seconds": round(took, 2),
            "audio_sec": len(audio) / RATE,
        }
        print(f"{slug}: {took:.1f} s, {len(segments)} segments", flush=True)
    out.write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding="utf-8")
    return 0


class FixedTranscriber:
    """The `Transcriber` port, serving one model's stored transcript of the song the path belongs to."""

    def __init__(self, songs: dict) -> None:
        self.songs = songs
        self.paths: list[str] = []

    def transcribe(self, audio_path: str, *, language: str | None = None):  # noqa: ANN201
        from encore_worker.adapters import ports  # noqa: PLC0415

        self.paths.append(audio_path)
        real = Path(os.path.realpath(audio_path))
        slug = real.parents[1].name if real.parents[1].name in self.songs else real.stem
        segments = tuple(dict(s) for s in self.songs[slug]["segments"])
        return ports.Transcribed(segments=segments, language="en" if segments else None)


def ladder(transcripts: Path, tag: str, extra: list[str]) -> int:
    import e2e  # noqa: PLC0415
    import e2e_lib as lib  # noqa: PLC0415

    table = json.loads(transcripts.read_text(encoding="utf-8"))
    fixed = FixedTranscriber(table["songs"])
    load = lib.load_truth_lines
    lib.load_truth_lines = lambda path: load(path) if path.is_file() else ()
    # LYRICS HIDDEN: the claim adapters get no cues, so the pool is empty and the search starts with RunAsr.
    captions, provider = e2e.ClaimCaptions, e2e.ClaimProvider
    e2e.ClaimCaptions = lambda _cues: captions(())
    e2e.ClaimProvider = lambda _cues: provider(())
    e2e.build_asr = lambda *_a, **_k: fixed
    published: dict[str, dict] = {}
    record = e2e.RunAlignDriver._record

    def keep(self, case, claims, served, media_dir, steps, result, extra_, emitted):  # noqa: ANN001, ANN202, PLR0913
        out = record(self, case, claims, served, media_dir, steps, result, extra_, emitted)
        doc = None
        if result.published is not None and result.published.ref:
            doc = json.loads((Path(media_dir) / result.published.ref).read_text(encoding="utf-8"))
        published[case.song.slug] = {
            "terminal": extra_.get("terminal"),
            "label": extra_.get("published_label"),
            "why": extra_.get("outcome_why"),
            "attempts": len(steps.attempts),
            "doc": doc,
        }
        return out

    e2e.RunAlignDriver._record = keep
    rows: dict[str, dict] = {}
    row_of = lib.row_of

    def row(**kwargs):  # noqa: ANN003, ANN202
        built = row_of(**kwargs)
        rows[kwargs["song"].slug] = {"seconds": kwargs["extra"].get("seconds"), "outcome": kwargs["outcome"]}
        return built

    lib.row_of = row
    argv = ["--level", "run_align", "--modes", "truth", "--songs", "jamendo", "--asr", "whisper"]
    code = e2e.main([*argv, "--asr-model", table["model"], "--tag", tag, *extra])
    run = lib.bench_root() / "_runs" / tag
    run.mkdir(parents=True, exist_ok=True)
    for slug, entry in published.items():
        entry.update(rows.get(slug, {}), asr_seconds=table["songs"][slug]["seconds"])
    (run / "swap.json").write_text(json.dumps({"model": table["model"], "revision": table["revision"],
                                                "songs": published}, indent=1), encoding="utf-8")  # fmt: skip
    return code


def tokens(text: str) -> list[str]:
    folded = unicodedata.normalize("NFKC", text).lower()
    return "".join(ch if ch == "'" or unicodedata.category(ch)[0] in "LN" else " " for ch in folded).split()


def edits(ref: list[str], hyp: list[str]) -> int:
    row = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        prev, row[0] = row[0], i
        for j, h in enumerate(hyp, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (r != h))
    return row[-1]


def score(tags: list[str]) -> int:
    import e2e_lib as lib  # noqa: PLC0415

    load = lib.load_truth_lines
    lib.load_truth_lines = lambda path: load(path) if path.is_file() else ()
    root = lib.bench_root()
    truth = {s.slug: s for s in lib.discover(root) if s.group == lib.JAMENDO}
    print("| model | ready (ASR text) | WER | truth words timed | median | p90 | within 100 ms "
          "| within 300 ms "
          "| ASR s/song | ladder s/song |")  # fmt: skip
    print("|" + " --- |" * 10)
    for tag in tags:
        swap = json.loads((root / "_runs" / tag / "swap.json").read_text(encoding="utf-8"))
        ready = e = n = matched = 0
        errors: list[float] = []
        asr_s, job_s = [], []
        for slug, entry in swap["songs"].items():
            song = truth[slug]
            ref = [(w, t.start) for line, ts in _truth_words(song) for w, t in zip(line, ts, strict=True)]
            asr_s.append(entry["asr_seconds"])
            job_s.append(entry["seconds"] or 0.0)
            hyp: list[tuple[str, float]] = []
            if entry["terminal"] == "published" and entry["doc"]:
                ready += 1
                for line in entry["doc"]["lines"]:
                    for w in line.get("words") or []:
                        hyp += [(t, float(w["start"])) for t in tokens(str(w["word"]))[:1]]
            e += edits([w for w, _ in ref], [w for w, _ in hyp])
            n += len(ref)
            blocks = difflib.SequenceMatcher(None, [w for w, _ in ref], [w for w, _ in hyp], autojunk=False)
            for a, b, size in blocks.get_matching_blocks():
                for k in range(size):
                    errors.append(abs(hyp[b + k][1] - ref[a + k][1]))
                    matched += 1
        errors.sort()
        med = statistics.median(errors) if errors else float("nan")
        p90 = errors[int(0.9 * (len(errors) - 1))] if errors else float("nan")
        w100, w300 = (sum(x <= s for x in errors) / len(errors) if errors else 0.0 for s in (0.1, 0.3))
        print(f"| {swap['model']} | {ready}/{len(swap['songs'])} | {100 * e / n:.1f}% | {matched}/{n} "
              f"| {1000 * med:.0f} ms | {1000 * p90:.0f} ms | {w100:.1%} | {w300:.1%} "
              f"| {statistics.mean(asr_s):.1f} | {statistics.mean(job_s):.1f} |")  # fmt: skip
    return 0


def _truth_words(song):  # noqa: ANN001, ANN202 - [(line tokens, line TruthWords)], the truth's own pairing
    words = list(song.words or ())
    out, at = [], 0
    for line in song.truth:
        said = line.text.split()
        out.append(([(tokens(w) or [""])[0] for w in said], words[at : at + len(said)]))
        at += len(said)
    return out


if __name__ == "__main__":
    command = sys.argv[1]
    if command == "transcribe":
        sys.exit(transcribe(sys.argv[2], Path(sys.argv[3])))
    if command == "ladder":
        sys.exit(ladder(Path(sys.argv[2]), sys.argv[3], sys.argv[4:]))
    sys.exit(score(sys.argv[2:]))
