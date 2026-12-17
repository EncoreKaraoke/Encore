"""Summarise E4 (round 2): python3 -I e4_sum.py [--by-song] [--md].

Backing spans: onset/offset error against HUMAN edges (jamalt, jamendo, jamalt-edge, captions) and,
separately, against EYE edges. Concurrency on spans whose truth has both edges: missed = truly concurrent but
not predicted concurrent; false = predicted concurrent but truly not. Lead: onset error per lead line, P0 vs P2.
"""
import glob
import json
import os
import statistics as st
import sys

D = os.environ.get("OV_DATA", ".")
HUMAN = {"jamalt", "jamendo", "jamalt-edge", "captions"}


def ov(a, b):
    return min(a[1], b[1]) - max(a[0], b[0])


def stats(e):
    if not e:
        return "n=0"
    return (f"n={len(e)} med={st.median(e):.2f} mean={st.mean(e):.2f} <=0.3={sum(x <= 0.3 for x in e) / len(e):.2f} "
            f"<=1={sum(x <= 1 for x in e) / len(e):.2f} >2={sum(x > 2 for x in e) / len(e):.2f}")


rows = {}
lead = {"P0": [], "P2": [], "P2s": []}
songs = []
for f in sorted(glob.glob(f"{D}/results/e4-*.json")):
    if f.endswith("e4-sep.jsonl"):
        continue
    R = json.load(open(f))
    song = R["song"]
    songs.append(song)
    T = json.load(open(f"{D}/truth/{song}.json"))
    for l in T["leads"]:
        for arm, key in (("P0", "p0_lead"), ("P2", "p2_lead"), ("P2s", "p2s_lead")):
            p = R.get(key, {}).get(str(l["line"]))
            if p:
                lead[arm].append((song, abs(p[0] - l["onset"])))
    lead_spans = {"P0": [v for v in R["p0_lead"].values() if v], "other": [v for v in R["p2_lead"].values() if v],
                  "P2s": [v for v in R.get("p2s_lead", {}).values() if v]}
    R["arms"]["P0@P2s"] = R["arms"]["P0"]  # P0's backing times, lead from the starred lead path
    for arm, pred in R["arms"].items():
        r = rows.setdefault(arm, {"on_h": [], "off_h": [], "on_e": [], "off_e": [], "tp": 0, "fn": 0, "fp": 0, "tn": 0,
                                  "untimed": 0, "n": 0, "songs": set(), "by_song": {}})
        r["songs"].add(song)
        ls = lead_spans["P2s" if arm == "P0@P2s" else "P0" if arm == "P0" or arm.startswith("H") else "other"]
        for b in T["bg"]:
            p = pred.get(b["id"])
            r["n"] += 1
            if p is None:
                r["untimed"] += 1
                continue
            bs = r["by_song"].setdefault(song, [])
            for edge, idx, h, e in (("on", 0, "on_h", "on_e"), ("off", 1, "off_h", "off_e")):
                if b[edge] is None:
                    continue
                err = abs(p[idx] - b[edge])
                if b[edge + "_src"] in HUMAN:
                    r[h].append(err)
                    if edge == "on":
                        bs.append(err)
                        r.setdefault("on_conc" if b["concurrent"] else "on_solo" if b["concurrent"] is False
                                     else "on_unk", []).append(err)
                elif b[edge + "_src"] == "eye":
                    r[e].append(err)
            if b["concurrent"] is not None:
                pc = arm == "INLINE" or any(ov(p, s) >= 0.2 for s in ls)
                k = "tp" if b["concurrent"] and pc else "fn" if b["concurrent"] else "fp" if pc else "tn"
                r[k] += 1
                if b["on_src"] in HUMAN and b["off_src"] in HUMAN:  # label rests on human edges only
                    r["h" + k] = r.get("h" + k, 0) + 1

print("songs:", ", ".join(songs))
for arm in sorted(rows, key=lambda a: (a.startswith("P1"), a)):
    if "--core" in sys.argv and ":" in arm:
        continue
    r = rows[arm]
    print(f"\n{arm}  ({len(r['songs'])} songs, {r['n']} spans, untimed {r['untimed']})")
    print("  onset  human:", stats(r["on_h"]))
    print("  offset human:", stats(r["off_h"]))
    for k in ("on_conc", "on_solo", "on_unk"):
        print(f"    {k}:", stats(r.get(k, [])))
    print("  onset  eye  :", stats(r["on_e"]), "| offset eye:", stats(r["off_e"]))
    print(f"  concurrency: hit {r['tp']}  missed {r['fn']}  false {r['fp']}  correct-solo {r['tn']}")
    print(f"  concurrency, human-edge labels only: hit {r.get('htp', 0)}  missed {r.get('hfn', 0)}  "
          f"false {r.get('hfp', 0)}  correct-solo {r.get('htn', 0)}")
    if "--by-song" in sys.argv:
        for s, e in sorted(r["by_song"].items()):
            print(f"    {s:12} onset human {stats(e)}")
print()
for arm, e in lead.items():
    print(f"lead onset {arm}:", stats([x for _, x in e]))
for s in songs:
    a = [x for so, x in lead["P0"] if so == s]
    b = [x for so, x in lead["P2"] if so == s]
    c = [x for so, x in lead["P2s"] if so == s] or [float("nan")]
    if a and b:
        print(f"  {s:12} lead MAE P0 {st.mean(a):.3f} -> P2 {st.mean(b):.3f} / P2s {st.mean(c):.3f}  "
              f"median {st.median(a):.3f} -> {st.median(b):.3f} / {st.median(c):.3f}  n={len(b)}")
