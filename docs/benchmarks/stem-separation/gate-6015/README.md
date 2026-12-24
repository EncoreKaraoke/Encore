# #6015 gate on CPU: htdemucs vs Mel-Band Kim stems

This folder holds the alignment and transcription gate for the Mel-Band Kim background upgrade (#6015, #6071).
It was run on CPU only: Linux aarch64, in containers. NVIDIA is deferred because no GPU host is available.

## How each arm was made

- Corpus: the 22 songs the CPU baseline scores (#6013). That is the 20 Jamendo songs plus tfr-flyaway and tfr-mayday.
  tfr-chosen runs but is not scored.
- Jamendo stems: each `mix.mp3` is decoded the worker's way (`decode_argv`). It is then separated with the #6071
  worker's own adapters: `TorchDemucs(htdemucs)` with 8 CPUs, and `TorchMelBand` (pinned Kim weights) with 12 CPUs.
- Fixed-song stems: the vocals each engine produced from `reference-mix.wav` in the #6071 end-to-end run.
- Alignment: `e2e.py --level run_align --modes all --tfr-audio reference --tfr-vocals <arm's stems>`, with
  HuBERT-Large on CPU. Main is `47f86ff39`.
- WER: Cohere (`CohereLabs/cohere-transcribe-2.0`, the 32 GB box's pick) and `shipped:whisper-base` (the 16 GB
  box's pick). Each is scored on each arm's vocals for the 20 Jamendo songs and the 3 fixed songs.
- The run is deterministic. Rxbyn - Bad Side has the same stems in both arms (see below), and its rows match
  exactly.

## Result: the bar is not met

The bar has two parts. For alignment, per scored song, the Kim stems must give no fewer lines within ±500 ms,
no more lines over 2 s off, and no more missed lines. For transcription, the WER with each box's ASR pick must
be no worse than on htdemucs's stems.

### Kim refuses one song

On Rxbyn - Bad Side, Kim's two outputs fail the worker's roles check: their low-frequency content is too
similar to tell apart. The check raises `SeparationRefused`, which is not retryable. It refused the same way
on two separate runs. A failed upgrade leaves the song on its htdemucs stems, so the Kim arm uses those stems
for this song. That is what a user would get.

### Alignment: 12 of 22 songs fail the per-song bar, pooled over every right-text mode

| reading (22 scored songs) | htdemucs | Kim |
| --- | --- | --- |
| `truth` lines within ±500 ms | 98.49% (980/995) | 97.39% (969/995) |
| `truth` lines missed | 1 | 3 |
| `blind` lines within ±500 ms | 90.75% (903/995) | 92.26% (918/995) |
| `blind` lines over 2 s off | 37 | 21 |
| every right-text mode: within ±500 ms | 12845/13930 | 12783/13930 |
| every right-text mode: over 2 s off | 66 | 45 |
| wrong texts published | 0/230 | 0/230 |

- With the timing known (`truth`, offsets, tempo, `extraverse`, `headers`, `credit`), Kim is about 1 point worse:
  `truth` loses 11 lines within ±500 ms. Eight songs lose 1 to 3 lines each, and two lines go missing.
- With no timing (`blind`), Kim is better: 15 more lines within ±500 ms and 16 fewer over 2 s. Even so, 4 songs
  fail the `blind` bar: Ridgway, The.madpix.project, Tom Orlando and tfr-flyaway.
- LUNABLIND - Vision is the one large regression. In `drop50` it goes from 26 to 7 lines within ±500 ms, and
  from 0 to 15 lines over 2 s off.
- 10 songs pass the pooled bar: Cortez, Explosive Ear Candy, HILA, JASON MILLER, Kinematic, Moon I Mean,
  Slingshot Miracle, Wordsmith, tfr-mayday, and Rxbyn (which has the same stems in both arms).

### Transcription: Cohere fails, whisper base passes

| model, 23 songs | htdemucs median / pooled WER | Kim median / pooled WER | songs better / worse with Kim |
| --- | --- | --- | --- |
| Cohere | 14.3 / 17.9 | 16.1 / 19.2 | 13 / 7 |
| whisper base | 34.7 / 39.8 | 28.0 / 37.6 | 12 / 10 |

The Cohere regression comes from one song. On Pure Mids - The Leader, Cohere hears 215 words on Kim's vocals
against 114 in the truth. Its WER goes from 28.9 to 131.6, and whisper base does the same (41.2 to 123.7). Without
this song, Kim's pooled Cohere WER is lower than htdemucs's.

### Separation speed, CPU

htdemucs ran at a median 0.40× real time on 8 CPUs. Kim ran at a median 2.96× on 12 CPUs, with two Kim jobs
sharing the host for the last 11 songs.

## Files

- `<arm>.summary.json`: the run summary that `--compare` reads.
- `<arm>.sep-times.jsonl`: the separation wall time for each Jamendo song.
- `wer-<arm>.jsonl`: one row per (model, song) for the WER check.

No audio and no per-case digests (`*.cases.jsonl`) are committed. The per-song tables above come from the
two runs' `rows.jsonl`.
