# Model survey: every model-driven stage, and what is worth benching on an M5 Pro

Part of #3955. Survey date: 2026-12-14, main at `70c769b57`. Read-only: model cards and the Hugging Face API only, no
weights downloaded. "Unverified" means the claim could not be confirmed in a primary source.

The rules every verdict follows:

- **Quality beats speed.** A speed-up must keep stem and alignment quality equal or better, proven on at least 3 real
  songs end to end (non-silent stems, every song ready).
- **Licence.** Commercial-OK licences only for new adoption; NC (non-commercial) is out. The one standing exception is
  `MMS_FA` (CC-BY-NC), which the owner cleared for the zh/ko lane; it is noted, not repeated.
- **Text gates need CTC emissions** (`lexical.py` lift, `margin.py` grade, `generate.py` decode). A model with no frame
  posteriors can time words but cannot replace the bundle the gates read.
- **Trust.** Official org over personal upload; safetensors over pickle (`.ckpt`, `.pth`, `.bin`, `.nemo`); no
  `trust_remote_code`. A pickle-only candidate is converted to safetensors once, in a sandbox, before any bench.

Qwen3-ForcedAligner, Nemotron-3.5-ForcedAligner-Ultra-V2 and Cohere Transcribe 2.0 are already being vetted and benched
in a separate timing/ASR workstream. They are surveyed below so the picture is complete, but they are **not** arms in
this plan.

## 1. The stack today

