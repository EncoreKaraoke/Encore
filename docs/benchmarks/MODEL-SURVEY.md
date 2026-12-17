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
- **Trust.** Official org over personal upload; safetensors or ONNX over pickle (`.ckpt`, `.pth`, `.bin`, `.nemo`);
  no `trust_remote_code`. The bench refuses a pickle-only candidate outright, except torchaudio's own pipeline
  bundles, which the worker already loads (§7).

Qwen3-ForcedAligner, Nemotron-3.5-ForcedAligner-Ultra-V2 and Cohere Transcribe 2.0 are already being vetted and benched
in a separate timing/ASR workstream. They are surveyed below so the picture is complete. Their timing benches stay
there; Cohere Transcribe 2.0 also runs in this plan's `asr` arm, for its WER/CER on sung lyrics.

## 1. The stack today

| Stage | Model today | What selects it | Measured |
|---|---|---|---|
| Stem separation | CPU/CUDA: `htdemucs` (demucs 4.0.1, `--two-stems=vocals --shifts 0`). Mac: MLX `melband-kim-vocal-2` (`mlx-community/mel-roformer-kim-vocal-2-mlx`) since #4060; MLX htdemucs before. Optional: `bs-roformer-1297` CLI, `audio-separator` zoo | `build_separator` (`adapters/separate.py`): job engine first, else backend (`resolve_backend`: `mlx` on Apple silicon with demucs-mlx). Core default `demucs/htdemucs`, roformer upgrade off; Mac dispatch sends melband with no roformer upgrade (#4060) | tfr-flyaway (194 s), M1 Pro: melband Metal 107.8 s, inst/vocal SI-SDR 17.35/10.42 dB; roformer CPU 432.0 s, 17.37/10.46; htdemucs MPS 28.2 s, 14.79/7.69; htdemucs CPU 92.1 s, 14.79/7.68 (stem-separation README). M5 Pro, 3 fixed songs (#3955): melband median separation 0.16x of song length against roformer CPU 1.58x, pick-to-ready 0.28x against 2.30x, median instrumental SI-SDR 17.35 against 17.37 dB (stem-separation README, "Results — M5 Pro") |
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
| `CohereLabs/cohere-transcribe-2.0` / `-nano` | Apache-2.0 / Cohere Labs | safetensors, no custom code | 2 B / 450 M | yes | MLX (mlx-audio), Core ML, GGUF | FLEURS CER zh 6.84, ja 2.28, ko 2.28; no singing set | CTC-trained timing head, vocabulary CTC unverified | **BENCH**: `asr` arm (WER/CER, own venv for transformers 5.27); timing in the separate workstream |
| distil-whisper large-v3 / v3.5 | MIT | safetensors | 756 M | en only | MLX | — | no | **SKIP**: no CJK |
| `nvidia/parakeet-tdt-0.6b-v3` | CC-BY-4.0 / NVIDIA | safetensors (transformers `ParakeetForTDT`) beside the `.nemo` | 0.6 B | 25 European languages; no zh/ja/ko | MLX (Parakeet) | strong English | TDT, no | **BENCH**: `asr` arm, en songs only; the `.nemo` is never fetched |
| Parakeet TDT 0.6b v2, Canary 1b-flash/v2/qwen-2.5b | CC-BY-4.0 / NVIDIA | `.nemo` | 0.6-2.5 B | no zh/ja/ko | MLX (Parakeet) | strong English | TDT, no | **SKIP**: no CJK |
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
| Key shift | Rubber Band R3 ("finer") vs R2 ("faster") | GPL-2.0+ (owner-approved, through ffmpeg) | **BENCH (small)**: ffmpeg 7.1's `rubberband` filter has no engine option, so the worker runs R2 today (`pitchq=quality` is an R2 setting). R3 needs the `rubberband` CLI or the library called directly; it is better on vocals but costs more CPU |
| Key shift | Signalsmith Stretch | MIT | **WATCH**: licence-clean rival if GPL ever matters |
| Key shift | SoundTouch, élastique, neural shifters | LGPL / commercial / none mature | **SKIP** |
| Key detection | today's KS chroma; Essentia (AGPL), madmom models (NC) | — | **Keep today's** |
| Romanization | pypinyin, cutlet + unidic-lite, RR, uroman (today) | MIT / MIT-style | **Keep**: pykakasi is GPL; g2pK, CharsiuG2P weights and korean-romanizer add licence questions for no measured gain |

