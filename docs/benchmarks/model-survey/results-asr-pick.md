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