| Stage | Model today | What selects it | Measured |
|---|---|---|---|
| Stem separation | CPU/CUDA: `htdemucs` (demucs 4.0.1, `--two-stems=vocals --shifts 0`). Mac: MLX `melband-kim-vocal-2` (`mlx-community/mel-roformer-kim-vocal-2-mlx`) since #4060; MLX htdemucs before. Optional: `bs-roformer-1297` CLI, `audio-separator` zoo | `build_separator` (`adapters/separate.py`): job engine first, else backend (`resolve_backend`: `mlx` on Apple silicon with demucs-mlx). Core default `demucs/htdemucs`, roformer upgrade off; Mac dispatch sends melband with no roformer upgrade (#4060) | tfr-flyaway (194 s), M1 Pro: melband Metal 107.8 s, inst/vocal SI-SDR 17.35/10.42 dB; roformer CPU 432.0 s, 17.37/10.46; htdemucs MPS 28.2 s, 14.79/7.69; htdemucs CPU 92.1 s, 14.79/7.68 (stem-separation README). M5 Pro: melband about a tenth of CPU roformer's time, instrumental within 0.5 dB (#4060; no results table committed yet) |
| Instrumental / vocal activity | No model. Gaps come from forced alignment on the vocals stem; RMS envelope (`activity.py`), dropout and stem-role checks are numpy | Always on | #5676 reuses this; "no new detector" |
| VAD inside ASR | whisperx's built-in pyannote VAD | `ENCORE_VAD_THREADS`, measured at boot by `time_vad` | Proposal 40: 5-12x slower at 32 threads than at 16 |
| ASR fallback | Whisper `base` via whisperx 3.8.7 / faster-whisper (CTranslate2) | `ENCORE_ASR_MODEL` or job `asrModel`; runs only when no provider, caption or pasted lyrics exist. CTranslate2 is cpu/cuda only, so a Mac runs it on CPU | 14-17 s per tfr song at batch 8; int8 rejected (dropped words, #5625). **No WER measured anywhere** |
| Forced alignment, en | torchaudio `HUBERT_ASR_LARGE` (MIT) on every device | `ENCORE_ALIGN_MODEL` (must have a calibration row; `WAV2VEC2_ASR_BASE_960H`, `HUBERT_ASR_XLARGE` calibrated) | W10, MPS, 28 songs: lines ±500 ms 97.31 %, gross 0, wrong texts published 0/320; Jamendo words ±100/±300 ms 85.54/97.23 %, AAE 70.6 ms. W5 flip from base: AAE 86.7 → 71.1 ms |
| Forced alignment, zh / ko / ja | zh, ko: `MMS_FA` over pypinyin / uroman targets. ja: `jonatasgrosman/wav2vec2-large-xlsr-53-japanese` over fugashi units | `units.ROUTED`; `ENCORE_ALIGN_EXPERIMENTS=nonlatin-unrouted` reverts zh/ko to the whisperx defaults | Lines ±500: zh 98.98 %, ja 89.66 %, ko 100 % (lines only). Syllables ±300: zh 95.90 %, ja 82.03 % (W10, AMLL 7 songs) |
| Language ID | Script histogram → Whisper's heard language → `lingua` 2.2.0 (Latin only) → declared language | Always on | lingua: 3 ms per call, 34 MB |
| Lyric verification gates | Read the alignment bundle's CTC emissions (`lexical`, `margin`, `generate`, `prior`, `viterbi`); `babble` reads ASR text | Calibration bands per (bundle, language) in `lexical.CALIBRATED` | HuBERT-L: refuse < 0.45, doubt < 0.8 |
| Pitch / key shift | ffmpeg `rubberband` filter | `shift` capability when the filter exists | Not timed |
| Key detection | Krumhansl-Schmuckler on a numpy chromagram | Always on | — |
| Romanization / G2P | zh pypinyin; ja cutlet + unidic-lite (pykakasi avoided, GPL); ko stdlib Revised Romanization; else uroman | Script | — |
| Translation | Helsinki-NLP `opus-mt-{zh,ja,ko}-en`, CTranslate2 int8 | Off when `ENCORE_OFFLINE` | About 0.8 GB per loaded language |
| Diarization / line voices | `pyannote/speaker-diarization-3.1` (gated), `wespeaker-voxceleb-resnet34-LM` | When it can be built | — |

Of the eight speed settings in `hardware.Profile`, device, backend, concurrency, threads, VAD threads, emission threads,
demucs jobs and ASR batch are picked automatically today; each is overridable by its `ENCORE_*` variable.

## 2. Stem separation

Multisong (the MVSEP leaderboard set) and MUSDB18-HQ numbers are not comparable; both are given where known. On
multisong, htdemucs scores about 8.2 dB vocals and the Kim MelBand we ship 10.98 dB.

| Candidate | Licence / publisher | Format, size | Mac path | Published vocals / inst SDR | Verdict |
|---|---|---|---|---|---|
| Kim MelBand (`KimberleyJSN/melbandroformer`), **today on Mac** | MIT (relicensed from GPL-3.0, 2026-04) / personal | `.ckpt`; MLX port safetensors bf16, ~228 M params | MLX (mlx-audio ≥ 0.4.3), GGUF | 10.98 / — multisong | **Baseline** |
| MelBand Duality v1 (`Aname-Tommy/Mel-Band-Roformer_Duality`) | Apache-2.0 / personal | `.ckpt` | MelBand arch, should load in the MLX path after conversion (unverified) | 12.09 median vocals, MUSDB18-HQ (quoted); multisong unverified | **BENCH**: best licence-clean upgrade candidate |
| musetric Duality kara2 student (`musetric/...-kara2-student`) | Apache-2.0 / small org, training data documented (CC-BY/CC0/PD) | safetensors fp32, 464 MB, 116 M | ONNX; MLX/CoreML unverified | 11.24 median vocals, MUSDB18-HQ; also splits lead and backing vocals | **BENCH**: clean provenance, half Kim's size, lead/backing split |
| unwa BS-RoFormer Leap / Leap Xe (`pcunwa/BS-Roformer-Leap`) | **No licence** / personal | `.ckpt` | MPS via audio-separator; no MLX port | 11.76-11.79 / 18.07-18.10 multisong | **WATCH**: the public quality ceiling (+0.8 dB over Kim); not shippable without the author's permission |
| BS-RoFormer SW 6-stem | Unknown, author account deleted | `.ckpt` ~699 MB | MLX and CoreML ports exist | 11.30 / 17.51 multisong | **SKIP**: licence cannot be resolved |
| unwa HyperACE v2, Revive, Resurrection, big beta | No licence; HyperACE ships custom code | `.ckpt` | MPS | 11.40 / 17.40 (HyperACE) | **SKIP**: no licence, Leap Xe is better |
| anvuew BS-RoFormer | GPL-3.0 / personal | `.ckpt` | MPS | 12.55 on the uploader's own set | **WATCH**: GPL weights and self-reported numbers |
| becruily MelBand deux | CC-BY-NC-4.0 | — | MPS | 11.37 / 17.55 | **SKIP**: NC |
| viperx `bs-roformer-1297` (our optional roformer) | No licence (UVR mirror) | `.ckpt` | CPU only in practice (MPS pathological) | 10.87 multisong | **SKIP** as an upgrade: no gain over Kim at 4x the time |
| ZFTurbo BS PolarFormer | MIT repo, asset licence unverified | `.ckpt` | MPS | 11.00 multisong | **WATCH**: ties Kim |
| MVSep 124-band / SubRoformer / ensembles | Proprietary, site-only | — | — | 12.23-12.48 / 18.5-18.8 | **SKIP**: no public weights |
| SCNet XL IHF | MIT / ZFTurbo, starrytong | `.ckpt` | MPS / CPU | 9.68 vocals multisong; 11.42 vocals MUSDB; paper: 48 % of HT Demucs' CPU time | **BENCH (CPU tier)**: faster and better than htdemucs on CPU |
| SCNet-large | MIT | `.ckpt` | MPS / CPU | 9.05 multisong | **SKIP**: XL IHF is better |
| MDX23C vocals | MIT | `.ckpt` | MPS | 10.17 multisong | **SKIP**: below Kim |
| `htdemucs_ft` / `htdemucs_6s` | MIT | `.th` | MPS, demucs-mlx | 8.38 / 8.05 multisong | **SKIP**: ft is 4x slower for +0.1 dB |
| Mini-BS-RoFormer 18 M (V2 NC) | MIT (18 M only), custom code | — | CPU / MPS | 10.03 vocals, MUSDB validation | **SKIP**: below Kim, remote code |
| BandIt Plus | MIT | — | MPS | DnR (speech/music/fx) only | **SKIP**: wrong task |
| demucs-mlx (mlx-community) | MIT | safetensors | MLX | straight port | **WATCH**: only matters if Demucs stays the Mac fallback |
| audio-separator 0.45 (already a dependency) | MIT | SHA-checked downloads | MPS for RoFormer/Demucs | — | **BENCH harness**: runs the RoFormer candidates on CPU, CUDA and MPS without new adapter code |

## 3. ASR fallback, VAD, language ID

ASR runs only for songs with no lyrics from any provider, so its gain is fewer "no lyrics" results and better
fallback text, plus speed: a Mac runs today's Whisper on CPU. No public lyrics benchmark covers zh/ja/ko; Qwen's
Chinese singing sets are the only published singing numbers for CJK.

| Candidate | Licence / publisher | Format | Size | en/zh/ja/ko | Mac path | Published accuracy | CTC? | Verdict |
|---|---|---|---|---|---|---|---|---|
| Whisper `base`, **today** | MIT / OpenAI | CTranslate2 | 74 M | yes | CPU only (CTranslate2) | not measured on our songs | no | Baseline |
| `openai/whisper-large-v3-turbo` | MIT / OpenAI | safetensors | 809 M (~1.6 GB) | yes | mlx-whisper (word timestamps) | slightly below large-v3 | no | **BENCH**: cheapest drop-in upgrade, same code path on CPU/CUDA |
| `openai/whisper-large-v3` | Apache-2.0 / OpenAI | safetensors | 1.55 B (~3 GB) | yes | mlx-whisper, whisper.cpp | Open ASR avg 8.24; singing WER Opencpop 9.52, M4Singer 13.58 | no | **WATCH**: turbo first |
| `Qwen/Qwen3-ASR-0.6B` / `-1.7B` | Apache-2.0 / Qwen | safetensors | 0.6 B / 1.7 B | 30 languages incl. all 4, returns LID | mlx-community 4/8-bit, mlx-audio | 1.7B singing WER: Opencpop 3.08, M4Singer 5.98, MIR-1k 6.25, whole songs zh 13.91 / en 14.60 | no | **BENCH**: only general ASR trained and scored on singing |
| `CohereLabs/cohere-transcribe-2.0` / `-nano` | Apache-2.0 / Cohere Labs | safetensors, no custom code | 2 B / 450 M | yes | MLX (mlx-audio), Core ML, GGUF | FLEURS CER zh 6.84, ja 2.28, ko 2.28; no singing set | CTC-trained timing head, vocabulary CTC unverified | **BENCH (separate workstream)** |
| distil-whisper large-v3 / v3.5 | MIT | safetensors | 756 M | en only | MLX | — | no | **SKIP**: no CJK |
| Parakeet TDT 0.6b v2/v3, Canary 1b-flash/v2/qwen-2.5b | CC-BY-4.0 / NVIDIA | `.nemo` | 0.6-2.5 B | no zh/ja/ko | MLX (Parakeet) | strong English | TDT, no | **SKIP**: no CJK |
| `nvidia/parakeet-tdt_ctc-0.6b-ja` | CC-BY-4.0 / NVIDIA | `.nemo` | 0.6 B | ja | mlx port | — | **yes** | **WATCH**: a Japanese CTC head |
| `nvidia/nemotron-3.5-asr-streaming-0.6b` | OpenMDW-1.1 / NVIDIA | `.nemo`, safetensors | 0.6 B | ja, ko; zh weak tier | GGUF | CJK not on card | RNN-T, no | **WATCH** |
| SenseVoiceSmall | FunASR model licence (permissive, attribution) | `.pt` pickle; mlx safetensors port | ~234 M | zh/en/ja/ko/yue | mlx-audio | ~15x faster than Whisper large (card) | **yes** | **WATCH**: a cheap CTC model for all four, licence needs a read |
| Fun-ASR-Nano / MLT-Nano | Apache-2.0 | `.pt`, remote code | 800 M | MLT incl. ko | mlx ports | "Lyrics" set 30.85 vs Whisper-v3 54.82 | no | **WATCH**: lyrics claim, but pickle and remote code |
| `mrfakename/w2v-bert-2.0-music-lyrics-ctc` | MIT / personal | safetensors | ~600 M | Latin, kana/kanji, Hangul | MPS | self-reported CER 12.8 % | **yes** | **WATCH**: the only lyrics CTC model; unknown training data, trained on mixes |
| kotoba-whisper v2.x | Apache-2.0 | safetensors | 756 M | ja | Whisper ports | ReazonSpeech CER | no | **WATCH**: Japanese only |
| Moonshine | MIT (en); CJK models NC | safetensors | 27-245 M | partial | ONNX | — | no | **SKIP** |
| Whisper zh lyrics fine-tunes, MERT | NC | — | — | — | — | — | — | **SKIP**: NC |
| whisper.cpp + Core ML encoder, WhisperKit | MIT | — | — | — | ANE / Metal | — | — | **WATCH**: runtimes, after a model is picked |

**VAD.** RMS on the separated vocals stem beats Whisper's own long-form segmentation on Jam-ALT (arXiv 2506.15514;
en/fr/de/es only).

