"""E4 (round 2): score every arm on the round-2 truth (/data/truth/<song>.json) on the production path.

Inputs per song: Demucs vocals (/data/e4/<song>/demucs), each karaoke model's backing stem (/data/e4/<song>/<model>).
Text: Jam-ALT lines (background vocals in parentheses) or, for tfr-mayday, the bench caption lines.
Arms (background spans; lead onsets):
  P0      today: one monotone path over the whole lines, backing words inside it; a span = its words' times
  P2      proposed: lead path (lines with the parentheses removed) + one backing-voice path over the SAME vocals
          emissions, each monotone (as round 1, no <star>)
  P2s     P2 with the worker's <star> column on the backing path (ml.starred + generate(stars=True))
  INLINE  the proposal's rule for bracket-only backing: shown untimed inside its parent, i.e. the span is the
          parent lead line's span (P2 lead path; a whole-line backing takes the previous lead line)
  P1:<m>  the backing-voice path on karaoke model <m>'s backing stem (lead from P2)
Writes /data/results/e4-<song>.json (per-span predictions) and prints a summary. Emissions cached as .pkl.
Usage: SONGS=a,b python e4_score.py
"""
import glob
import json
import os
import pickle
import re
import time

import ovlib
from encore_worker.adapters import ml
from encore_worker.domain.lyrics import generate as gen

al = ml.build_aligner(device="cpu")
SLUGS = {"tom-orlando": "Tom_Orlando_-_The_One__feat._Tina_G_", "ridgway": "Ridgway_-_Fire_Inside",
         "wordsmith": "Wordsmith_-_The_Statement", "hila": "HILA_-_Give_Me_the_Same",
         "color-out": "Color_Out_-_Falling_Star", "rxbyn": "Rxbyn_-_Bad_Side"}


def emis(path, cache):
    if os.path.exists(cache):
        return pickle.load(open(cache, "rb")), 0.0
    t0 = time.time()
    em = al.emissions(path, "en")
    dt = time.time() - t0
    pickle.dump(em, open(cache, "wb"))
    return em, dt


def dec(texts, em, stars=False):
    if not texts:
        return []
    e = ml.starred(em) if stars else em
    res = gen.generate(texts, e, decoder=ml.forced_align_decoder, stars=stars)
    by = {l.index: l for l in res.lines}
    return [by.get(i) for i in range(len(texts))]


def windowed(text, em, lo, hi):
    """One text decoded alone, with <star>, inside [lo, hi] s of `em`."""
    import dataclasses

    f = em.frame_sec
    a, b = max(0, int(lo / f)), min(em.log_probs.shape[0], int(hi / f))
    if b - a < 5:
        return None
    sub = dataclasses.replace(em, log_probs=em.log_probs[a:b])
    l = dec([text], sub, stars=True)[0]
    return None if l is None else (l.start + a * f, l.end + a * f)


WIN = 2.0  # H arms: +-2 s around where today's single path put the span (set before scoring; not tuned)


def span(l):
    return None if l is None else (l.start, l.end)


def tok_groups(text):
    """Whitespace tokens of a line and the background group each belongs to (None = lead)."""
    out, g, depth = [], -1, 0
    for t in text.split():
        opened = t.startswith("(")
        if opened:
            g += 1
            depth = 1
        out.append((t, g if depth else None))
        if t.endswith(")") or ")" in t:
            depth = 0
    return out


def strip_bg(text):
    return re.sub(r"\s+", " ", re.sub(r"\([^)]*\)", " ", text)).strip()


def has_alpha(s):
    return any(c.isalpha() for c in s)