## 6. Verdicts and ranking

Ranked by expected quality or pick-to-ready gain per hour of bench time. Arms the separate timing/ASR workstream owns
are excluded.

The bench downloads only from an official org, only safetensors or ONNX, and never runs remote code; torchaudio's
own bundles load as the worker loads them (§7). Six arms pass that rule, and two have no candidate that does. The
refused arms keep their rank, so it is clear what the rule costs.

| Rank | Arm | Why | Bench time | Under the trust rule |
|---|---|---|---|---|
| 1 | **sep-duality**: MelBand Duality v1 and the musetric student vs Kim MelBand | Stems feed alignment, ASR and the TV track; +0.3 to +1 dB vocals is the largest quality step with a clean licence | ~1.5 h | Runs the two musetric students as ONNX (vocals, and kara2) against melband and htdemucs. Duality v1 itself stays refused: a personal `.ckpt`, and its ONNX build is a re-export by another publisher |
| 2 | **align-ja**: `reazon-research/japanese-wav2vec2-large-rs35kh` vs today's ja bundle | ja is the weakest lane (89.66 % lines, 82.03 % syllables); safetensors, official org, CTC so gates keep working | ~0.5 h (+ a calibration row) | Runs |
| 3 | **sep-cpu**: SCNet XL IHF vs htdemucs on CPU | Directly moves the warm-CPU pick-to-ready key result: about half htdemucs' CPU time with better vocals | ~1.5 h | **Refused**: `.ckpt` only, personal release |
| 4 | **align-en-xl**: `HUBERT_ASR_XLARGE` vs `HUBERT_ASR_LARGE` on MPS | Calibrated, and the harness takes `--model`. Small expected gain, so cheap to settle | ~0.7 h | Runs: torchaudio's own bundle, loaded through the worker's aligner as `HUBERT_ASR_LARGE` is |
| 5 | **asr**: whisper-large-v3-turbo, Qwen3-ASR 0.6B/1.7B, Parakeet TDT 0.6b v3 (en) and Cohere Transcribe 2.0 vs the shipped Whisper base | First WER we have ever measured; Qwen3-ASR halves Whisper-v3's Chinese singing WER | ~1.5 h | Runs (transformers on MPS; the mlx-community ports are not official) |
| 6 | **vad**: RMS on stem and Silero v6 vs pyannote, inside the ASR fallback | Speed of the fallback path; quality judged by the ASR arm's WER | ~0.5 h | Runs (Silero is the ONNX file faster-whisper already ships) |
| 7 | **shift**: Rubber Band shipped settings vs formant-preserved vs R3 | Per-key render time, interval check and a listening check | ~0.3 h | Runs (R3 only where the `rubberband` CLI is installed) |
| 8 | **sep-ceiling**: Leap Xe (reference only, not shippable) | Tells us how far below the public ceiling the shippable pick is | ~0.7 h | **Refused**: personal, no licence, `.ckpt` |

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
- **All arms**: RTF and peak RAM (each model runs in its own process, so its peak is its own).
- **Pick-to-ready**: not measured by these arms. No candidate here is wired into the worker yet; a GO arm earns
  that wiring, and the #3955 pick phase measures it then.
- **Correctness**: the #3955 checks. Stems finite, above -50 dBFS, within 0.05 s of the input length.