| Candidate | Licence | Notes | Verdict |
|---|---|---|---|
| RMS energy on the vocals stem | — | We already compute it (`activity.py`) | **BENCH** as the VAD for the ASR fallback |
| Silero VAD v6.3 | MIT, ONNX ~2 MB, mlx and Core ML ports | Speech-trained; may clip held notes | **BENCH** against RMS and today's pyannote VAD |
| pyannote VAD (today, inside whisperx) | MIT, gated, `.bin` | Slow at high thread counts | Baseline |
| TEN VAD | Apache-2.0 plus non-compete terms | — | **SKIP**: licence |
| NeMo MarbleNet v2, WebRTC VAD, fsmn-vad | various | Speech-trained, telephony or zh only | **SKIP / WATCH** |

**Language ID.** Lyrics text is almost always known, so text LID decides.

| Candidate | Licence | Verdict |
|---|---|---|
| Script histogram + lingua (today) | Apache-2.0 | **Keep**: deterministic, 3 ms, no weights |
| GlotLID | Apache-2.0, fastText `.bin` | **WATCH**: a second opinion for mixed-script lyrics |
| Whisper LID (today) / Qwen3-ASR LID | MIT / Apache-2.0 | Keep Whisper's; Qwen's comes free if Qwen3-ASR wins |
| fastText lid.176, NLLB LID | CC-BY-SA / CC-BY-NC | **SKIP** |
| `facebook/mms-lid-*` | CC-BY-NC | **SKIP** |
| SpeechBrain VoxLingua107 | Apache-2.0, `.ckpt` | **WATCH**: speech-trained |

