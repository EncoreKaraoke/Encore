# Forced-alignment benchmarks

How accurately the worker places lyrics on a recording, measured against timings a **human** wrote or
measured for that exact recording.

The worker's own `TimingReport` (`domain/lyrics/measure.py`) only checks self-consistency: coverage,
overshoot, words out of order. That catches a broken alignment. It cannot tell a correct alignment from one
that is uniformly 800 ms late, because nothing in it knows where the words really are. Ground truth closes
that gap.

The full measurement history, wave by wave, is in [`LOG.md`](LOG.md). The worker's code cites its sections
by title for the number behind each constant.

## Method

**Ground truth, three kinds.** Every truth file is `truth-lines.json` (plus `truth-words.json` where words
exist) per song.

| source | songs | what it gives | script |
| --- | --- | --- | --- |
| Authored YouTube captions (`--write-subs`, never auto-generated) | 9 + the 3 `tfr-*` songs in `../benchmark-songs/` | line onsets | `scripts/truth.py` |
| [JamendoLyrics](https://github.com/f90/jamendolyrics) | 20 English | MEASURED line **and word** onsets | `scripts/jamendo.py` |
| [AMLL TTML DB](https://github.com/amll-dev/amll-ttml-db) | 7 zh / ja / ko | line and syllable onsets | `scripts/amll.py` |

Captions are authored, not ASR, on purpose: scoring an aligner against another model's output measures
agreement between two models, not correctness. `truth.py` refuses a song that has no authored track.

**The corpus's own truth is measured too.** `scripts/truth_displacement.py` measures how far each truth sheet
sits from its own audio and writes `corpus-truth.json`. Four English songs whose sheet cannot score an
aligner (`believer`, `bad-guy`, `tfr-chosen`, which lead their audio by more than 250 ms, and `numb`, whose
vocals never go quiet enough to measure) stay in the corpus but leave accuracy scoring, so the pooled numbers
are read over **28 songs**. Each results file names them and why in `meta.accuracy_excluded`.

**A sheet timed on another master is re-clocked, not dropped.** `scripts/reclock.py` fits an offset and a scale
from the vocal stem alone (no decode) and records the map in the song's `source.json`. rap-god's LRCLIB sheet
runs 0.23% fast against its upload (LOG.md, "rap-god: a sheet on another clock"). Its map is committed in
`reclocks.json`: after a fresh truth build, `reclock.py rap-god --apply` writes it, so every host scores the
same truth.

**The harness drives the shipped code.** `scripts/e2e.py` runs the worker's own alignment over the corpus:

- `--level generate`: the raw global decode alone, to tell a decoder change from a repair-ladder change.
- `--level time_text`: the shipped `AlignStepsImpl.time_text`, with every repair, gate and grade.
- `--level run_align`: the whole job, including the LINE_SYNC fallback rung a room actually sees.

It runs on a vocals stem separated from each song's mix, with real durations and the worker `Config` read
from the environment, so an `ENCORE_ALIGN_*` setting reaches the shipped code and is recorded in the run.

**Claim noise.** A song is aligned under many claim modes (`--modes`): the true timings, jittered (σ 0.3 s),
offset (±0.5-5 s), tempo-scaled, partial (`drop20`/`drop50`), with an extra verse, section headers or a
credit line, with no timings (`blind`), and with another song's text (`wrongtext`, which must be refused).

**Metrics.** Lines pair by identity, never by text. Per line: published start minus truth start; `gross` is
more than 2 s off; `pm500` / `pm1000` are within ±500 ms / ±1 s; `high_bad` is a line graded `high` that is
more than 0.5 s off. Per word (Jamendo): within ±100/±250/±300 ms, AAE and PCO@0.3. For `wrongtext`, the pass
rate: how many wrong texts published.

## Current numbers

The last corpus sweep (HuBERT-Large, the shipped default; Apple-silicon `mps`; 2026-10-19). Rows:
`results/w10-{time_text,run_align}.json`, `results/w10-lines-run_align.json`.

| reading (28 scored songs) | `time_text` | `run_align` |
| --- | --- | --- |
| lines within ±500 ms, true timings | **97.31%** | **97.27%** |
| gross lines, every right-text mode (12) | 0 | 0 |
| `high` lines more than 0.5 s off | 0 | 0 |
| songs with zero gross lines | 28/28 | 28/28 |
| wrong texts published | 0/320 | 0/320 |

Jamendo words: **85.54%** within ±100 ms, **97.23%** within ±300 ms, AAE **70.6 ms**. The LINE_SYNC rung
places **100%** of lines at band 0 over the 28 songs.

Non-Latin lane, `run_align`, 7 songs (`results/w10-lane-{zh,ja,ko}-run_align.json`):

| language | published | within ±500 ms | gross | syllables within ±300 ms | wrong texts published |
| --- | --- | --- | --- | --- | --- |
| zh (4 songs) | word documents | 98.98% | 0 | 95.90% | 0 of 12 |
| ja (2 songs) | word documents | 89.66% | 0 | 82.03% | 0 of 6 |
| ko (1 song) | line-synced | 100.00% | 0 | n/a | 0 of 3 |

Known limits: 2 of ja's 65 `high` lines are more than 0.5 s off; ko has no calibration row
for its model yet, so it publishes lines, not words. Both are in `LOG.md`, "W10: the close-out sweep, and the
lane at the rung a room sees".

### CPU baseline, partial (22/28)

The first sweep on CPU (#6012): main `ef8d92f61`, `run_align`, `--modes all,wrongtext+ownclock`, HuBERT-Large,
Linux aarch64 on 16 cores, `results/cpu22-run_align.json`. It covers the 20 Jamendo songs plus tfr-flyaway and
tfr-mayday; the 6 scored caption songs were not on the measuring host, so the w10 column is w10 pooled over the
same 22 songs. Every stem here is htdemucs on CPU, separated on that host, so a gap mixes device and stems.

| reading (22 scored songs) | CPU | w10 `mps`, same 22 |
| --- | --- | --- |
| `truth` lines within ±500 ms | **97.68%** (970/993) | 98.29% (977/994) |
| gross lines, every right-text mode (12) | 0 | 0 |
| wrong texts published (`wrongtext`, `wrongtext+ownclock`) | 0/220, 0/220 | 0/220, 0/220 |
| `blind` lines within ±500 ms | **90.63%** (900/993) | 90.64% (901/994) |
| `blind` gross lines | 30 | 31 |
| `blind` Jamendo published-word mean error | 228.7 ms | 253.6 ms |

`gates/w8.yaml` rejects the run, but only on its 28-song pool: the song, line and case counts (28, 32, 1504,
320) and the per-song comparisons, which refuse a different pool. Two accuracy gates fail as well:
`truth` Jamendo word AAE 71.1 ms against 70.6 and 5378 words aligned against 5373. In `blind`, most of the
worst lines come after an instrumental break of 5 s or more and are published 5-29 s early, against the
previous line. A few repeated or vocalise lines land on another repeat instead.

### Lead words kept inside their lines, partial (22/28)

#6014 Fix 1 (docs/arch/04-alignment.md §10.1) on the same host, songs and stems as the CPU baseline. Both arms
ran on the same code: `results/cpu22-leadraw-run_align.json` (the `lead-raw` control) and
`results/cpu22-lead-run_align.json` (default). The control reproduces `cpu22-run_align.json` line for line.

| reading (22 scored songs) | control (`lead-raw`) | default |
| --- | --- | --- |
| `truth` lines within ±500 ms | 97.68% (970/993) | 97.68% (970/993) |
| gross lines, the 12 right-text modes the baseline reads 0 in | 0 | 0 |
| wrong texts published | 0/220, 0/220 | 0/220, 0/220 |
| `blind` lines within ±500 ms | 90.63% (900/993) | **91.84%** (912/993) |
| `blind` gross lines | 30 | **19** |
| `blind` Jamendo published-word mean error | 228.7 ms | **213.6 ms** |

Only `blind` moves. Every other mode's published onsets have the same digest in both arms, case for case
(299 right-text and 460 wrong-text cases). In `blind` the pass changed 14 lines on 9 scored songs. 11 of them
were more than 2 s off and are now within ±560 ms, and the other 3 got closer. No line in any song got
worse, unscored tfr-chosen included: its one changed line improved (L34, −35.1 → −23.6 s). An earlier
run moved tfr-chosen L27 from +0.03 to +10.5 s. The decode had put that line's tail on the next line's
repeat, with word 1 right. The pass now refuses that shape: a tail repeating the next line, with word 1
on singing (LOG.md, "Lead words kept inside their lines (#6014 Fix 1)").

### No-timings starts from the stem envelope, partial (22/28)

#6069, #6096, #6100 and #6101 (docs/arch/04-alignment.md §10.1) on the #6015 gate's htdemucs vocals, same host
and songs. `results/cpu22-envraw-run_align.json` has all four controls on and reproduces `555efb7`;
`results/cpu22-env-run_align.json` is the default.

| reading (22 scored songs) | all four off | default |
| --- | --- | --- |
| `blind` lines within ±500 ms | 92.15% (916/994) | **94.47%** (939/994) |
| `blind` lines over 2 s | 25 | **17** |
| `blind` lines worse past 2 s | | 0 |
| non-`blind` onset digests changed | | 0 of 759 |
| wrong texts published | 0/460 | 0/460 |

Each repair measured alone, and the Kim-vocals runs: LOG.md, "No-timings starts from the stem envelope
(#6069, #6096, #6100, #6101)".

## Reproducing

`truth.py` runs from the repo root; everything else runs from `worker/` on its virtualenv, as each line
shows. The corpus lives outside the repo in the bench root, `$ENCORE_BENCH_ROOT` (default `~/encore-bench`),
one directory per song; run directories go to `<bench root>/_runs/<tag>`. A committed results file's `meta`
writes that root as `<bench-root>` (for example `"rows_full": "<bench-root>/_runs/w10-ra/rows.jsonl"`), so it
names a path on whichever machine re-runs it, not on the one that measured it. A `README, "..."` citation
inside a committed results file's `meta` predates the split and means [`LOG.md`](LOG.md).

```bash
# ground truth
uv run python docs/benchmarks/forced-alignment/scripts/truth.py tfr-flyaway        # authored captions, repo root
git clone https://github.com/f90/jamendolyrics "${ENCORE_BENCH_ROOT:-$HOME/encore-bench}/jamendolyrics"
cd worker && .venv/bin/python ../docs/benchmarks/forced-alignment/scripts/jamendo.py  # -> <bench root>/jamendo
cd worker && .venv/bin/python ../docs/benchmarks/forced-alignment/scripts/amll.py     # AMLL TTML DB

# the tfr songs' vocals stems, once, through production's stems path
cd worker && .venv/bin/python ../docs/benchmarks/forced-alignment/scripts/e2e.py --prepare-tfr

# a sweep (tens of minutes; one bench at a time, parallel runs thrash)
cd worker && .venv/bin/python ../docs/benchmarks/forced-alignment/scripts/e2e.py \
    --level run_align --modes all,wrongtext+ownclock --tag my-change

# compare against the last sweep and check a gate file; exit 3 if any gate rejects
cd worker && .venv/bin/python ../docs/benchmarks/forced-alignment/scripts/e2e.py \
    --level run_align --modes all,wrongtext+ownclock \
    --compare ../docs/benchmarks/forced-alignment/results/w10-run_align.json \
    --gates ../docs/benchmarks/forced-alignment/gates/w8.yaml
```

Matrices are cached under `$ENCORE_BENCH_ROOT/_emissions`, keyed on the model's loaded weights, the emitting
code and the library versions, so a cached run is byte-identical to a fresh one.

## Overlapping vocals

The bench for #5819: does a decode time backing vocals and concurrent voices without moving the lead?
Two truth sets, one scorer (`scripts/overlap.py`, pure JSON):

| truth | songs | what it gives |
| --- | --- | --- |
| `overlap/truth.json` (round 2 of [the research](../../research/overlapping-vocals.md); built by `overlap/round2/`) | 7 English | lead onsets and spans; backing spans with each edge's source and a concurrency label |
| `<slug>/truth-voices.json` (`amll.py`); the dense-voice set is committed in `overlap/amll-voices/` | 7 zh / ja duets | each line's agent and every `x-bg` span, all edges from the TTML |
| the same files, the held-out backing set: `overlap/amll-backing/` | 9 English | as above; the songs were picked for their `x-bg` spans |

A prediction file is one `<song>.json`: `{"song", "backing": {arm: {span id: [on, off] or null}}, "leads":
{arm: {line: [on, off] or null}}}`. The scorer reports backing edge error on human edges only, concurrency
on all labels and on human-only labels, onset error per agent, voice concurrency (a line over another
agent's line) and the lead-regression line: every song where an arm's lead onset MAE is more than 0.05 s
worse than `P0`'s. `--gate` exits 1 on any.

```bash
# round 2, re-scored from the committed predictions (results/overlap-round2)
python3 docs/benchmarks/forced-alignment/scripts/overlap.py \
    --truth docs/benchmarks/forced-alignment/overlap/truth.json \
    --pred docs/benchmarks/forced-alignment/results/overlap-round2

# the dense-voice path on AMLL duets, re-scored from the committed files
python3 docs/benchmarks/forced-alignment/scripts/overlap.py \
    --voices docs/benchmarks/forced-alignment/overlap/amll-voices \
    --pred docs/benchmarks/forced-alignment/results/overlap-amll-pv

# the held-out concurrency check (decoded with overlap_decode.py --backing)
python3 docs/benchmarks/forced-alignment/scripts/overlap.py \
    --voices docs/benchmarks/forced-alignment/overlap/amll-backing \
    --pred docs/benchmarks/forced-alignment/results/overlap-amll-bg

# ...and re-decoded from the audio in the bench root: truth, decode (worker image), score
cd worker && .venv/bin/python ../docs/benchmarks/forced-alignment/scripts/amll.py
cd worker && .venv/bin/python ../docs/benchmarks/forced-alignment/scripts/overlap_decode.py --voices --out /tmp/pv
python3 docs/benchmarks/forced-alignment/scripts/overlap.py --voices "$ENCORE_BENCH_ROOT/amll" --pred /tmp/pv
```

Method and numbers: `LOG.md`, "Overlapping vocals".

## What is here

| path | what |
| --- | --- |
| `scripts/` | the harness (`e2e.py`, `e2e_lib.py`, `e2e_gates.py`), the truth builders, calibration scripts (`*_gate.py`) and helpers (`bench.py`, `tv_parity.py`, `word_provenance.py`) |
| `results/` | committed sweeps: `<name>.json` is the summary `--compare` reads. The per-case digests (`<name>.cases.jsonl`) are not committed: `python3 docs/benchmarks/fetch.py --cases` restores them from the `bench-data-v1` release (`scripts/lift_gate.py` reads w1's) |
| `gates/` | reject-if gate files, one per wave of work, named for it (`w8.yaml` is the English gate the last sweep passed) |
| `corpus-truth.json` | each song's measured truth displacement, and which songs leave scoring |
| `overlap/` | the overlapping-vocals truth `scripts/overlap.py` scores: `truth.json` (round 2), `amll-voices/` (the duet set), `amll-backing/` (the held-out backing set) and `round2/` (the scripts that built round 2) |
| `LOG.md` | the archived measurement log |

The harness's pure half is unit-tested hermetically in `worker/tests/test_bench_e2e.py`; the overlap bench's
in `worker/tests/test_bench_overlap.py`.
