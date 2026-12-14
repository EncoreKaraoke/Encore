# #4679: the unmeasured auto picks, measured

## 2 jobs on a 16 GB box (the `TWO_JOBS_MIN_RAM_GB` bar)

The 3 fixed songs (Chosen 230 s, Fly Away 194 s, Mayday 248 s) requested at once through core + one CPU worker,
on a 32-core aarch64 box with the worker container held to 8 cores and 16 GB (`--cpuset-cpus 0-7 --memory 16g`,
which the worker reads as 16 GiB). Main's code; whisper `base`. Memory is the worker cgroup's, sampled every 2 s.

| jobs | all 3 ready | chosen / flyaway / mayday | peak RSS | peak usage (page cache in) | load |
| --- | --- | --- | --- | --- | --- |
| 1 (today's auto on 16 GB) | 476 s | 404 / 328 / 476 s | 5.9 GiB | 6.6 GiB | 21.5 |
| 2 | 387 s (-19%) | 264 / 357 / 387 s | 7.0 GiB | 8.3 GiB | 17.2 |
| 2, again, through `bench_queue.py pick` | 379 s | 253 / 316 / 379 s | - | - | 23.8 |

The repeat ran `bench-queue.sh`'s own driver against the same stack (with the reference mixes `prepare.py`
builds, so the input files differ slightly), which also proves that driver before a Mac runs it.
On this evidence `TWO_JOBS_MIN_RAM_GB` went from 23 to 15 GiB, so a 16 GB box with 8 cores now runs 2.

## Whisper size and batch (`bench-models.sh asr-sizes`, CPU)

The worker's own whisper path (whisperx, its VAD, CTranslate2 float32) on 16 cores of the same box, over the
3 fixed songs' artist vocals against their truth lyrics. English only: this host has no Jamendo or AMLL
corpus, so no other language is in these numbers. Decode seconds are summed over the 3 songs (672 s of audio).

| checkpoint | batch 4 | batch 8 (CPU's pick) | batch 16 | WER en | peak RAM |
| --- | --- | --- | --- | --- | --- |
| base (today) | 92.6 s | 86.7 s | 86.3 s | 21.4% | 1.5-2.0 GiB |
| small | 125.3 s | 128.1 s | 175.6 s | 17.0% | 2.9-3.3 GiB |
| medium | 334.2 s | 299.1 s | 263.7 s | 19.6% | 6.2-6.5 GiB |

The batch never changed a word, only the time. `small` cut the word errors by a fifth for about 13 s more a
song on CPU; `medium` was slower and worse than `small` on these songs. The GPU timings need a CUDA card.
