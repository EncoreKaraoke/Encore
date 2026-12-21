# The worker's 8 performance settings: auto, fixed or hand-only (Dec 21)

Read from main `1b05c4e1` (`worker/encore_worker/host/hardware.py`'s `resolve_*`, `__main__`, and core's
`dispatch.settingsOn`). "Auto" means picked at boot from the probed hardware; every row can still be set by hand,
and since #5999 each hand-set one shows in `hand_set` and adds `+manual` to the attempt's profile label.

| setting | how it is picked | by hand |
| --- | --- | --- |
| device | auto: the probe's accelerator (`device_for`), saved per box | `ENCORE_DEVICE` |
| engine | auto: separator backend (`resolve_backend`: mlx on a Mac with it, else torch) and ASR engine (`resolve_asr_engine`: Cohere on a CPU box with the RAM, else whisper) | `ENCORE_SEPARATOR_BACKEND`, `ENCORE_ASR_ENGINE` |
| model | partly: stems is auto on a Mac with MLX (melband, core's `settingsOn`); elsewhere the fixed default htdemucs. ASR checkpoint fixed `base`; alignment bundle fixed per device | admin stems override, `ENCORE_ASR_MODEL`, `ENCORE_ALIGN_MODEL` |
| concurrency | auto: 2 on a CPU box with 8 physical cores and 15 GiB, else 1 (`resolve_concurrency`) | `ENCORE_WORKER_CONCURRENCY` |
| threads | auto: torch, VAD (measured at boot), emission and CTranslate2 threads (`resolve_vad_threads`, `resolve_emission_threads`, `resolve_asr_threads`) | `ENCORE_THREADS`, `ENCORE_VAD_THREADS`, `ENCORE_EMISSION_THREADS`, `ENCORE_ASR_THREADS` |
| demucs jobs | auto: one per 4 separator cores, up to 4, capped by RAM; 1 off CPU (`resolve_demucs_jobs`) | `ENCORE_DEMUCS_JOBS` |
| ASR settings | auto: batch (`resolve_asr_batch`), Cohere batch (`resolve_cohere_batch`), threads; compute type fixed per device (float32 CPU, float16 CUDA; int8 measured and rejected, #5625) | `ENCORE_ASR_BATCH`, `ENCORE_COHERE_BATCH`, `ENCORE_ASR_COMPUTE` |
| caching / warm-up | auto: boot warm-up (`resolve_warmup`), warm separator (`resolve_warm_separator`), alignment bundles kept (`resolve_align_models`) | `ENCORE_WARMUP`, `ENCORE_WARM_SEPARATOR`, `ENCORE_ALIGN_MODELS` |

So 7 of the 8 are auto on every box, and the model is auto on a Mac only. What stays unmeasured is on accelerators:
Cohere on CUDA (`COHERE_CUDA_VRAM_GB` is None until the card bench), the GPU ASR and Cohere batches, and 2 jobs on
MPS (#4679 item 1).

## 3 jobs at once on 32 cores: measured, no gain

The 3 fixed songs requested at once through core and one CPU worker (32-core aarch64, 124 GiB, main `1b05c4e1`,
Cohere ASR, no provider lyrics), after a warm-up song. Load at the pick under 35 both times.

| jobs | load at pick | all 3 ready | Chosen / Fly Away / MAYDAY ready |
| --- | --- | --- | --- |
| 2 (auto) | 17.9 | 193.1 s | 155.0 / 154.7 / 193.1 s |
| 3 | 13.6 | 191.9 s | 191.9 / 191.2 / 191.6 s |

Three at once finished the queue 1.2 s sooner, within noise, and made the first two songs 37 s later. Every stem
was non-silent (vocals mean -17.5 to -20.6 dB, instrumental -11.5 to -14.8 dB) and every song ready. Auto stays at 2.
Where the time goes at 3: separation 55-111 s a song, Cohere's transcription 62-94 s.
