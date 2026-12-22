# CPU separators on the 3 fixed songs, 8 cores (Dec 22)

Goal 2's separation bar is a median instrumental SI-SDR of at least 17 dB, with the default picks, on every
box type. This reading covers the CPU box. It scores the shipped CPU separator against the two roformers on
all three TheFatRat songs, and checks what a better stem does downstream. The proposal it supports is #6015.

**Setup.**

- Host: Linux aarch64, 32 cores, main `fb50dba0`, worker image with torch 2.8.0+cpu, demucs 4.0.1,
  bs-roformer-infer 0.1.5 and audio-separator 0.45.0.
- Each run gets its own container held to `--cpus=8 -m 16g`.
- Threads follow the worker's own pick for one song alone on 8 cores: 8 threads, which
  `host.hardware.apply_threads` sets for torch and for every child's OMP/MKL; demucs `-j 2`; warm
  separator on.
- Input is each song's `reference-mix.wav`, scored against the artist's stems with `scripts/bench.py`'s
  `si_sdr`.
- Separation time excludes a warm call only where the worker keeps the model warm (htdemucs). Roformer and
  the zoo load per song in a child, as shipped, so their times include the load.
- A first pass left torch's default thread count, 32 on this host, under the 8-CPU quota. That ran every
  engine slower (htdemucs 0.40x, roformer 8.6-11.4x) with identical SI-SDR. Only the times taken at the
  worker's 8 threads are in the table. Roformer was re-timed on Fly Away alone; its other two scores come
  from the first pass.

## Separation

| engine (weights) | song | inst SI-SDR | vocals SI-SDR | separation | × length | peak RSS |
| --- | --- | --- | --- | --- | --- | --- |
| htdemucs (shipped CPU default) | Chosen | 13.04 | 4.92 | 61.8 s | 0.269 | 1.0 GiB |
| | Fly Away | 14.80 | 7.69 | 52.2 s | 0.269 | 0.9 GiB |
| | MAYDAY | 17.18 | 8.03 | 67.6 s | 0.272 | 1.0 GiB |
| | **median** | **14.80** | **7.69** | | **0.269** | |
| roformer `bs-roformer-1297` | Chosen | 11.94 | 4.01 | timed on Fly Away only | | 5.3 GiB |
| | Fly Away | 17.37 | 10.46 | 1414.8 s | 7.290 | 5.2 GiB |
| | MAYDAY | 20.00 | 10.90 | | | 5.4 GiB |
| | **median** | **17.37** | **10.46** | | | |
| Mel-Band Kim (torch, CPU) | Chosen | 11.60 | 3.79 | 868.3 s | 3.778 | 3.1 GiB |
| | Fly Away | 17.44 | 10.52 | 751.6 s | 3.873 | 3.0 GiB |
| | MAYDAY | 19.44 | 10.29 | 927.4 s | 3.739 | 3.2 GiB |
| | **median** | **17.44** | **10.29** | | **3.778** | |
| htdemucs_ft (allowlisted, not a default) | Chosen | 12.69 | 5.36 | 258.6 s | 1.125 | 1.0 GiB |
| | Fly Away | 14.78 | 7.91 | 222.5 s | 1.146 | 0.9 GiB |
| | MAYDAY | 16.94 | 8.14 | 276.3 s | 1.114 | 1.0 GiB |
| | **median** | **14.78** | **7.91** | | **1.125** | |

- **Both roformers clear 17 dB on the median and htdemucs does not.** htdemucs is 2.2 dB short at 14.80, and 2.6 dB behind the roformers.
  The gain is not uniform: on Chosen both roformers score below htdemucs, on instrumental and vocals alike.
  So the median is carried by Fly Away and MAYDAY, which is a reason to widen the song set before switching.
- **Mel-Band Kim on CPU is the same model as the Mac's `melband-kim-vocal-2`.** The zoo's
  `vocals_mel_band_roformer.ckpt` is byte-identical (sha256 `87201f4d…`) to `MelBandRoformer.ckpt` in
  `KimberleyJSN/melbandroformer`, the Kim Vocal 2 model the Mac runs through MLX. On Fly Away it scores
  17.44 dB here against 17.35 dB through MLX on the m1pro.
