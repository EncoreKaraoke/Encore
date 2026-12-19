# Round-2 provenance scripts

These scripts built the overlapping-vocals truth ([`../truth.json`](../truth.json)) and the round-2 arms behind §5.5
of [overlapping-vocals.md](../../../../research/overlapping-vocals.md). They are research code, kept so the truth can be
rebuilt. Scoring is now [`overlap.py`](../../scripts/overlap.py) and decoding
[`overlap_decode.py`](../../scripts/overlap_decode.py). They read a data folder (`OV_DATA`, default `.`, mounted as
`/data` inside the worker image) that holds the Jam-ALT and JamendoLyrics files, the songs' audio and the stems, none
of which are in the repo.

| Script | Step |
|---|---|
| `build_truth.py` | Match Jam-ALT's parenthesised tokens to the JamendoLyrics word annotations (`truth/<song>.auto.json`) |
| `final_truth.py` | Merge that with Jam-ALT line edges, the bench captions and the hand-read (`eye`) marks into `truth/<song>.json` |
| `truth_export.py` | Write the committed truth file: timings, edge sources and song ids only |
| `prep_e4.py` | Demucs vocals and every karaoke model's stems per song (worker image) |
| `e4_score.py` | Decode every arm, karaoke arms included, and write `results/e4-<song>.json` (worker image) |
| `e4_det.py`, `e4_kara.py` | Karaoke-model detection rows and the karaoke table |

The committed predictions in `../../results/overlap-round2/` are `e4_score.py`'s output in `overlap.py`'s format.
Re-score them with the repo alone:

```sh
python3 docs/benchmarks/forced-alignment/scripts/overlap.py \
    --truth docs/benchmarks/forced-alignment/overlap/truth.json \
    --pred docs/benchmarks/forced-alignment/results/overlap-round2
```