**Entry point.** `docs/benchmarks/model-survey/bench-models.sh <arm>`, modelled on `bench-3955.sh`. It sets up the
worker (`dev.sh --no-start`), fetches and prepares the 3 fixed songs, and runs the arm in
[`bench_models.py`](model-survey/bench_models.py). The arm prints its table, writes `results-<arm>.md` and appends
one row per model to `results.jsonl` in `BENCH_OUT` (default `~/encore-bench-models`).

**The trust rule**, applied by `fetch` to every model the bench downloads:

- The publisher is an official org on the allowlist (`openai`, `Qwen`, `reazon-research`, `CohereLabs`, `nvidia`,
  `musetric` for its own Duality students). Personal accounts and re-uploads are refused.
- The weights are safetensors or ONNX (a graph and its external data file, run by onnxruntime's own kernels; no
  custom-op library is registered). Only those, config, vocabulary and template files are downloaded. A repo with
  neither is refused, and so is a download that turns out to hold a pickle.
- No remote code: a repo shipping `.py` files is refused, and so is any downloaded config, processor or
  tokenizer JSON with an `auto_map`. Every transformers model load passes
  `use_safetensors=True, trust_remote_code=False`, and every processor load `trust_remote_code=False`.
- The row records the resolved commit.
- The one pickle exception: torchaudio's own pipeline bundles (`HUBERT_ASR_LARGE`, `HUBERT_ASR_XLARGE`), a
  first-party publisher in the format the worker already ships, fetched and loaded by the worker's own aligner.

Models the worker already ships (the `shipped:` rows: Whisper base, its pyannote VAD, today's ja bundle, htdemucs
and, on a Mac, melband) load exactly as production loads them, as the baseline.

| Arm | One command | Data | Bar to GO | Est. time (M5 Pro) |
|---|---|---|---|---|
| align-ja | `bash docs/benchmarks/model-survey/bench-models.sh align-ja` | AMLL ja songs under the bench root, through `e2e.py --level run_align --modes truth,wrongtext` | ja syllables ±300 and lines ±500 up; gross 0; no wrong text published; then fit the candidate's own calibration row (`lift_gate.py`), since it runs on a provisional copy of the shipped ja row | 0.5 h |
| asr | `bash docs/benchmarks/model-survey/bench-models.sh asr` | 3 fixed songs' artist vocals + every Jamendo, caption and AMLL song with a vocals stem | WER/CER below shipped on every language the model covers, no song's text gone. Cohere runs in its own venv (transformers 5.27.1, built once under `BENCH_OUT`); the worker's venv is untouched | 2 h |
| asr-sizes | `bash docs/benchmarks/model-survey/bench-models.sh asr-sizes` | same as asr; the worker's own whisper path at `base`/`small`/`medium` × batch 4/8/16 (#4679 item 3: run it on a CUDA card) | a bigger default needs a lower WER/CER on every language at an RTF the device can afford; a batch pick needs the fastest RTF with the same text | 1 h |
| asr-beam | `bash docs/benchmarks/model-survey/bench-models.sh asr-beam` | same as asr; the worker's whisper `base`, batch 8, at beam 1/2/5 (#5738) | a lower beam needs the same text at a faster RTF (beam 1 and 2 measured and rejected: [05-worker.md](../arch/05-worker.md)) | not timed on the M5 Pro |
| queue | `bash docs/benchmarks/model-survey/bench-queue.sh` | the 3 fixed songs requested at once through core + worker, at `ENCORE_WORKER_CONCURRENCY=1` then `=2` (or any `BENCH_SETTINGS`) | #4679 item 1: auto 2 on mps if all 3 are ready sooner, every song ready, and swap does not grow | 1.2 h |
| vad | `bash docs/benchmarks/model-survey/bench-models.sh vad` | same as asr | WER/CER not worse than shipped; fallback time down | 0.5 h |
| shift | `bash docs/benchmarks/model-survey/bench-models.sh shift` | 3 fixed songs' vocals and instrumental, ±1/±3/±5 semitones | every check passes, every interval right, and it sounds better on vocals | 0.3 h |
| sep-duality | `bash docs/benchmarks/model-survey/bench-models.sh sep-duality` | 3 fixed songs' stem-built mix; the students as the ONNX core with the host-side STFT (n_fft 2048, hop 441, 1100-frame windows half-overlapped) their cards give | vocals and instrumental SI-SDR at or above melband's, every check passes; then wire the student into the worker and run `bench-3955.sh` for pick-to-ready | 1.5 h |
| align-en-xl | `bash docs/benchmarks/model-survey/bench-models.sh align-en-xl` | the recorded English set under the bench root, through `e2e.py --level run_align --modes truth,wrongtext --model <bundle>` | lines ±500 and Jamendo words up, gross 0, no wrong text published; time on MPS acceptable | 0.7 h |
| sep-cpu, sep-ceiling | `bash docs/benchmarks/model-survey/bench-models.sh <arm>` | — | exits 2 with the reason (§6) | — |