## 4. Forced alignment

Every number below except the lyrics-research rows is on speech; singing is harder (held vowels, melisma).

| Candidate | Licence / publisher | Format | Size | Langs | Mac path | Published accuracy | CTC? | Verdict |
|---|---|---|---|---|---|---|---|---|
| `HUBERT_ASR_LARGE`, **today (en)** | MIT (torchaudio) | torchaudio bundle | 0.3 B | en | MPS | our W10 numbers above | yes | Baseline |
| `HUBERT_ASR_XLARGE` / `facebook/hubert-xlarge-ls960-ft` | MIT / Apache-2.0, Meta | bundle; safetensors on HF | 1 B | en | MPS | already calibrated in `lexical.CALIBRATED`; never run as default on MPS end to end at W10 | yes | **BENCH**: runs with today's harness and gates, no code |
| `Qwen/Qwen3-ForcedAligner-0.6B` (+ `-hf`) | Apache-2.0 / Qwen | safetensors | 1.84 GB bf16 | all 4 (11) | mlx-community bf16/8/4-bit | speech AAS zh 33.1, en 37.5, ja 42.2, ko 37.2 ms (NFA ~130, WhisperX ~133) | **no** (80 ms timestamp bins, 5 min per call) | **BENCH (separate workstream)**: timing only; gates still need a CTC bundle |
| Larger Qwen3-ForcedAligner | — | — | — | — | — | — | — | **Does not exist**: the Qwen org publishes only 0.6B and 0.6B-hf |
| `17slever17/Qwen3-ForcedAligner-Ultra` | Apache-2.0 / **personal fine-tune** | safetensors + local head | ~0.9 B | all 4 | inherits Qwen | self-reported MAE 124.95 → 34.95 ms | no | **WATCH (separate workstream)**: self-reported only |
| `17slever17/Nemotron-3.5-ForcedAligner-Ultra-V2` | OpenMDW-1.1 (base) / **personal, not NVIDIA**; 3 days old | safetensors **plus two pickle `.pt` heads**, runtime is a personal wheel | ~0.8 B | all 4 | fast path CUDA bf16 only | self-reported start MAE 22.1 ms, 92.6 % within 50 ms | likely internal, exposure unverified | **WATCH (separate workstream)**: sandbox only; pickle heads and an unvetted wheel |
| NeMo Forced Aligner + `nvidia/parakeet-ctc-0.6b/1.1b` (en), `parakeet-tdt_ctc-0.6b-ja` | Apache-2.0 tool, CC-BY-4.0 models / NVIDIA | `.nemo` (pickle inside), safetensors for parakeet-ctc | 0.6-1.1 B | en, ja; no ko | CPU; MPS unverified | NFA speech AAS ~108-123 ms | yes | **WATCH**: real CTC, but NeMo stack on Mac and no ko |
| `reazon-research/japanese-wav2vec2-large-rs35kh` | Apache-2.0 / ReazonSpeech org | **safetensors** | 0.3 B | ja (native script, 35 k h) | MPS | speech CER on card | yes | **BENCH**: ja is our weakest lane (82 % syllables) and this is the best-sourced ja CTC model |
| `jonatasgrosman/wav2vec2-large-xlsr-53-*` (zh, ja) | Apache-2.0 / personal, widely used | `.bin` | 0.3 B | zh, ja | MPS | — | yes | Today's ja model; zh is the unrouted fallback W10 beat with `MMS_FA` |
| `kresnik/wav2vec2-large-xlsr-korean` | Apache-2.0 / personal | safetensors | 0.3 B | ko | MPS | — | yes | **WATCH**: the only commercial-OK ko CTC; W10 kept `MMS_FA` over it |
| `MMS_FA`, `facebook/mms-1b-all`, `mms-300m`, MMS forced-aligner forks | **CC-BY-NC-4.0** / Meta, personal | bin / safetensors | 0.3-1 B | all 4 | MPS | — | yes | **SKIP** for new use (NC); today's zh/ko route stays under the owner's exception |
| `nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B` | OpenMDW-1.1 / NVIDIA | safetensors | 34 B (4.3 B active) | 40 | none | — | CTC head | **SKIP**: far too large |
| wav2vec2-large-960h-lv60-self | Apache-2.0 / Meta | `.bin` | 0.3 B | en | MPS | — | yes | **SKIP**: on par with HuBERT-L |
| ctc-forced-aligner, CTC-segmentation, WhisperX align | BSD / Apache | — | — | any CTC | — | — | uses CTC | **WATCH**: CTC-segmentation could skip ad-libs and repeats; the rest duplicates what torchaudio already does |
| Montreal Forced Aligner | MIT code, CC-BY-4.0 models | Kaldi | small | en, zh, ja, ko | CPU (conda) | speech reference | no (GMM-HMM) | **SKIP**: heavy toolchain, no emissions for gates |
| Lyrics research aligners (Stoller 2019, Gupta, Vaglio, Huang 2022, Spotify 2023, HCLAS-X) | mostly no public weights or no licence | — | — | mostly en | — | Jamendo AAE 0.15-0.82 s | — | **SKIP**: none shippable; our W10 Jamendo AAE (70.6 ms) is already below all of them |
| Lyrics-trained MMS forks (echora, NextFire karaoke-ja, nguyenvulebinh) | NC | — | — | — | — | — | yes | **SKIP**: NC, though echora is trained on separated stems |
| `wellCh4n/lyric-aligner` | Apache-2.0, custom code | — | — | zh/en | — | own F1 within 80 ms ≈ 96 % (Opencpop) | — | **WATCH**: note-level refinement idea, remote code |