- **No ≥17 dB separator fits CPU's 0.5x guard.** On this host's CPU, Mel-Band runs at 3.78x of song length
  (median) and roformer at 7.29x. The 16 GB box's pick-to-ready is already 0.502x with htdemucs
  separating at 0.27x (`../model-survey/results-sep-cpu.md`). The M5 Pro ran roformer on CPU at 1.58x
  (README, #3955), so these multiples are this CPU's own, not a property of the model.
- **htdemucs_ft is not a route to 17 dB.** Its four-model bag costs about 4x htdemucs's time and gains
  nothing on the instrumental (14.78 against 14.80 dB median). Only the vocals improve a little.
- **Peak RSS** is the largest of the bench process and its children. Mel-Band needs about 3 GiB and roformer
  about 5.3 GiB, against about 1 GiB for htdemucs.

### Chunking is already at its cheapest

For roformers, audio-separator's MDXC `overlap` is the step in seconds, clamped to the chunk
(`mdxc_separator.py`). The default of 8 against this checkpoint's 10 s chunk is already close to the fewest
chunks. Overlap 2 is five times as many. Making the run cheaper would mean a different model, not a
different setting.

### Two faults in the shipped zoo path

Both turned up in running these, and neither is fixed here.

1. **A clip of one chunk or less crashes.** audio-separator's `overlap_add` raises "The size of tensor a (0)
   must match the size of tensor b (441000)" on a 10 s input.
2. **A 24-bit input is refused after it has separated.** audio-separator writes its stems at the input's
   bit depth, and the zoo adapter's role check (`domain/audio/wav.py`) refuses a 3-byte sample width.
   Every `reference-mix.wav` is PCM_24, so all three songs separated and were then refused. Their stems
   were scored straight from disk, with roles from the model's declared `(vocals)` and `(other)` names.
   A vocal-free 30 s intro is also refused, because the bass-ratio check cannot tell the two stems apart
   there.

## Downstream: does a better stem change ASR or alignment?

ASR is `scripts/asr_arm.py`'s path, run on each engine's vocals for all three songs. WER is against
`truth-lines.json`. Cohere is the pick on a 32 GB box and whisper `base` on a 16 GB one (#6011).

| ASR WER % | htdemucs | roformer | Mel-Band Kim |
| --- | --- | --- | --- |
| Cohere: Chosen | 19.9 | 21.6 | 20.5 |
| Cohere: Fly Away | 12.9 | 8.7 | 12.9 |
| Cohere: MAYDAY | 8.5 | 4.0 | 4.0 |
| Cohere: **median** | **12.9** | **8.7** | **12.9** |
| whisper base: Chosen | 19.9 | 24.6 | 24.6 |
| whisper base: Fly Away | 32.8 | 36.2 | 27.9 |
| whisper base: MAYDAY | 22.9 | 16.4 | 16.9 |
| whisper base: **median** | **22.9** | **24.6** | **24.6** |

Alignment is the shipped align job (`forced-alignment/scripts/e2e.py --level run_align --tfr-audio
reference --tfr-vocals`) on Fly Away's vocals from each engine, scored against its 75 truth line starts.

| alignment, Fly Away | htdemucs | roformer | Mel-Band Kim |
| --- | --- | --- | --- |
| truth: within ±500 ms | 75/75 | 75/75 | 74/75 |
| truth: median abs. error | 100 ms | 80 ms | 80 ms |
| jit / blind: within ±500 ms | 75/75, 75/75 | 75/75, 75/75 | not run |

- **Cohere hears more with a better stem on two songs.** Fly Away drops from 12.9 to 8.7% with roformer,
  and MAYDAY from 8.5 to 4.0% with either roformer. Chosen, where the roformers separate worse, gets
  slightly worse.
- **whisper base does not follow the stem.** It improves on MAYDAY and gets worse on Chosen, so a better
  separator is no substitute for the 16 GB box's ASR pick.
- **Alignment cannot tell the stems apart on this song.** All three put every line, or all but one, within
  ±500 ms, so Fly Away is saturated. Only the median error moves, from 100 to 80 ms. A real alignment check
  needs the full corpus (see the proposal).

## Reproducing

The harness scripts are not committed. Each run is the worker's `build_separator("torch", ...)` on the
song's reference mix, after `host.hardware.apply_threads(8)`, in the worker image under
`docker run --init --user $(id -u):$(id -g) --cpus=8 -m 16g`. Mel-Band Kim at the library default goes
through `audio_separator.separator.Separator(mdxc_params={..., "overlap": 8})`. That is the zoo adapter's
own call, without its role check.
