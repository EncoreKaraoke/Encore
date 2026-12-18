# Round-2 (E4) scripts for overlapping-vocals.md

These scripts produced §5.5 of [overlapping-vocals.md](../overlapping-vocals.md) and
[overlapping-vocals-truth.json](../overlapping-vocals-truth.json). They are research code, not part of the worker. They
read a data folder (`OV_DATA`, default `.`, mounted as `/data` inside the worker image). That folder holds the Jam-ALT
and JamendoLyrics files, the songs' audio and the stems, none of which are in the repo.

| Script | Step |
|---|---|
| `build_truth.py` | Match Jam-ALT's parenthesised tokens to the JamendoLyrics word annotations (`truth/<song>.auto.json`) |
| `final_truth.py` | Merge that with Jam-ALT line edges, the bench captions and the hand-read (`eye`) marks into `truth/<song>.json` |
| `truth_export.py` | Write the committed truth file: timings, edge sources and song ids only |
| `check_truth.py` | Recompute every `concurrent` label from the committed file and count human-edge labels |
| `prep_e4.py` | Demucs vocals and every karaoke model's stems per song (worker image) |
| `e4_score.py` | Decode every arm with the worker's aligner and write `results/e4-<song>.json` (worker image) |
| `e4_sum.py` | The §5.5 timing, concurrency and lead tables (`--core`, `--by-song`) |
| `e4_det.py`, `e4_kara.py` | Karaoke-model detection rows and the karaoke table |

The check that needs only the repo:

```sh
python3 -I docs/research/overlapping-vocals-scripts/check_truth.py docs/research/overlapping-vocals-truth.json
```