## 5. Pitch, key and text tools

| Stage | Candidate | Licence | Verdict |
|---|---|---|---|
| Key shift | Rubber Band R3 ("finer") vs R2 ("faster") | GPL-2.0+ (owner-approved, through ffmpeg) | **BENCH (small)**: check which engine ffmpeg's filter runs; R3 is better on vocals but costs more CPU |
| Key shift | Signalsmith Stretch | MIT | **WATCH**: licence-clean rival if GPL ever matters |
| Key shift | SoundTouch, élastique, neural shifters | LGPL / commercial / none mature | **SKIP** |
| Key detection | today's KS chroma; Essentia (AGPL), madmom models (NC) | — | **Keep today's** |
| Romanization | pypinyin, cutlet + unidic-lite, RR, uroman (today) | MIT / MIT-style | **Keep**: pykakasi is GPL; g2pK, CharsiuG2P weights and korean-romanizer add licence questions for no measured gain |

## 6. Verdicts and ranking

Ranked by expected quality or pick-to-ready gain per hour of bench time. Arms the separate timing/ASR workstream owns
are excluded.

| Rank | Arm | Why | Bench time |
|---|---|---|---|
| 1 | **sep-duality**: MelBand Duality v1 and the musetric student vs Kim MelBand, MLX/MPS | Stems feed alignment, ASR and the TV track; +0.3 to +1 dB vocals is the largest quality step with a clean licence | ~1.5 h |
| 2 | **align-ja**: `reazon-research/japanese-wav2vec2-large-rs35kh` vs today's ja bundle | ja is the weakest lane (89.66 % lines, 82.03 % syllables); safetensors, official org, CTC so gates keep working | ~0.5 h (+ a calibration row) |
| 3 | **sep-cpu**: SCNet XL IHF vs htdemucs on CPU | Directly moves the warm-CPU pick-to-ready key result: about half htdemucs' CPU time with better vocals | ~1.5 h |
| 4 | **align-en-xl**: `HUBERT_ASR_XLARGE` vs `HUBERT_ASR_LARGE` on MPS | Zero code: calibrated, and the harness takes `--model`. Small expected gain, so cheap to settle | ~0.7 h |
| 5 | **asr**: whisper-large-v3-turbo (mlx-whisper) and Qwen3-ASR 0.6B/1.7B (MLX) vs Whisper base | First WER we have ever measured; Qwen3-ASR halves Whisper-v3's Chinese singing WER; MLX takes ASR off the Mac's CPU | ~1.5 h |
| 6 | **vad**: RMS on stem and Silero v6.3 vs pyannote, inside the ASR fallback | Speed of the fallback path; quality judged by the ASR arm's WER | ~0.5 h |
| 7 | **shift**: rubberband R3 vs R2 | Per-key render time and a listening check | ~0.3 h |
| 8 | **sep-ceiling**: Leap Xe (reference only, not shippable) | Tells us how far below the public ceiling the shippable pick is | ~0.7 h |

