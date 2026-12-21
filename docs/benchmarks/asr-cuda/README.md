# Cohere on CUDA (#4679)

The worker can run Cohere Transcribe on an NVIDIA card in float16, but auto does not pick it there yet.
`COHERE_CUDA_VRAM_GB` in `worker/encore_worker/host/hardware.py` is `None` until this bench has run on
the RTX 3080 (#4679), and while it is `None` auto keeps whisper on CUDA. `ENCORE_ASR_ENGINE=cohere` runs
Cohere anyway.

## Running it

On the Linux (or WSL2) box with the card, from the repo root:

```sh
bash docs/benchmarks/asr-cuda/bench-cohere-cuda.sh
```

The header of `bench-cohere-cuda.sh` lists the phases and the optional environment. It writes
`results-cohere-cuda.md`, with each phase's JSON beside it, into `$BENCH_OUT` (default `~/encore-bench-cohere-cuda`).
Paste the markdown on #4679.

## What it measures

| phase | what |
| --- | --- |
| vram | the worker's Cohere alone on the 3 songs' reference vocals at batch 1, 2 and 4: the card's peak (nvidia-smi, every 0.2 s) and the seconds |
| wer | whisper base (float16) and Cohere, each on the Jamendo 20 vocals, in English |
| pick | core plus one worker (dev.sh) per engine; each of the 3 songs picked alone to ready, with the card's peak over idle read throughout |

The pick phase scores each published lyrics document against the song's truth lines. A line counts as
on time when its first word lands within 0.5 s of the truth's start. It counts as gross past 2 s, and as
missing when that word was never published. A song whose truth the corpus marks `accuracy_excluded`
(`e2e_lib.discover`) is reported but does not judge the alignment.

## The verdict

**GO** needs all of these:

- both engines bring all 3 songs to ready, with lyrics published and no silent stem;
- Cohere's Jamendo WER is below whisper's;
- on every scored song, Cohere has no fewer lines on time, no more gross lines and no more missing
  lines than whisper (the owner's rule: Cohere on CUDA must not lower alignment quality);
- the alignment is judged on at least 2 songs (`MIN_SCORED_SONGS`);
- the gate fits the card.

The gate is the card's peak during Cohere's pick phase, plus 1.0 GiB of headroom, rounded up to the next
0.5 GiB. The batch is the fastest one in the vram phase whose peak, with the whisper worker's peak beside
it, still leaves that headroom. Batch 1 is used when none fits.

On GO, the last line names both numbers. Set `COHERE_CUDA_VRAM_GB` and `COHERE_CUDA_BATCH` in
`worker/encore_worker/host/hardware.py` to them. A card with at least that much VRAM, as torch reports
it, then auto-picks Cohere. Every job attempt records the batch in `job_attempts.cohere_batch`.