def main():
    songs = [s for s in os.environ.get("SONGS", "").split(",") if s]
    for song in songs:
        T = json.load(open(f"/data/truth/{song}.json"))
        if song == "tfr-mayday":
            texts = [l["text"] for l in json.load(open("/data/bench/tfr-mayday/truth-lines.json"))["lines"]]
        else:
            texts = [l["text"].strip().replace("\n", " ") for l in json.load(open(f"/data/jalt/al/{SLUGS[song]}.json"))["lines"]]
        vocals = glob.glob(f"/data/e4/{song}/demucs/*/*/vocals.wav")[0]
        em_v, t_em = emis(vocals, f"/data/e4/{song}/em_vocals.pkl")
        # P0: one path over whole lines
        p0 = dec(texts, em_v)
        p0_bg, p0_lead = {}, {}
        for i, (text, ln) in enumerate(zip(texts, p0)):
            if ln is None:
                continue
            tg = [x for x in tok_groups(text) if has_alpha(x[0])]
            ws = list(ln.words)
            if len(ws) != len(tg):
                print("WARN word map", song, i, len(ws), len(tg), flush=True)
                continue
            lead_w = [w for w, (_, g) in zip(ws, tg) if g is None]
            if lead_w:
                p0_lead[i] = (lead_w[0].start, lead_w[-1].end)
            for k in sorted({g for _, g in tg if g is not None}):
                gw = [w for w, (_, g) in zip(ws, tg) if g == k]
                p0_bg[f"L{i}.{k}"] = (gw[0].start, gw[-1].end)
        if song == "tfr-mayday":
            p0_bg = {f"L{i}.0": span(ln) for i, ln in enumerate(p0) if texts[i].startswith("(")}
            p0_lead = {i: span(ln) for i, ln in enumerate(p0) if not texts[i].startswith("(") and ln}
        # P2 lead path
        if song == "tfr-mayday":
            lead_idx = [i for i, t in enumerate(texts) if not t.startswith("(")]
            lead_txt = [texts[i] for i in lead_idx]
        else:
            lead_idx = [i for i, t in enumerate(texts) if has_alpha(strip_bg(t))]
            lead_txt = [strip_bg(texts[i]) for i in lead_idx]
        t0 = time.time()
        p2l = {i: span(l) for i, l in zip(lead_idx, dec(lead_txt, em_v))}
        t_lead = time.time() - t0
        bg_ids = [b["id"] for b in T["bg"]]

        def bg_text(sid):
            i, k = (int(x) for x in sid[1:].split("."))
            if song == "tfr-mayday":
                return texts[i]
            return re.findall(r"\(([^)]*)\)", texts[i])[k]

        bg_txt = [bg_text(s) for s in bg_ids]
        arms = {}
        t0 = time.time()
        arms["P2"] = dict(zip(bg_ids, map(span, dec(bg_txt, em_v))))
        t_bg = time.time() - t0
        arms["P2s"] = dict(zip(bg_ids, map(span, dec(bg_txt, em_v, stars=True))))
        arms["P0"] = {s: p0_bg.get(s) for s in bg_ids}
        inl = {}
        for s in bg_ids:
            i = int(s[1:].split(".")[0])
            par = i if i in p2l else max((j for j in p2l if j < i), default=None)
            inl[s] = p2l.get(par) if par is not None else None
        arms["INLINE"] = inl
        anchor = {s: arms["P0"][s] for s in bg_ids}

        def h_arm(em):
            return {s: (windowed(t, em, anchor[s][0] - WIN, anchor[s][1] + WIN) if anchor[s] else None)
                    for s, t in zip(bg_ids, bg_txt)}

        arms["H0"] = h_arm(em_v)
        p2sl = {i: span(l) for i, l in zip(lead_idx, dec(lead_txt, em_v, stars=True))}
        sep_t = {}
        for d in sorted(glob.glob(f"/data/e4/{song}/*/")):
            model = os.path.basename(d.rstrip("/"))
            if model == "demucs":
                continue
            wavs = glob.glob(f"{d}*.wav")
            if len(wavs) < 2:
                continue
            # backing = the quieter of the two stems (the karaoke models' non-lead output on a vocals input)
            lv = {w: float(ovlib.db_env(*ovlib.load_mono(w)).mean()) for w in wavs}
            back = min(lv, key=lv.get)
            em_b, _ = emis(back, f"{d}em_back.pkl")
            arms[f"P1:{model}"] = dict(zip(bg_ids, map(span, dec(bg_txt, em_b))))
            arms[f"H1:{model}"] = h_arm(em_b)
            sep_t[model] = os.path.basename(back)
        out = {"song": song, "dur": em_v.log_probs.shape[0] * em_v.frame_sec,
               "timing": {"emissions_vocals": t_em, "lead_path": t_lead, "bg_path": t_bg}, "backing_stem": sep_t,
               "p0_lead": {str(k): v for k, v in p0_lead.items()}, "p2_lead": {str(k): v for k, v in p2l.items()},
               "p2s_lead": {str(k): v for k, v in p2sl.items()},
               "arms": arms}
        json.dump(out, open(f"/data/results/e4-{song}.json", "w"))
        print(song, "arms", list(arms), flush=True)


main()
