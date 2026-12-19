"""Export the round-2 truth for the repo: timings, edge sources and song ids only (no lyric text, no audio).

python3 -I truth_export.py <out.json>
"""
import json
import os
import sys

D = os.environ.get("OV_DATA", ".")
SONGS = ["tfr-mayday", "tom-orlando", "ridgway", "wordsmith", "hila", "color-out", "rxbyn"]
IDS = {
    "tfr-mayday": "Encore bench tfr-mayday (truth-lines.json line index)",
    "tom-orlando": "JamendoLyrics / Jam-ALT Tom_Orlando_-_The_One__feat._Tina_G_",
    "ridgway": "JamendoLyrics / Jam-ALT Ridgway_-_Fire_Inside",
    "wordsmith": "JamendoLyrics / Jam-ALT Wordsmith_-_The_Statement",
    "hila": "JamendoLyrics / Jam-ALT HILA_-_Give_Me_the_Same",
    "color-out": "JamendoLyrics / Jam-ALT Color_Out_-_Falling_Star",
    "rxbyn": "JamendoLyrics / Jam-ALT Rxbyn_-_Bad_Side",
}


def r(x):
    return None if x is None else round(x, 2)


out = {
    "doc": "Round-2 truth for docs/research/overlapping-vocals.md. Backing spans are the parenthesised groups of "
           "each Jam-ALT line (line index, group k), or the bracketed caption lines of tfr-mayday. Edge sources: "
           "jamalt = Jam-ALT human-corrected line timing of a whole-line backing vocal; jamendo = JamendoLyrics "
           "human word annotations; jamalt-edge = the Jam-ALT line edge where it extends past the lead by > 0.25 s; "
           "captions = authored captions; eye = read by hand off mid/side spectrograms of the separated vocals "
           "(approximate); null = not marked. leads: onset (scored for lead timing) and span = [lead onset, last "
           "matched JamendoLyrics lead word end, else the Jam-ALT line end]; both human. concurrent = both "
           "backing edges known and the backing span overlaps some lead span by >= 0.2 s; it is recomputable "
           "from this file. Scripts: overlapping-vocals-scripts/.",
    "songs": {},
}
for s in SONGS:
    t = json.load(open(f"{D}/truth/{s}.json"))
    out["songs"][s] = {
        "id": IDS[s],
        "leads": [{"line": l["line"], "onset": r(l["onset"]), "onset_src": l["onset_src"],
                   "span": [r(x) for x in l["span"]] if l["span"] else None} for l in t["leads"]],
        "backing": [{"line": b["line"], "k": b["k"], "kind": b["kind"], "on": r(b["on"]), "on_src": b["on_src"],
                     "off": r(b["off"]), "off_src": b["off_src"], "concurrent": b["concurrent"]} for b in t["bg"]],
    }
json.dump(out, open(sys.argv[1], "w"), indent=1)
print("wrote", sys.argv[1])
