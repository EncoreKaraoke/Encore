"""Recompute every backing span's `concurrent` label from the committed truth file and count the labels.

python3 -I check_truth.py docs/research/overlapping-vocals-truth.json
"""
import json
import sys

HUMAN = {"jamalt", "jamendo", "jamalt-edge", "captions"}
T = json.load(open(sys.argv[1]))
bad, n = 0, {"conc": 0, "solo": 0, "unk": 0, "conc_h": 0, "solo_h": 0}
for song, s in T["songs"].items():
    spans = [l["span"] for l in s["leads"] if l["span"]]
    for b in s["backing"]:
        if b["on"] is None or b["off"] is None:
            want = None
        else:
            want = any(min(b["off"], e) - max(b["on"], o) >= 0.2 for o, e in spans)
        if want != b["concurrent"]:
            bad += 1
            print("mismatch", song, b["line"], b["k"], b["concurrent"], want)
        key = "unk" if want is None else "conc" if want else "solo"
        n[key] += 1
        if want is not None and b["on_src"] in HUMAN and b["off_src"] in HUMAN:
            n[key + "_h"] += 1
print(n, "mismatches:", bad)
sys.exit(1 if bad else 0)
