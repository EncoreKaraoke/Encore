"""Karaoke-model table for E4: python3 -I e4_kara.py

Per model, pooled over the 7 songs: detection frame P/R and phrase hits (e4-det.jsonl), backing-span onset error
on human edges for P1 (whole-song backing path on the model's backing stem) and H1 (P0-anchored window on it),
and separation time as a multiple of song length (median over songs; shared host, 10 cores per container).
"""
import glob
import json
import os
import statistics as st

D = os.environ.get("OV_DATA", ".")
HUMAN = {"jamalt", "jamendo", "jamalt-edge", "captions"}
det = {}
for r in map(json.loads, open(f"{D}/results/e4-det.jsonl")):
    d = det.setdefault(r["model"], [0, 0, 0, 0, 0, 0])
    for i, k in enumerate(("tp", "fp", "fn", "hit_phr", "truth_phr", "false_phr")):
        d[i] += r[k]
dur, sep = {}, {}
for f in glob.glob(f"{D}/results/e4-*.json"):
    R = json.load(open(f))
    dur[R["song"]] = R["dur"]
for r in map(json.loads, open(f"{D}/results/e4-sep.jsonl")):
    if (r["song"], r["model"]) == ("ridgway", "mel_band_roformer_karaoke_becruily.ckpt"):
        continue  # paused mid-run for host load; its wall time is not a runtime
    sep.setdefault(r["model"], []).append(r["sec"] / dur[r["song"]])
err = {}
for f in glob.glob(f"{D}/results/e4-*.json"):
    R = json.load(open(f))
    T = json.load(open(f"{D}/truth/{R['song']}.json"))
    for arm, pred in R["arms"].items():
        if ":" not in arm:
            continue
        kind, model = arm.split(":", 1)
        for b in T["bg"]:
            p = pred.get(b["id"])
            if p and b["on"] is not None and b["on_src"] in HUMAN:
                err.setdefault((kind, model), []).append(abs(p[0] - b["on"]))
print("| model | frame P | frame R | phrases hit / truth | false phrases | P1 onset med / <=1 s | H1 onset med / <=1 s | x song length |")
print("|---|---|---|---|---|---|---|---|")
for m in sorted(det, key=lambda m: -det[m][0] / max(det[m][0] + det[m][2], 1)):
    tp, fp, fn, h, t, fa = det[m]
    cells = []
    for kind in ("P1", "H1"):
        e = err.get((kind, m), [])
        cells.append(f"{st.median(e):.2f} s / {sum(x <= 1 for x in e) / len(e):.0%}" if e else "-")
    rt = f"{st.median(sep[m]):.2f}x" if m in sep else "-"
    print(f"| `{m}` | {tp / max(tp + fp, 1):.2f} | {tp / max(tp + fn, 1):.2f} | {h} / {t} | {fa} | {cells[0]} | {cells[1]} | {rt} |")
