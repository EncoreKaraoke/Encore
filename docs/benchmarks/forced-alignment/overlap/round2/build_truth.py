"""Build round-2 truth for the Jamendo songs from human annotations; list what still needs marking by eye.

Per Jam-ALT line (human-corrected line timings; background vocals in parentheses):
  lead span   = first..last lead word, timed by JamendoLyrics' human word annotations
  bg spans    = each "( ... )" group:
                - whole line in parentheses -> Jam-ALT's own line start/end         (src "jamalt-line")
                - else its words matched in JamendoLyrics' words -> their times     (src "jamendo-words")
                - else left for hand marking from the spectrogram views             (src "todo")
Token matching: difflib over lowercased, punctuation-stripped tokens of the whole song.
Writes /data/truth/<song>.auto.json. Hand marks live in /data/truth/<song>.hand.json ({"L<i>.<k>": [on, off]}).
Usage: python3 -I build_truth.py <song>...
"""
import csv
import difflib
import json
import os
import re
import sys

D = os.environ.get("OV_DATA", ".")
SLUG = {
    "tom-orlando": "Tom_Orlando_-_The_One__feat._Tina_G_",
    "ridgway": "Ridgway_-_Fire_Inside",
    "wordsmith": "Wordsmith_-_The_Statement",
    "hila": "HILA_-_Give_Me_the_Same",
    "color-out": "Color_Out_-_Falling_Star",
    "rxbyn": "Rxbyn_-_Bad_Side",
}


def norm(w):
    return re.sub(r"[^\w']", "", w.lower().replace("’", "'")).strip("'")


def split_line(text):
    """[(token, bg_group or None)] for one Jam-ALT line; hyphenated tokens split (Ooh-ooh -> ooh ooh)."""
    out, g, depth = [], -1, 0
    for part in re.findall(r"\(|\)|[^\s()]+", text):
        if part == "(":
            depth, g = 1, g + 1
            continue
        if part == ")":
            depth = 0
            continue
        for sub in part.split("-"):
            if norm(sub):
                out.append((norm(sub), g if depth else None))
    return out


def build(song):
    slug = SLUG[song]
    lines = json.load(open(f"{D}/jalt/al/{slug}.json"))["lines"]
    rows = list(csv.DictReader(open(f"{D}/jamendo/words/{slug}.csv")))
    jt = open(f"{D}/jamendo/lyrics/{slug}.txt", encoding="utf-8").read().split()
    jw = []  # (token, start, end) with hyphen splits sharing the word's time
    for r, t in zip(rows, jt):
        subs = [norm(s) for s in t.split("-") if norm(s)]
        for s in subs:
            jw.append((s, float(r["word_start"]), float(r["word_end"])))
    toks = []  # (line, group, token)
    for i, l in enumerate(lines):
        for tok, g in split_line(l["text"]):
            toks.append((i, g, tok))
    sm = difflib.SequenceMatcher(None, [t[2] for t in toks], [w[0] for w in jw], autojunk=False)
    m = {}
    for blk in sm.get_matching_blocks():
        for k in range(blk.size):
            m[blk.a + k] = jw[blk.b + k]
    res = []
    for i, l in enumerate(lines):
        mine = [(n, t) for n, t in enumerate(toks) if t[0] == i]
        lead = [m[n] for n, t in mine if t[1] is None and n in m]
        whole_bg = all(t[1] is not None for _, t in mine) and mine
        ent = {"line": i, "jamalt": [l["start"], l["end"]],
               "lead": [lead[0][1], lead[-1][2]] if lead else None,
               "lead_matched": f"{len(lead)}/{sum(1 for _, t in mine if t[1] is None)}", "bg": []}
        groups = sorted({t[1] for _, t in mine if t[1] is not None})
        for g in groups:
            gt = [(n, t) for n, t in mine if t[1] == g]
            hit = [m[n] for n, _ in gt if n in m]
            if whole_bg and len(groups) == 1:
                sp, src = [l["start"], l["end"]], "jamalt-line"
            elif len(hit) == len(gt):
                sp, src = [hit[0][1], hit[-1][2]], "jamendo-words"
            else:
                sp, src = None, "todo"
            ent["bg"].append({"k": g, "n_words": len(gt), "span": sp, "src": src})
        res.append(ent)
    os.makedirs(f"{D}/truth", exist_ok=True)
    json.dump({"song": song, "slug": slug, "lines": res}, open(f"{D}/truth/{song}.auto.json", "w"), indent=1)
    cnt = {}
    for e in res:
        for b in e["bg"]:
            cnt[b["src"]] = cnt.get(b["src"], 0) + 1
    unl = sum(1 for e in res if e["lead"] is None and any(t[1] is None for t in toks if t[0] == e["line"]))
    print(song, cnt, "lead lines unmatched:", unl, "jamendo tokens matched:", len(m), "/", len(jw))


for s in sys.argv[1:]:
    build(s)