**Today's choice is already best for:** language ID (script + lingua), instrumental detection (alignment gaps on the
stem; no model needed), key detection, romanization, and the zh/ko alignment route (W10 measured `MMS_FA` above the
Apache-2.0 CTC alternatives, under the owner's licence exception).

## 7. Bench plan for the M5 Pro

**Datasets.**

- **3 fixed songs** (`tfr-chosen`, `tfr-flyaway`, `tfr-mayday`): the only songs with the artist's stems, so the only
  SI-SDR truth. `docs/benchmarks/fetch.py` + `prepare.py`, as `bench-3955.sh` does.
- **Jamendo 20** (en, measured word and line onsets) and the 9 authored-caption songs: `jamendo.py`, `truth.py`.
- **zh/ja/ko set**: the AMLL TTML songs (zh 4, ja 2, ko 1) via `amll.py`. Thin for ja and ko. Every CJK arm reports
  per song, and a ja/ko win needs a larger set before it flips a default.

**Metrics.**

- **Stems**: SI-SDR on the 3 fixed songs. The stem-quality proxy on the rest of the corpus is the alignment harness'
  own metrics on stems made by that separator (line ±500 ms, word ±100/±300 ms, AAE, gross lines).
- **Alignment**: onset error (±100/±300 ms, AAE), lines ±500 ms, wrong texts published.
- **ASR**: WER (en) and CER (zh/ja/ko) against the truth lyrics.
- **All arms**: RTF, peak RAM (`/usr/bin/time -l`), and pick-to-ready through `dev.sh` on the 3 fixed songs.
- **Correctness**: the #3955 checks. Stems finite, above -50 dBFS, within 0.05 s of the input length; every pick
  ready.

**Entry point.** One script modelled on `docs/benchmarks/stem-separation/scripts/bench-3955.sh`, to be built:
`docs/benchmarks/model-survey/bench-models.sh <arm>`. Each arm runs `dev.sh --no-start`, fetches its data, warms,
measures, runs pick-to-ready where the arm changes the pick path, and writes `results-<arm>.md` with a GO/NO-GO
against the bar below.

- `BENCH_OUT` is honoured as in #3955.
- Weights are fetched by the arm itself on the owner's Mac, never committed.
- Pickle checkpoints are converted to safetensors first.

| Arm | One command | Data | Bar to GO | Est. time (M5 Pro) |
|---|---|---|---|---|
| sep-duality | `bash docs/benchmarks/model-survey/bench-models.sh sep-duality` | 3 fixed songs (SI-SDR, pick); corpus stems → e2e proxy | vocal and inst SI-SDR ≥ Kim on all 3 songs; e2e proxy not worse; ≤ 2x Kim's time | 1.5 h |
| align-ja | `bash docs/benchmarks/model-survey/bench-models.sh align-ja` | AMLL ja (+ zh, ko unchanged as a control) | ja syllables ±300 and lines ±500 up; 0 wrong texts published; gate calibration row recorded | 0.5 h |
| sep-cpu | `bash docs/benchmarks/model-survey/bench-models.sh sep-cpu` | 3 fixed songs on CPU, pick-to-ready warm | SI-SDR ≥ htdemucs on all 3; pick-to-ready down | 1.5 h |
| align-en-xl | `bash docs/benchmarks/model-survey/bench-models.sh align-en-xl` (wraps `e2e.py --level run_align --modes all --model HUBERT_ASR_XLARGE --gates gates/w10.yaml`) | Jamendo 20 + captions + 3 fixed | W10 gates pass; Jamendo word ±100 up; per-song time recorded | 0.7 h |
| asr | `bash docs/benchmarks/model-survey/bench-models.sh asr` | 3 fixed + Jamendo 20 + AMLL, vocals stems | WER/CER below base on every language; no babble refusals; RTF recorded | 1.5 h |
| vad | `bash docs/benchmarks/model-survey/bench-models.sh vad` | same as asr | WER not worse than pyannote VAD; fallback time down | 0.5 h |
| shift | `bash docs/benchmarks/model-survey/bench-models.sh shift` | 3 fixed songs, ±1/±3/±5 semitones | render time per key; files kept for a listening check | 0.3 h |
| sep-ceiling | `bash docs/benchmarks/model-survey/bench-models.sh sep-ceiling` | 3 fixed songs | reference row only, never a default | 0.7 h |

Run one arm at a time: parallel alignment runs thrash. The script is not built yet. Building it is one follow-up PR
(size M): the separation arms reuse `bench_3955.py` with an `audiosep` engine, and the alignment arms wrap `e2e.py`.
Only `align-en-xl` can run today without it.
