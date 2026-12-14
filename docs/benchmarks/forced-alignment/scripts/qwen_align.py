#!/usr/bin/env python
"""Step 2 of `qwen_arm.py`, in the Qwen env (qwen-asr 0.0.6, transformers 4.57.6): align every chunk of
`qwen-request.json` with Qwen3-ForcedAligner and write each word's (start, end) on the song's clock.

    python qwen_align.py <run>/qwen-request.json <run>/qwen-<label>.json --model Qwen/Qwen3-ForcedAligner-0.6B

float32 on CPU (bf16 matmuls are emulated on this CPU, and quality is the question, not speed). A chunk is
aligned alone; its times are offset by the chunk's start. Qwen returns one item per token it kept, in order,
and the request's tokens are already Qwen-clean, so item k is request word k (a count mismatch is a fault).
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import librosa
import numpy as np
import torch
from qwen_asr import Qwen3ForcedAligner


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("request")
    ap.add_argument("out")
    ap.add_argument("--model", default="Qwen/Qwen3-ForcedAligner-0.6B")
    ap.add_argument("--device", default="cpu")
    args = ap.parse_args()
    torch.set_num_threads(torch.get_num_threads())
    t = time.perf_counter()
    model = Qwen3ForcedAligner.from_pretrained(args.model, dtype=torch.float32, device_map=args.device)
    load = time.perf_counter() - t
    request = json.loads(Path(args.request).read_text(encoding="utf-8"))
    audio: dict[str, np.ndarray] = {}
    cases, seconds, faults = [], {}, []
    for case in request:
        if case["vocals"] not in audio:
            audio[case["vocals"]] = librosa.load(case["vocals"], sr=16000, mono=True)[0]
        wav = audio[case["vocals"]]
        started = time.perf_counter()
        words = []
        for chunk in case["chunks"]:
            clip = wav[int(chunk["t0"] * 16000) : int(chunk["t1"] * 16000)]
            text = " ".join(w[2] for w in chunk["words"])
            items = model.align(audio=(clip, 16000), text=text, language=case["language"])[0].items
            if len(items) != len(chunk["words"]):
                faults.append(f"case {case['case']}: {len(items)} items for {len(chunk['words'])} words")
                continue
            for w, it in zip(chunk["words"], items, strict=True):
                words.append([w[0], w[1], chunk["t0"] + it.start_time, chunk["t0"] + it.end_time])
        seconds[str(case["case"])] = round(time.perf_counter() - started, 2)
        cases.append({"case": case["case"], "words": words})
        print(f"{case['song']} case {case['case']}: {seconds[str(case['case'])]} s", flush=True)
    Path(args.out).write_text(
        json.dumps(
            {
                "model": args.model,
                "device": args.device,
                "load_seconds": round(load, 2),
                "seconds": seconds,
                "faults": faults,
                "cases": cases,
            }
        ),
        encoding="utf-8",
    )
    print(f"faults: {len(faults)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