Run one arm at a time: parallel alignment runs thrash. `BENCH_CLIP=30` runs any arm on one 30 s clip as a dry run.
`bench-models.sh align-ja shift` runs several in turn and `bench-models.sh all` runs every arm above in order. An
arm whose dataset is not on the machine (no AMLL ja songs for align-ja, no English set for align-en-xl, no
reference stems for the rest) prints one `SKIPPED` line naming what is missing and how to fetch it, and the
next arm runs. The run ends with a summary of the arms that ran, were skipped, refused or failed, and exits 0
unless one failed.

**Dry runs** (2026-12-14, Linux arm64 CPU in the worker image, 8 threads, `BENCH_CLIP=30`, one `tfr-chosen` clip).
They prove each arm end to end. They are not readings: one 30 s clip decides nothing.

| Arm | What ran | Result |
|---|---|---|
| asr | shipped base, whisper-large-v3-turbo, Qwen3-ASR 0.6B and 1.7B, Parakeet TDT 0.6b v3, Cohere Transcribe 2.0 (own venv) | all six transcribed; WER 25.0 / 17.9 / 14.3 / 21.4 / 17.9 / 17.9 %; peak 1.2 / 5.1 / 5.1 / 12.2 / 3.3 / 13.6 GiB; no `.nemo` in the cache |
| vad | shipped pyannote, Silero v6 ONNX, RMS on the stem | all three ran; WER 25.0 / 25.0 / 17.9 % |
| align-ja | shipped bundle and reazon, loaded through the worker's own resolution | both load, emit on a 30 s clip and have a calibration row; no AMLL corpus on that host, so `e2e.py` did not run |
| shift | shipped R2 and formant-preserved (no `rubberband` CLI there, so no R3) | 18 renders, every interval right, every check passed |
| sep-duality | shipped htdemucs (no melband off a Mac), both musetric students on onnxruntime's CPU provider | vocals SI-SDR 6.46 / 8.86 / 8.50 dB, instrumental 12.1 / 14.3 / 14.0 dB; RTF 0.71 / 2.88 / 2.88; peak 1.2 / 2.4 / 2.2 GiB; every check passed |
| align-en-xl | `HUBERT_ASR_LARGE` and `HUBERT_ASR_XLARGE` through the worker's aligner | both emit 1500 frames on a 30 s clip and have a calibration row; peak 3.0 / 7.8 GiB; no English corpus on that host, so `e2e.py` did not run |
| sep-cpu, sep-ceiling | — | exit 2 with the reason |

## 8. Readings

### asr, Jamendo 20 (2026-12-14)

The `asr` arm as merged, on the 20 Jamendo songs' htdemucs vocals stems (en). The 3 fixed songs were not fetched
on that host, and it has no caption or AMLL songs, so this is English only.

- **Conditions:** Linux arm64 CPU in the worker image, 24 cores (torch saw 32 threads), torch 2.8.0 CPU,
  transformers 5.17.0 (Cohere: its own venv, 5.27.1). Host load 15 to 32 from other work. RTF on that box may
  read a little high.
- **No song lost:** every model returned text for all 20.

