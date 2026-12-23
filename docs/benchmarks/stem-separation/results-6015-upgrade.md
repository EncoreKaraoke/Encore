# Mel-Band Kim as the background upgrade, end to end on CPU (#6015)

**No NVIDIA card was reachable**, so this is the CPU run, and the CUDA reading is deferred to a box that has
one. Nothing here says what Kim costs on a GPU.

One core and one worker from this branch's images, the worker held to 8 CPUs and 16 GiB (`--cpus=8 -m 16g`,
aarch64 Linux, torch on CPU, audio-separator 0.45.0, concurrency 2 by auto). Each run starts from a fresh
database and model dir, so the pinned checkpoint is placed again. The media are the three benchmark songs'
`reference-mix.wav`, which the artist's stems are the exact ground truth of, plus a 90 s warm-up cut of
MAYDAY. They are picked in turn, each the moment the one before is ready. So every pick after the first lands
while an earlier song's upgrade runs. The profile is the new default: htdemucs first,
`melband`/`melband-kim-vocal-2` as the upgrade, `upgrade` on. Host load at the picks was 6 to 31.

## Stems: what the upgrade swaps in

The published stems copied out of core, first pass and after the upgrade, scored against the artist's stems
(SI-SDR, dB). They come from the run before the fix below, which changes only how many demucs workers a
first pass gets, not its output:

| song | htdemucs inst | Kim inst | Δ | htdemucs vocals | Kim vocals | Δ |
| --- | --- | --- | --- | --- | --- | --- |
| Chosen | 13.04 | 11.60 | **−1.44** | 4.92 | 3.79 | **−1.13** |
| Fly Away | 14.80 | 17.44 | +2.64 | 7.69 | 10.52 | +2.83 |
| MAYDAY | 17.18 | 19.44 | +2.26 | 8.03 | 10.29 | +2.26 |
| **median** | **14.80** | **17.44** | **+2.64** | **7.69** | **10.29** | **+2.26** |

- **The shipped path matches the bench to the hundredth** (`results-cpu-3songs.md`: htdemucs 13.04 / 14.80 /
  17.18, Kim 11.60 / 17.44 / 19.44). The median instrumental is 17.44 dB, over #6015's 17 dB bar.
- **Every stem is finite, the input's exact length, and between −16.0 and −26.8 dBFS RMS.** Every song was
  ready on htdemucs first, and every upgrade landed as `melband`/`melband-kim-vocal-2`.
- **Chosen gets worse.** Both RoFormers lose on it in the bench too (roformer 11.94). The upgrade is ranked by
  model, not measured per song, so Chosen's swap is a regression Encore cannot see without ground truth.

## Picks are not slowed by an upgrade

Pick-to-ready as a multiple of song length. Runs alternate, upgrade on then off, each on a fresh stack. In
every "on" pick an upgrade was running when the song was picked.

| run | upgrade | Chosen | Fly Away | MAYDAY |
| --- | --- | --- | --- | --- |
| 1 | on | 0.521 | 0.570 | 0.531 |
| 2 | off | 0.519 | 0.518 | 0.519 |
| 3 | on | 0.507 | 0.546 | **1.179** |
| 4 | off | 0.503 | 0.505 | 0.506 |
| 5 | on, sampled | 0.514 | 0.520 | 0.524 |

- **8 of 9 "on" picks are within 13% of "off"**: median 0.524 against 0.512.
- **Run 3's MAYDAY took 2.3× its "off" time**, its alignment slowed as much as its separation, which points
  at CPU contention. It did not come back: run 5 sampled every worker process's CPU every 10 s through all four
  picks, and found no upgrade child running during any pick. Unexplained; host load at that pick was 23.
- **A yield is quick.** The upgrade was sealed `abandoned` within 3 s of the pick, its child killed, and no
  attempt was spent. Upgrades ran only between picks, two at a time on the idle worker, at 3.4-5.1× their
  song's length.

**The bug these runs found.** Before the fix, the first pick after an upgrade started ran htdemucs at twice
its time (Chosen 130 s against 68 s). A 2-slot worker with one upgrade running takes the pick into its free
slot at once, and the worker sized the pick's demucs for two running jobs, one demucs worker instead of two,
for the whole song. The upgrade it counted was already stopping. `Client.running_jobs` now leaves out a job
core has taken back, and run 1 onward is with the fix.

## Lyrics

The upgrade re-separates only. **Every song's `lyricsRef` was unchanged across its upgrade**, so the
alignment a singer sees is still the first pass's.

What a re-align on Kim's vocals would give, as a host's lyrics remake would run it. This is the shipped align
job on each song's first-pass and upgraded vocals, with the benchmark's truth lyrics (`--level run_align
--tfr-audio reference --tfr-vocals`). Lines within ±500 ms of truth:

| song, mode | htdemucs vocals | Kim vocals |
| --- | --- | --- |
| Fly Away, truth | 75/75, 0 gross | 74/75, 0 gross |
| Fly Away, jit | 75/75, 0 gross | **69/75**, 0 gross |
| Fly Away, blind | 75/75, 0 gross | 74/75, 0 gross |
| MAYDAY, truth | 52/52, 0 gross | 52/52, 0 gross |
| MAYDAY, jit | 50/52, 0 gross | 50/52, 0 gross |
| MAYDAY, blind | 41/52, 4 gross | 44/52, 1 gross |
| Chosen, truth | word sync, 26/32, 1 gross | **line sync only**, 34/34 |
| Chosen, jit | word sync, 24/32, 1 gross | **line sync only**, 32/34 |
| Chosen, blind | 20/32, 7 gross | **18/34, 13 gross** |

**A re-align on Kim's vocals is not as good.** It is better on MAYDAY blind, worse on Fly Away jit, and on
Chosen word timing falls back to line sync while blind doubles its gross misses. Chosen's truth is excluded
from accuracy scoring (it leads its audio by about 540 ms), but the fallback and the gross count are not
accuracy readings. The shipped lyrics are untouched. A lyrics remake after an upgrade would run on these
vocals.

## Reproducing

The harness is not committed. It is a core and a worker container from the branch's `docker/*.Dockerfile`, a
driver that picks the songs through `/api/process` and reads each song's job attempts back, the scorer, and the
alignment run above.
