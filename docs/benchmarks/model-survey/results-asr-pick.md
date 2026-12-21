# An accuracy-first ASR pick: the evidence (#4679)

The 3 fixed songs are uploads with no provider lyrics, so their text comes from the ASR tier. Today a CPU box
picks Cohere Transcribe 2.0 only when its RAM holds Cohere beside the jobs it runs at once (`cohere_ram_need`:
11.5 GiB a job plus 16). An 8-core box with 16 to 38 GiB runs 2 jobs and publishes whisper `base`. This file
asks which engine each box should pick when accuracy comes first.

## Arm (a): the engines on the 3 songs' vocals stems

- **Input:** each song's production vocals stem, the htdemucs stem the worker separated on the 8-core slice
  (`results-sep-cpu.md`).
- **Truth:** the song's `truth-lines.json` text. WER is counted over the whole song.
- **Engines:**
  - `shipped:whisper-base` runs the worker's own whisper path (whisperx, VAD, CTranslate2).
  - Qwen3-ASR 0.6B and Cohere go through `bench_models.py`'s transcribers. Qwen decodes fixed 30 s windows;
    Cohere splits at quiet points itself.
- **Machine:** Linux aarch64 in the worker image (transformers 5.27.1, torch threads 8). Docker `--cpus=8`,
  with `-m 16g` for whisper and Qwen and `-m 32g` for Cohere, which does not fit 16 GB. Host load under 10.
- **Measured:** decode seconds, warm, one song at a time, and peak RSS of the process.

| song | whisper `base` WER | Qwen3-ASR 0.6B WER | Cohere WER |
| --- | --- | --- | --- |
| tfr-chosen (171 truth words) | 22.8 % | 26.3 % | **21.1 %** |
| tfr-flyaway (287) | 43.9 % | 19.5 % | **13.9 %** |
| tfr-mayday (201) | 22.9 % | 15.4 % | **8.5 %** |

| engine | decode s/song | RTF | peak RSS |
| --- | --- | --- | --- |
| whisper `base` | 13.0 | 0.052-0.066 | 2.0 GiB |
| Qwen3-ASR 0.6B (`7f1569a`) | 29.3-56.2 | 0.118-0.244 | 5.1 GiB |
| Cohere Transcribe 2.0 | 35.0-44.0 | 0.174-0.180 | 15.2 GiB |

The bench fetched Cohere at the repo's current head (`e7a14c4`). The worker pins `9a3e4a3`, the commit the
Jamendo swap measured.

**Reading.**
- **Cohere** is lower than whisper `base` on every song.
- **Qwen3-ASR 0.6B** is lower on Fly Away and Mayday but higher on Chosen (45 edits against 39), so it fails
  the per-song bar. It does not go into the pick.
- **A 16 GB box therefore keeps whisper `base`:** Cohere's 15.2 GiB peak does not fit beside a job.
- **What remains:** Cohere at 1 job on the boxes that hold it alone (27.5 GiB and up), where auto picks
  whisper at 2 jobs today. Arm (b) runs that end to end.

## Arm (b): end to end on an 8-core 32 GB box

- **Setup:** core and one CPU worker from main `1b05c4e1`. Docker `--cpus=8 -m 32g`, the 3 songs' YouTube
  mixes uploaded with no provider text, each song picked alone, warm. Load at pick 5 to 16.
- **Arms:**
  - *main* is today's auto: whisper `base` at 2 jobs, since Cohere at 2 needs 39 GiB.
  - *Cohere* is the planned pick: Cohere at 1 job, set for this run with `ENCORE_ASR_ENGINE=cohere` and
    `ENCORE_WORKER_CONCURRENCY=1`.
- **Order:** main, Cohere, main, Cohere. Both passes of each arm published the same text and timings.
- **Scoring:** the published word document against `truth-lines.json`. WER is over the whole song. A line is
  timed where its first two words are published within 3 s of its truth onset, the nearest one taken.

The in-order text pairing first tried jumps a whole chorus repeat (6 to 13 s) on these repetitive songs, so
the windowed reading is the one used.

| song | ready, main | ready, Cohere | WER, main | WER, Cohere | lines within 500 ms, main | lines within 500 ms, Cohere | median on lines both timed (main / Cohere) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| tfr-chosen (37 lines) | 118.4 / 114.4 s (0.50x) | 145.3 / 146.3 s (0.63x) | 21.1 % | **19.3 %** | 20 | **21** | 250 / 230 ms (27 lines) |
| tfr-flyaway (75) | 98.7 / 100.4 s (0.51x) | 122.8 / 124.0 s (0.64x) | 41.5 % | **11.6 %** | 42 | **62** | 170 / 170 ms (41) |
| tfr-mayday (52) | 124.8 / 126.6 s (0.51x) | 151.0 / 153.4 s (0.62x) | 21.3 % | **8.6 %** | 35 | **42** | 110 / 110 ms (38) |

Every song was ready in every pass, with one lyric document each. Stems are unchanged by the ASR engine: vocals
mean −17.5 / −20.6 / −19.9 dB and instrumental −11.9 / −14.8 / −11.5 dB in all four passes.

**Against the bar.**
- **WER:** lower on every song.
- **Text:** no song loses any.
- **Timing:** more lines within 500 ms on every song (+1, +20, +7). The median on the lines both arms timed is
  equal or better. On Fly Away one of the 41 shared lines moves past 500 ms (40 against 39).
- **Everything ready:** yes.
- **Cost:** pick-to-ready goes from a median 0.51x to 0.63x of song length, about +26 s a song. Most of it is
  Cohere's decode (35 to 44 s against whisper's 13).
- **Not measured here:** a queue of songs at 1 job against 2. On 32 cores a third job gained nothing
  (`results-auto-audit.md`).
