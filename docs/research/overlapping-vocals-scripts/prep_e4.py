"""E4 prep: production stems for the round-2 songs, then every karaoke model on each song's Demucs vocals.

Usage: SONGS=a,b MODELS=m1,m2 python prep_e4.py demucs|sep
  demucs: decode the mix (decode_argv, as production) and run htdemucs -> /data/e4/<song>/demucs/...
  sep:    each MODELS entry on the Demucs vocals -> /data/e4/<song>/<model>/ ; one row per run in
          /data/results/e4-sep.jsonl (seconds, cores). Skips work already on disk.
"""
import glob
import json
import os
import subprocess
import sys
import time

import ovlib
from encore_worker.adapters.separate import build_separator, decode_argv

J = "/data/jamendo/mp3"
SRC = {
    "tfr-mayday": "/data/mayday/mix.wav",
    "tom-orlando": f"{J}/Tom_Orlando_-_The_One__feat._Tina_G_.mp3",
    "ridgway": f"{J}/Ridgway_-_Fire_Inside.mp3",
    "wordsmith": f"{J}/Wordsmith_-_The_Statement.mp3",
    "hila": f"{J}/HILA_-_Give_Me_the_Same.mp3",
    "color-out": f"{J}/Color_Out_-_Falling_Star.mp3",
    "rxbyn": f"{J}/Rxbyn_-_Bad_Side.mp3",
}


def vocals_of(song):
    hits = glob.glob(f"/data/e4/{song}/demucs/*/*/vocals.wav")
    return hits[0] if hits else None


phase = sys.argv[1]
songs = [s for s in os.environ.get("SONGS", ",".join(SRC)).split(",") if s]
for song in songs:
    d = f"/data/e4/{song}"
    os.makedirs(d, exist_ok=True)
    if phase == "demucs":
        if vocals_of(song):
            continue
        wav = f"{d}/mix.wav"
        if not os.path.exists(wav):
            subprocess.run(decode_argv(SRC[song], wav), check=True)
        t0 = time.time()
        build_separator("torch", model="htdemucs", mlx_bin="", ffmpeg_bin="ffmpeg").separate(wav, f"{d}/demucs")
        print(song, "demucs", round(time.time() - t0, 1), flush=True)
        continue
    v = vocals_of(song)
    for model in [m for m in os.environ["MODELS"].split(",") if m]:
        out = f"{d}/{model}"
        if os.path.isdir(out) and len(glob.glob(f"{out}/*.wav")) >= 2:
            continue
        stems, dt = ovlib.separate(model, v, out)
        row = {"song": song, "model": model, "sec": round(dt, 1), "cpus": os.environ.get("OMP_NUM_THREADS"),
               "stems": {k: os.path.basename(p) for k, p in stems.items()}}
        with open("/data/results/e4-sep.jsonl", "a") as f:
            f.write(json.dumps(row) + "\n")
        print(json.dumps(row), flush=True)
