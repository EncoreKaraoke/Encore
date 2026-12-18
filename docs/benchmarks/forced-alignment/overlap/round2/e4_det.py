"""E4 detection: does each karaoke model's split find the concurrent frames of the round-2 truth?

Truth frames (10 ms): inside a backing span with both edges known AND inside a lead span (truth "concurrent").
Excluded from scoring: the Jam-ALT line window of every backing span whose edges are not both known.
Prediction (round 1's E1 rule): lead stem > -40 dBFS, backing stem > -40 dBFS, backing >= lead - 15 dB.
Lead/backing = the louder/quieter of the model's two stems. Phrase hits: ovlib.match (>= 50 % cover).
Usage: SONGS=... python e4_det.py -> /data/results/e4-det.jsonl (rewritten)
"""
import glob
import json
import os

import numpy as np

import ovlib

FPS = 100
SLUGS = {"tom-orlando": "Tom_Orlando_-_The_One__feat._Tina_G_", "ridgway": "Ridgway_-_Fire_Inside",
         "wordsmith": "Wordsmith_-_The_Statement", "hila": "HILA_-_Give_Me_the_Same",
         "color-out": "Color_Out_-_Falling_Star", "rxbyn": "Rxbyn_-_Bad_Side"}


def mask(spans, n):
    m = np.zeros(n, bool)
    for a, b in spans:
        m[max(0, int(a * FPS)):max(0, int(b * FPS))] = True
    return m


out = open("/data/results/e4-det.jsonl", "w")
for song in [s for s in os.environ["SONGS"].split(",") if s]:
    T = json.load(open(f"/data/truth/{song}.json"))
    jl = None if song == "tfr-mayday" else json.load(open(f"/data/jalt/al/{SLUGS[song]}.json"))["lines"]
    for d in sorted(glob.glob(f"/data/e4/{song}/*/")):
        model = os.path.basename(d.rstrip("/"))
        wavs = glob.glob(f"{d}*.wav")
        if model == "demucs" or len(wavs) < 2:
            continue
        env = {w: ovlib.db_env(*ovlib.load_mono(w)) for w in wavs}
        back = min(env, key=lambda w: env[w].mean())
        lead = max(env, key=lambda w: env[w].mean())
        n = min(len(env[back]), len(env[lead]))
        ld, bd = env[lead][:n], env[back][:n]
        pred = (ld > -40) & (bd > -40) & (bd >= ld - 15)
        lead_m = mask([l["span"] for l in T["leads"] if l["span"]], n)
        known = [(b["on"], b["off"]) for b in T["bg"] if b["on"] is not None and b["off"] is not None]
        truth = mask(known, n) & lead_m
        excl = np.zeros(n, bool)
        for b in T["bg"]:
            if b["on"] is None or b["off"] is None:
                if jl is not None:
                    w = jl[b["line"]]
                    excl |= mask([(w["start"] - 0.5, w["end"] + 0.5)], n)
        keep = ~excl
        tp, fp, fn = ovlib.frame_prf(truth[keep], pred[keep])
        hits, missed, false = ovlib.match(ovlib.runs(truth & keep), ovlib.runs(pred & keep))
        row = {"song": song, "model": model, "tp": tp, "fp": fp, "fn": fn, "truth_phr": len(hits) + len(missed),
               "hit_phr": len(hits), "false_phr": len(false)}
        out.write(json.dumps(row) + "\n")
        print(json.dumps(row), flush=True)
out.close()
