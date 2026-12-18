"""Merge auto truth (build_truth.py), Jam-ALT line edges and hand marks into /data/truth/<song>.json.

Edge sources, strongest first:
  jamalt      whole-line background vocal: Jam-ALT's human-corrected line start/end
  jamendo     JamendoLyrics human word annotations
  jamalt-edge an inline group's outer edge where the Jam-ALT line edge sticks out past the lead by > 0.25 s
              (leading group -> onset, trailing group -> offset)
  captions    tfr-mayday's authored caption lines (the bench truth)
  eye         read off the spectrogram views by hand (approximate; reported separately)
Lead lines: onset = Jam-ALT line start (lines that do not open with a background group); span end = last
matched Jamendo lead word, else the line end.
concurrent = both edges known and the span overlaps some lead span by >= 0.2 s.
Usage: python3 -I final_truth.py <song>...   (tfr-mayday is built from the bench caption truth)
"""
import json
import os
import re
import sys

D = os.environ.get("OV_DATA", ".")
VOCABLE = {"ooh", "oh", "ah", "mm", "mmm", "la", "uh", "whoa", "na"}


def groups(text):
    return [g for g in re.findall(r"\(([^)]*)\)", text)]


def toks(s):
    return [w for w in re.sub(r"[^\w'\s-]", " ", s.lower()).replace("-", " ").split() if w]


def jam(song):
    a = json.load(open(f"{D}/truth/{song}.auto.json"))
    lines = json.load(open(f"{D}/jalt/al/{a['slug']}.json"))["lines"]
    hand_p = f"{D}/truth/{song}.hand.json"
    hand = json.load(open(hand_p)) if os.path.exists(hand_p) else {}
    leads, bgs = [], []
    for e in a["lines"]:
        i, text = e["line"], lines[e["line"]]["text"].strip()
        lead_text = re.sub(r"\([^)]*\)", " ", text)
        has_lead = bool(toks(lead_text))
        opens_bg = text.startswith("(")
        lead_on = e["lead"][0] if e["lead"] else (e["jamalt"][0] if not opens_bg else None)
        lead_off = e["lead"][1] if e["lead"] else (e["jamalt"][1] if not text.endswith(")") else None)
        if has_lead:
            leads.append({"line": i, "onset": e["jamalt"][0] if not opens_bg else lead_on,
                          "onset_src": "jamalt" if not opens_bg else "jamendo",
                          "span": [lead_on, lead_off] if lead_on is not None and lead_off is not None else None})
        gs = groups(text)
        for b in e["bg"]:
            k = b["k"]
            sid = f"L{i}.{k}"
            h = hand.get(sid, {})
            on = off = None
            on_src = off_src = None
            if b["src"] == "jamalt-line":
                on, off, on_src, off_src = b["span"][0], b["span"][1], "jamalt", "jamalt"
            elif b["src"] == "jamendo-words" and not h.get("drop_auto"):
                on, off, on_src, off_src = b["span"][0], b["span"][1], "jamendo", "jamendo"
            if on is None and k == 0 and opens_bg and lead_on is not None and e["jamalt"][0] < lead_on - 0.25:
                on, on_src = e["jamalt"][0], "jamalt-edge"
            if off is None and k == len(gs) - 1 and text.endswith(")") and lead_off is not None \
                    and e["jamalt"][1] > lead_off + 0.25:
                off, off_src = e["jamalt"][1], "jamalt-edge"
            if on is None and "on_eye" in h:
                on, on_src = h["on_eye"], "eye"
            if off is None and "off_eye" in h:
                off, off_src = h["off_eye"], "eye"
            tk = toks(gs[k]) if k < len(gs) else []
            bgs.append({"id": sid, "line": i, "k": k, "kind": "vocable" if tk and set(tk) <= VOCABLE else "words",
                        "on": on, "on_src": on_src, "off": off, "off_src": off_src})
    return {"song": song, "source": f"JamendoLyrics / Jam-ALT {a['slug']}", "leads": leads, "bg": bgs}


def mayday():
    lines = json.load(open(f"{D}/bench/tfr-mayday/truth-lines.json"))["lines"]
    leads, bgs = [], []
    for i, l in enumerate(lines):
        if l["text"].startswith("("):
            bgs.append({"id": f"L{i}.0", "line": i, "k": 0, "kind": "words", "on": l["start"], "on_src": "captions",
                        "off": l["end"], "off_src": "captions"})
        else:
            leads.append({"line": i, "onset": l["start"], "onset_src": "captions", "span": [l["start"], l["end"]]})
    return {"song": "tfr-mayday", "source": "bench tfr-mayday truth-lines.json (authored captions)", "leads": leads,
            "bg": bgs}


for song in sys.argv[1:]:
    t = mayday() if song == "tfr-mayday" else jam(song)
    spans = [l["span"] for l in t["leads"] if l["span"]]
    for b in t["bg"]:
        if b["on"] is None or b["off"] is None:
            b["concurrent"] = None
        else:
            b["concurrent"] = any(min(b["off"], s[1]) - max(b["on"], s[0]) >= 0.2 for s in spans)
    json.dump(t, open(f"{D}/truth/{song}.json", "w"), indent=1)
    src = {}
    for b in t["bg"]:
        for e in ("on_src", "off_src"):
            src[b[e]] = src.get(b[e], 0) + 1
    conc = sum(1 for b in t["bg"] if b["concurrent"])
    print(song, "bg", len(t["bg"]), "concurrent", conc, "unknown", sum(b["concurrent"] is None for b in t["bg"]),
          "edges", src, "leads", len(t["leads"]))
