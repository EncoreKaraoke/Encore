# Benchmarks

| folder | what |
| --- | --- |
| [`stem-separation/`](stem-separation/README.md) | separator speed and SDR against the artist's own stems |
| [`forced-alignment/`](forced-alignment/README.md) | lyric timing against human-written truth |
| [`MODEL-SURVEY.md`](MODEL-SURVEY.md), `model-survey/` | every model-driven stage surveyed, and the one-command arms (`bench-models.sh`, `bench-queue.sh`) with their results |
| [`asr-cuda/`](asr-cuda/README.md) | Cohere on an NVIDIA card against whisper base: the VRAM gate and batch the worker's auto-pick waits for |
| `benchmark-songs/` | the three TheFatRat songs: each one's `truth-lines.json` is committed, the audio is fetched |
| `boot-passes/` | how long core's boot passes hold the event loop (`loop-delay.ts`) |

## Fetching the data

The audio and the per-case digests are not in git. They are assets of the
[`bench-data-v1` release](https://github.com/EncoreKaraoke/Encore/releases/tag/bench-data-v1):

```sh
python3 docs/benchmarks/fetch.py            # the 13 stem WAVs, ~637 MB, into benchmark-songs/<song>/
python3 docs/benchmarks/fetch.py --cases    # also forced-alignment/results/*.cases.jsonl (~5 MB download)
python3 docs/benchmarks/fetch.py --check    # verify what is here, download nothing
```

Each file is checked against the sha256 in [`bench-data.json`](bench-data.json), and one already present
and correct is skipped. The songs are TheFatRat's royalty-free releases, used with attribution:
see [`CREDITS.md`](../../CREDITS.md).

A new data file goes into a new release (`bench-data-v2`), with its entry and hash added to the
manifest; an asset already published is never replaced in place.