| Model | Revision | WER en | RTF | Peak RAM |
|---|---|---|---|---|
| shipped Whisper `base` | worker default | 37.8 % | 0.097 | 2.1 GiB |
| `openai/whisper-large-v3-turbo` | `41f01f3` | 48.3 % | 0.162 | 5.0 GiB |
| `Qwen/Qwen3-ASR-0.6B-hf` | `7f1569a` | 24.1 % | 0.573 | 4.9 GiB |
| `Qwen/Qwen3-ASR-1.7B-hf` | `bcd2b5b` | **21.8 %** | 0.694 | 12.0 GiB |
| `nvidia/parakeet-tdt-0.6b-v3` | `541d1f9` | 31.8 % | **0.089** | 3.3 GiB |
| `CohereLabs/cohere-transcribe-2.0` | `9a3e4a3` | **18.4 %** | 0.189 | 15.5 GiB |

On the same songs, Cohere decoded on fixed 30 s windows instead of its own quiet-point split reads 22.3 % at
RTF 0.262.

**Verdicts.** Turbo is worse than shipped on both WER and time: SKIP. Parakeet is the only candidate faster than
shipped, with 6 points less WER, but it has no zh/ja/ko. Cohere and Qwen 1.7B are the most accurate; Cohere is
the faster of the two.

### ASR fallback swap, end to end (2026-12-14)

Does a better transcript make the fallback publish better lyrics? `forced-alignment/scripts/asr_swap.py` runs
`e2e.py --level run_align` unchanged on the Jamendo 20 with the lyrics hidden (no captions and no provider text).
The search therefore goes straight to ASR, and each model's transcript serves that tier. The ladder then runs as
shipped: HuBERT-L alignment on the stem, then the envelope and confidence gates. The lexical lift exempts an ASR
text, since its words were heard on this audio.

- **Scoring:** the published words are paired to the truth words in order, by text. "Truth words timed" counts
  the pairs; the onset columns read their |error|. WER is on the published text.
- **Transcripts:** Whisper `base` runs through the worker's own transcriber, VAD included. Qwen and Cohere feed
  one segment per 30 s window, and the ladder re-splits them into lines (median line 2.4 s, against Whisper's
  2.9 s).
- **Timing:** ASR seconds come from a separate pass at 12 threads on 12 cores. The ladder ran at 8 threads on 8
  cores, with the stem's emissions read from disk for all three, so it pays only the text-dependent work.

| ASR text | Ready | WER (published) | Truth words timed | Median | p90 | ±100 ms | ±300 ms | ASR s/song | Ladder s/song |
|---|---|---|---|---|---|---|---|---|---|
| Whisper `base`, today | 19/20 | 43.0 % | 3433 / 5693 | 40 ms | 183 ms | 81.9 % | 92.0 % | 24.3 | 5.6 |
| Qwen3-ASR 0.6B | 19/20 | 31.1 % | 3769 / 5693 | 40 ms | 200 ms | 81.0 % | 91.6 % | 41.7 | 5.8 |
| Cohere Transcribe 2.0 | **20/20** | **22.5 %** | **4598 / 5693** | 39 ms | 165 ms | 82.3 % | 93.1 % | 33.0 | 6.8 |

- **Ready:** the one song Whisper and Qwen miss ("The One") ends no-lyrics. The envelope gate refused their text
  (r = 0.21), and Cohere's passed.
- **Timing accuracy:** onset error on the words each model got right is the same for all three (median 39 to 40
  ms). The gain is in how many words are right: Cohere times 1165 more truth words than Whisper, 20 % of the
  song.
- **Pick-to-ready:** Qwen 0.6B adds about +17.6 s a song and Cohere about +9.9 s, measured as ASR plus ladder
  seconds against Whisper's. In the worker, ASR runs beside the stem's emission pass, so part of that may
  overlap; these are the sequential upper bounds. Cohere needs about 15 GiB of RAM, against Whisper's 2.
