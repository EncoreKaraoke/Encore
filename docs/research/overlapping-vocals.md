# Overlapping vocals: showing every concurrent line at once

Research for #5790. Main at `2be42f467`, December 2026. Evidence only: no product code changes. The proposal that
follows from it is filed separately and linked from #5790.

**The question.** When the lead, ad-libs, backing vocals or a duet partner sing at the same time, can Encore show and
highlight every concurrent line at the same time, accurately? What would it take, and what does it cost?

## 1. Answer in short

Two rounds. Round 1 (§5.1-5.4) measured MedleyVox clips and three full songs. Round 2 (§5.5) re-scored every arm on
**7 full songs with human-checked truth** for 104 backing spans. **Round 2 reverses round 1's headline**, and the
direction below is round 2's.

- **Today's single path already times bracketed backing well, but in sequence.** It decodes the backing words where
  the sheet puts them, inside one monotone path, and starts 84 % of backing spans within 1 s of the human edge
  (median 0.16 s; 0.51 s on the truly concurrent ones). But it can never show two lines at once: 0 of 29 concurrent
  spans come out concurrent.
- **A separate decode of the lead alone (with the worker's `<star>` column) supplies the concurrency, and helps the
  lead.** Pairing today's backing times with a starred lead-only path puts 19 of 29 concurrent spans on screen
  together with their lead, with 15 false of 49 solo spans (56 % precision). On the labels that rest on human edges
  only, it finds 13 of 15, with 10 false of 42. This rule was designed after the per-voice path failed (post hoc,
  §8). Lead onsets improve over 7 songs (MAE 0.26 → 0.19 s;
  within 0.3 s 89 → 93 %), though not on every song.
- **A backing voice decoded as its own path over the whole song fails.** On full songs a few backing words have nothing
  to anchor them, and the path lands on the lead singing similar sounds: median onset error 32 s (12 s with
  `<star>`). Round 1's 74 % within 0.3 s held only on 20-second clips where both voices sing densely. Re-decoding
  each backing span in a ±2 s window around today's placement is also worse (median 1.6 s).
- **No karaoke split helps.** 10 lead/backing models (UVR MDX/VR, BVE, the Mel and BS RoFormers) on the same 7 songs:
  the best one's backing stem times spans at a median 0.60 s (61 % within 1 s), worse than today's path. They cost
  0.4-8.7x song length on CPU, and the weights are GPL-3.0 at best (anvuew), otherwise unlicensed or non-commercial.
- **Diarization doesn't solve it** (Nemotron recall 0.22, blind to self-harmony; pyannote needs a gated token and was
  not run). **Echoes stay hard**: today's path, the best arm, still puts tfr-mayday's echo lines 2.2 s off (median).
  In round 1, over 7 echo and call-back lines × 4 arms, only 4 of the 28 onsets came within 0.3 s (§5.3).
- **Direction:** voices and backing become first-class in the lyric document. The backing keeps the time today's path
  gives it (or the source's own time, from TTML `x-bg`), and the lead is also decoded alone with `<star>`. A backing
  line is shown as concurrent where its span overlaps the lead's. No new model, no separation. §6 and §7 have the
  details and what was rejected.

## 2. What Encore does today: one voice at every layer

| # | Assumption | Where | Effect on concurrent lines |
|---|---|---|---|
| 1 | One monotone CTC path per song | `worker/encore_worker/domain/lyrics/generate.py` `generate()`; [04-alignment §2, §4](../arch/04-alignment.md) | Two lines sung together can't share frames; the path spends one line's frames on the other ("the damage is on everything after it", 04-alignment) |
| 2 | One backwards word start makes the document unusable | `domain/lyrics/measure.py` (`out_of_order`), `report.py` (`usable`); invariant XA-08 | A backing line starting inside the lead line drops the whole song to line sync or the next text |
| 3 | Overlapping lines are clamped | `generate.remapped`, `generate.trimmed`, `steps/align_geometry.py`; XA-07 | Overlap is treated as an error and the neighbour's end is pulled back |
| 4 | One vocals stem | `adapters/separate.py` (`--two-stems=vocals`) | Lead, ad-libs, harmonies and duet partner share one file |
| 5 | Analysis is mono 16 kHz | `adapters/ml.py` (`load_audio_mono_16k`) | Stereo placement is dropped before any model sees it (the published stems are stereo) |
| 6 | One `part` per line, exactly two parts | `domain/lyrics/attribute.py` | A line is never "both"; three voices fall back to one colour |
| 7 | One lyric per LRC stamp | `adapters/lrclib.py` | A second line on the same stamp is dropped |
| 8 | Singer markup is stripped | `domain/lyrics/clean.py` (`<v>` tags, speaker dashes), `nonlyric.py` (`[Chorus: X]`), `adapters/lrcmux.py` | Every singer label a source carries is lost at the adapter |
| 9 | Backing labels are text-only | `domain/lyrics/parts.py` `labelled` (`aside`, `echo`) | Asides keep the lead decode's times, in sequence |
| 10 | TV and phone light one "now" line | `core/src/lib/tv/stage/lyricsEngine.ts` `lineAt`, `lyric-look.ts` `shownLines`, `LyricRow.svelte`; phone `core/src/lib/client/turn/singing.ts` `lyricAt` | A concurrent line can't be lit until the first ends |
| 11 | The TV wire drops `aside`/`echo` | `core/src/lib/server/tv/lyric-doc.ts`, `contract/state.ts` `LyricLine` | Proposal 48's smaller, dimmer backing words aren't drawn on the new TV stage |
| 12 | The bench scores one voice | `docs/benchmarks/forced-alignment/scripts/amll.py` drops `x-bg`; `e2e_lib.highlight_seconds` lights one word | Accuracy can't reward a second line today |

Prior work: [proposal 48](../proposals/48.md) found that synced sheets carry backing as **brackets, not overlapping
timestamps** (14 of 20 LRCLIB songs bracket backing; 0 of 60 sheets put two lines on one stamp). It labels brackets for
display only. Proposal 35's ungated speaker-embedding measurement failed its gate. Same-singer and different-singer
distances overlapped, and coloured duets were 37-50 % right (forced-alignment LOG, "Voices"). The W5 ad-lib arm
(holding asides out of the decode) was a wash and ships off.

## 3. Where who-sings-what can come from

| Source | Timing | Who sings | Usable |
|---|---|---|---|
| Apple-style TTML ([Apple asset guide](https://help.apple.com/itc/videoaudioassetguide/en.lproj/static.html)) | Line or word | `ttm:agent` (person / group / other) per line; `<span ttm:role="x-bg">` for backing inside the line. "Timing for different agents may overlap, but timing for a single agent must not" | When a user supplies it |
| [amll-ttml-db](https://github.com/amll-dev/amll-ttml-db) | Word, reviewed to ±100 ms | Agents `v1`, `v2`, `v1000` (group), `x-bg` ([format spec](https://github.com/amll-dev/amll-ttml-db/wiki/%E6%A0%BC%E5%BC%8F%E8%A7%84%E8%8C%83)) | Markup is CC0; lyric text stays the publishers'. Fetch on demand, never bundle. The AMLL player is AGPL-3.0, so write our own parser |
| Enhanced LRC ([A2 word tags](https://en.wikipedia.org/wiki/LRC_(file_format))) | Line, optional word | `M:` / `F:` / `D:` prefixes (Walaoke extension); backing only as `( )` text | Yes |
| [LRCLIB](https://lrclib.net/docs.md) | Line; word in the new `lyricsfile` | `( )` text only; whether `lyricsfile` carries singers is undocumented | Yes (open API, no data licence stated) |
| Genius headers (`[Chorus: A & B]`) | None | Section-level credit | No: scraping only |
| Spotify, NetEase, QQ | | | No: [terms forbid it](https://developer.spotify.com/terms) or unofficial APIs only |

The bench's own AMLL songs already carry real concurrency truth (`amll-zh-guangnian-zhiwai`: 4 `x-bg` spans;
`amll-ja-yoru-ni-kakeru`: agents v1 and v2), but `amll.py` drops it today.

## 4. Options surveyed

### 4.1 Speaker diarization on singing

| Model | Licence | Overlap | Singing evidence |
|---|---|---|---|
| pyannote speaker-diarization-3.1 / segmentation-3.0 | MIT, **gated** (HF token) | Up to 2 at once | FruitsMusic (ISMIR 2024, Table 3): DER 92.9 % on mixes, 69.9 % on separated vocals; after in-domain tuning 91.3 % on mixes and 50.3 % on separated vocals; human 22.7 % on mixes ([paper](https://arxiv.org/abs/2409.12549)) |
| pyannote community-1 | CC-BY-4.0, gated | Yes (regular output) | None found. pyannote 4.0 removed the overlapped-speech pipeline ([changelog](https://github.com/pyannote/pyannote-audio/blob/main/CHANGELOG.md)) |
| Nemotron-3-Diarization | OpenMDW-1.1 (permissive), ungated, safetensors | Up to 8 at once | None published; **measured here** (§5.1) |
| Streaming Sortformer v2 | CC-BY-4.0 | 4 | None found |
| DiariZen, Sortformer v1, ECAPA2, VoicePalette | CC-BY-NC-4.0 weights | | Out: non-commercial |
| SpeechBrain ECAPA, WeSpeaker, 3D-Speaker, sherpa-onnx | Apache-2.0 | No (one label per segment) | ECAPA beat WavLM as a singer embedding on FruitsMusic |

The strongest recent singing result skips frame-level diarization. It clusters lyric **lines** by singer on
lead-isolated vocals, then smooths along the song. It reaches B3-F1 0.70 (Table 2), against 0.39 for a commercial
speech diarizer (§6.6). It *excludes* lines sung by several singers (16.4 % of lines, §3) as an open problem
([Ng 2026](https://arxiv.org/abs/2611.33247)). An end-to-end duet diarizer reached DER 23.4 (Table 2), but only with
1,027 h of in-house singing data (§4.1, Table 1) and no released weights
([Munakata et al., Interspeech 2024](https://arxiv.org/abs/2406.16315)).

### 4.2 Lead vs backing separation

- **Demucs has no backing-vocal stem** (htdemucs, htdemucs_ft, htdemucs_6s; the repo was archived in January 2025).
- **Karaoke models** split "lead" from "everything else". Run on an existing vocal stem, the "instrumental" output is
  the backing vocals ("extract vocals first", [MVSEP](https://mvsep.com/algorithms)).

| audio-separator file | Weights licence | MVSEP lead SDR | Notes |
|---|---|---|---|
| `bs_roformer_karaoke_anvuew.ckpt` | GPL-3.0 ([card](https://huggingface.co/anvuew/karaoke_bs_roformer)) | 10.23 | 204 MB `.ckpt` pickle, which the worker's model-trust rule (safetensors or ONNX only) refuses without an exception; the only top-tier karaoke model with an explicit open licence |
| `bs_roformer_karaoke_frazer_becruily.ckpt` | none; author: non-commercial only | 10.06-10.10 | Rated best at doubles and unusual panning |
| `mel_band_roformer_karaoke_*` (aufr33/viperx, gabox, becruily) | not stated or non-commercial | 9.3-9.8 | 0.9-1.7 GB; backing SDR 4.7-5.6 dB when run on vocals |
| `UVR_MDXNET_KARA_2.onnx` | not stated | 4.7 | 53 MB ONNX, cheap |

Source: [MVSEP lead/back leaderboard](https://mvsep.com/quality_checker/leaderboard/lead_back_vocals/?sort=lead).

- **What "lead" means to these models.** Their author says ad-libs over the lead, both singers of a simultaneous duet
  and doubled leads all count as lead. Only "true background vocals" are split off (quoted in the community
  separation guide). So a karaoke split can see lead + harmony, but it shouldn't see lead + ad-lib or singer A +
  singer B. We measured how often that holds (§5.1).
- **Multi-singer separation** (MedleyVox, duet diffusion, male/female RoFormers): the best public MedleyVox score is
  about 6.9 dB. Male/female models can't split singers who alternate.

### 4.3 Cheap overlap signals

- **Voice activity** (Silero, webrtcvad, pyannote) says "a voice", not "how many".
- **Single-pitch trackers** (CREPE, RMVPE, SwiftF0) show a second voice only indirectly. They show nothing for unison
  doubles. Multi-pitch (Basic Pitch) sees harmonies but not doubles.
- **Stereo mid/side** on the stereo vocal stem: wide or doubled backing raises the side energy. It costs nothing and
  is measured in §5.1.

### 4.4 Aligning several lyric streams

- **No standard aligner aligns two transcripts jointly.** torchaudio `forced_align` takes one target sequence
  ("only supports batch_size==1", [docs](https://docs.pytorch.org/audio/main/generated/torchaudio.functional.forced_align.html)).
  WhisperX says overlapping speech "is not handled particularly well" ([README](https://github.com/m-bain/whisperX)).
- **The workable route** is one decode per stream, each monotone, over shared emissions or over each stream's own
  stem. A `<star>` wildcard absorbs audio the stream doesn't cover; the worker already has it as `ml.starred`.
- **Research aligners** reach about 0.2 s mean onset error on English polyphonic benchmarks
  ([Durand et al. 2023](https://arxiv.org/abs/2306.07744); [Gupta et al. 2020](https://arxiv.org/abs/1909.10200)).
  None evaluates overlapping lines as their own case.

### 4.5 How products show it (needs only, not a design)

- **Apple Music Sing** puts duet singers on opposite sides. Background vocals "animate independently from the main
  vocals" as a smaller line under the main one ([Apple Newsroom](https://www.apple.com/newsroom/2022/12/apple-introduces-apple-music-sing/)).
  AMLL draws one background line per main line at 70 % size and 40 % opacity, shown only while its parent is active.
- **Karaoke** (Smule, KaraFun, CD+G discs, Joysound/DAM) uses a colour per singer and a "both" colour, with a key
  at song start.
- **SingStar, UltraStar** (`P1`/`P2`) and **Rock Band** use lanes per singer. Even three-part harmony shows only two
  lyric rows, and identical text is shown once.
- **Subtitles** ([BBC guidelines](https://www.bbc.co.uk/accessibility/forproducts/guides/subtitles/)): colour per
  speaker, at most two lines, and keep eye travel short. [WCAG 1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html):
  colour is never the only cue.

Needs these imply for the design review:

- A line knows its voice (more than two, plus "together") and whether it is backing to another line.
- Every concurrent line can be lit at once, each on its own timing.
- Backing reads as secondary but stays readable from across the room.
- Rows stay few, and identical concurrent text is shown once.
- Who-sings-what has at least two cues, never colour alone.

## 5. Experiments

All runs were offline, in the worker image on a shared 32-core aarch64 host, niced, with Encore's own aligner
(`HUBERT_ASR_LARGE`, the vendored decoder) at default settings. No quality setting was lowered. Audio and models stayed
out of the repo.

**Songs and truth.**

- **MedleyVox** ([Zenodo](https://zenodo.org/record/7984549), evaluation only) gives real MedleyDB songs as
  isolated per-singer stems, in "duet" and "main vs rest" segments.
  - We used one segment per song: 33 segments from 21 distinct songs (some songs appear in both categories), 7 min,
    118 per-singer lines.
  - Truth comes from each singer's own isolated stem: faster-whisper large-v3 transcribes it, lines split at pauses of
    0.6 s or more, then Encore's aligner times them on that stem.
  - Concurrency truth is frame-level: two or more stems above -40 dBFS.
  - Caveat: the timing truth uses the same aligner, so E2 measures how much the *mixture* perturbs alignment, not
    absolute accuracy. E3 measures absolute accuracy against human truth.
- **tfr-mayday** (repo bench). Backing = TV track minus instrumental; lead = a cappella minus backing. Frames where
  the subtraction cancels are excluded.
- **JamendoLyrics** ([dataset](https://huggingface.co/datasets/jamendolyrics/jamendolyrics), human line timings).
  Only 2 of its 79 songs are flagged as having overlapping lyrics, and only 3 line pairs actually overlap.
  - The Rinn, "Voices": a sustained "hear their voice" under two lead lines.
  - Tom Orlando, "The One (feat. Tina G)": a call-back over the lead.

### 5.1 E1: detecting when two voices sing at once (no text)

MedleyVox, the 33 segments above. A phrase is a run of concurrent frames; a hit covers at least half of a truth phrase.

| Arm | Frame P | Frame R | Phrases hit / truth | False phrases | Median onset error (hits) | CPU cost |
|---|---|---|---|---|---|---|
| Karaoke `UVR_MDXNET_KARA_2` | 0.99 | 0.39 | 49 / 94 | 11 | 0.25 s | 1.2x clip length, 8 cores ¹ |
| Karaoke `bs_roformer_karaoke_anvuew` | 0.96 | **0.65** | **75 / 94** | 24 | 0.07 s | 4.0-4.2x song length for the split alone, 10 cores (§5.4); 5.09x in round 2 (§5.5) |
| Nemotron-3-Diarization (≥ 2 speakers) | 0.87 | 0.22 | 33 / 94 | 1 | 0.03 s | 0.03x clip length ¹; **0.07x** on a full song (§5.4) |
| anvuew OR Nemotron | 0.93 | 0.71 | 78 / 94 | 23 | 0.04 s | both |

¹ The MDX model and Nemotron also ran on all 179 MedleyVox segments (116 duet, 63 main-vs-rest, 31 min). Their costs
come from that run: 2,269 s and 50 s of compute for 1,880 s of audio. Nemotron's cost per second is lower on these
short clips than on a full song.

By category:

- **anvuew** finds 72 % of duet frames and 58 % of main-vs-rest frames. So, against the model author's description,
  it does pull many duet partners out of the lead when they harmonise.
- **The old MDX model** finds only 15 % of duet frames, measured over all 116 MedleyVox duet segments (the full set
  in ¹, not only the 33 above).
- **Nemotron** finds 32 % of duet frames and 14 % of main-vs-rest frames.

**tfr-mayday** is a full song, with the input as production makes it (Demucs vocals of the mix):

| Arm | Frame P | Frame R | Phrases hit / truth | False |
|---|---|---|---|---|
| Stereo side/mid (> song's 30th percentile + 6 dB) | 0.57 | 0.47 | 17 / 28 | 32 |
| Nemotron-3-Diarization | 0 | 0 | 0 / 28 | 0 |
| anvuew on the Demucs vocals | 0.60 | 0.81 | 16 / 28 | 11 |

Nemotron sees nothing in Mayday because its backing vocals are one singer harmonising with their own overdubs, and a
diarizer keys on *who*, not *how many*. That's the most common kind of backing vocal in pop. The stereo cue is free
but noisy.

### 5.2 E2: timing each singer's lines when the text says who sings (MedleyVox, 118 lines)

Arms, all over the same vocal mix:

- **P0 (today):** one path over all lines in sheet order.
- **P2:** each singer's lines as its own path over the same emissions.
- **P1:** anvuew split; each singer's lines aligned on the lead and on the backing stem, and the higher-scoring stem
  wins.

| Arm | Median onset error | Mean | Within 0.3 s | Within 1 s | Off by > 2 s | Median offset error |
|---|---|---|---|---|---|---|
| P0 one path | 1.38 s | 2.55 s | 41 % | 47 % | 43 % | 1.56 s |
| P1 karaoke stems | 0.02 s | 0.63 s | 65 % | 76 % | 12 % | 0.08 s |
| **P2 per voice, same stem** | **0.02 s** | **0.50 s** | **74 %** | **83 %** | **10 %** | 0.13 s |

- **Main vs rest:** P2 puts 70 % within 0.3 s and P1 57 %.
- **Duets:** P2 78 %, P1 75 %.
- P0 can't place two lines at once by construction: 0 of 114 truly concurrent lines came out concurrent.
- P1 and P2 placed all 114 concurrent.
- Only 4 of the 118 lines are solo, so this set can't measure false concurrency; E3 and the lead regression below cover
  that.

### 5.3 E3: full songs, human truth, the production path (mix → Demucs → aligner)

Seven concurrent lines across three songs:

- tfr-mayday: three bracketed echoes, two of which are sung twice, so 5 lines.
- The Rinn: one line.
- Tom Orlando: one line.

Window strategies for the separate decode:

- **W1:** each line alone between its lead neighbours, ±1 s.
- **W2:** the lines of one gap together, with `<star>`.
- **W3:** the backing stem's activity picks the phrase, and the text is decoded inside it.

| Line | Truth | P0 one path | P2 W2 | P1 W2 | P1 W3 |
|---|---|---|---|---|---|
| Mayday "(is anybody there?)" 1 | 44.7-46.7 | -0.75 / -1.20 | -2.89 / -2.76 | -1.35 / +5.94 | +3.79 / +2.18 |
| Mayday "(is anybody there?)" 2 | 48.1-50.0 | -2.23 / +3.10 | -2.23 / +3.44 | +4.55 / +3.42 | +6.45 / +6.92 |
| Mayday "(is anybody there?)" 3 | 121.6-123.7 | -0.87 / -0.82 | -3.01 / -2.92 | **+0.19 / -0.66** | **+0.21 / -0.66** |
| Mayday "(is anybody there?)" 4 | 125.1-127.2 | -2.20 / +2.62 | -2.25 / +3.10 | -2.01 / +3.06 | +6.75 / +13.90 |
| Mayday "(I'm running out of air)" | 237.3-239.3 | -3.61 / -2.76 | -3.61 / -2.76 | -3.59 / -3.34 | -2.14 / -1.80 |
| Rinn "hear their voice" | 216.9-226.5 | -0.74 / -9.37 | **-0.03** / -7.25 | -3.45 / -7.27 | -5.45 / -7.27 |
| Orlando "i'm not the one…" | 197.8-200.3 | +3.74 / +21.06 | -2.52 / +34.30 | **+0.28** / +34.30 | -2.16 / +3.22 |

Errors are onset / offset in seconds. W1 was never clearly better than W2, so it is left out of the table.

- **No arm was reliable.** Of the 28 onsets in the table:
  - 4 are within 0.3 s: P1 W2 on Mayday 3 (+0.19 s), P1 W3 on Mayday 3 (+0.21 s), P2 W2 on Rinn (-0.03 s) and P1 W2
    on Orlando (+0.28 s). No arm got more than 2 of the 7 lines within 0.3 s.
  - 4 are 0.3-2 s off, 18 are 2-6 s off, and 2 are more than 6 s off.
  - Offsets reach 34 s, on Orlando, where the decode stretched the line across a gap.
  These lines are short, quiet, heavily processed (Mayday's echoes) or long held notes (Rinn), and several repeat the
  lead's own words, so a text-conditioned decode locks onto the lead singing them.
- **The lead improved on 2 of 3 songs when backing lines left its path.** Lead onset, all in one path → lead only:

  | Song | Lead lines | MAE | Median |
  |---|---|---|---|
  | tfr-mayday | 47 | 0.358 → 0.244 s | 0.150 → 0.130 s |
  | Tom Orlando | 71 | 0.464 → 0.389 s | 0.043 → 0.043 s |
  | The Rinn | 45 | 0.170 → **0.187 s** | 0.064 → 0.064 s |

### 5.4 Runtime (10 cores of the shared host; full songs)

| Stage | tfr-mayday 248 s | The Rinn 231 s | Tom Orlando 240 s |
|---|---|---|---|
| Demucs htdemucs (today) | 94 s | 88 s | 90 s |
| Emissions on vocals (today) | 56 s | 31 s | 32 s |
| Extra per-voice decode (P2) | < 0.1 s | < 0.1 s | < 0.1 s |
| anvuew karaoke on the vocals | **1037 s** | **954 s** | **957 s** |
| Emissions on the backing stem | 36 s | 32 s | 31 s |
| Nemotron-3-Diarization | 17 s | | |

A karaoke pass would take a song from about 0.5x (0.51-0.60x today) to about 5x its length on CPU (4.9x on Mayday,
4.8x on The Rinn, 4.6x on Orlando), against the worker-speed goal of ≤ 0.5x. Round 2 measured the split alone at
5.09x on its seven songs (§5.5), on a busier host, so the round-1 figures are the low end.

### 5.5 Round 2 (E4): seven full songs with human-checked truth

**Songs.** Seven full mixes in five genres, each with backing lines, ad-libs or a second singer:

| Id | Song | Genre | What overlaps | Licence |
|---|---|---|---|---|
| `tfr-mayday` | bench fixture | pop | echo lines | bench |
| `tom-orlando` | Tom Orlando, "The One (feat Tina G)" | R&B | duet, call-backs, ad-libs | CC BY-ND |
| `ridgway` | Ridgway, "Fire Inside" | reggae | backing answers | CC BY-ND |
| `wordsmith` | Wordsmith, "The Statement" | hip-hop | hook backing, ad-libs | CC BY-ND |
| `hila` | HILA, "Give Me The Same" | pop | backing answers | CC BY-ND |
| `color-out` | Colour Out, "Falling Star" | rock | backing echoes of the lead | CC BY-NC-ND |
| `rxbyn` | Rxbyn, "Bad Side" | R&B | stacked backing under the lead | CC BY |

The six Jamendo songs are in [Jam-ALT](https://huggingface.co/datasets/jamendolyrics/jam-alt) and JamendoLyrics, so
their audio is public and nothing but timings is committed.

**Truth.** [`overlap/truth.json`](../benchmarks/forced-alignment/overlap/truth.json) in the forced-alignment bench holds, per song, every lead line's onset and
span and every backing span (one per parenthesised group): onset, offset, the source of each edge, whether it is
words or a vocable, and whether it is concurrent with the lead. The lead spans make every `concurrent` label
recomputable. It has no lyric text and no audio. The scripts that built it are in
[`overlap/round2/`](../benchmarks/forced-alignment/overlap/round2/README.md); the bench's `scripts/overlap.py`
scores it, and its tests recompute the labels from the file alone. Each edge has a source:

- **human:** a human-corrected timing. These are Jam-ALT line edges where the line is all backing, JamendoLyrics word
  annotations matched to Jam-ALT's parenthesised tokens, or the bench's caption truth for Mayday.
- **eye:** read from a mid/side spectrogram with the RMS envelope and the human word marks drawn on it. These are
  edges that no human annotation covers (mostly vocables and Orlando's ad-libs). They are about ±0.2 s at best.
- **unknown:** no edge was trustworthy enough to keep.

The agent that did this can't play audio, so no edge was set by listening.

- **Timing numbers** (onset and offset errors) use human edges only.
- **Concurrency labels** need both edges of a span. 21 of the 78 labelled spans rest on at least one eye edge:
  14 of 29 concurrent and 7 of 49 solo. So every concurrency count below is given twice: on all labels, and on the
  57 human-only labels (15 concurrent, 42 solo).

Of 104 backing spans, 29 are known concurrent with the lead, 49 are known solo, and 26 are unknown:

| Song | Backing spans | Concurrent | Unknown |
|---|---|---|---|
| tfr-mayday | 5 | 0 | 0 |
| tom-orlando | 40 | 17 | 20 |
| ridgway | 16 | 2 | 0 |
| wordsmith | 15 | 1 | 2 |
| hila | 10 | 1 | 0 |
| color-out | 10 | 1 | 4 |
| rxbyn | 8 | 7 | 0 |

**Arms.** All decode the Demucs vocal stem with the worker's CTC aligner. P0 is the raw `generate()` path, without
the worker's repair ladder.

- **P0 (today):** one path over every line, with bracketed backing in sheet order.
- **P2 (round 1's proposal):** the lead lines as one path and the backing spans as a second path, both over the whole
  song.
- **P2s:** as P2, with the `<star>` column in both paths.
- **H0:** each backing span re-decoded, starred, in a ±2 s window around its P0 placement. This was added after P2
  failed.
- **INLINE:** proposal 48's behaviour. The backing is untimed and drawn inside its host lead line, so it takes the
  host's span.
- **P1 / H1 (per karaoke model):** P2s or H0 run on the model's backing stem instead of the vocal stem.
- **P0@P2s:** P0's backing times, but the line counts as concurrent where its P0 span overlaps the P2s lead span.

**Backing timing.** n = 61 human onsets and 84 human offsets:

| Arm | Onset median | ≤ 0.3 s | ≤ 1 s | > 2 s | Concurrent hit / missed: all (of 29) · human (of 15) | False concurrent: all (of 49) · human (of 42) |
|---|---|---|---|---|---|---|
| **P0 today** | **0.16 s** | **57 %** | **84 %** | 8 % | 0 / 29 · 0 / 15 | 0 · 0 |
| P2 per voice | 32.28 s | 0 % | 2 % | 97 % | 29 / 0 · 15 / 0 | 48 · 41 |
| P2s per voice, starred | 12.10 s | 16 % | 18 % | | 27 / 2 · 14 / 1 | 40 · 33 |
| H0 ±2 s re-decode (post hoc) | 1.62 s | 33 % | 44 % | | 28 / 1 · 15 / 0 | 42 · 36 |
| INLINE (proposal 48) | 2.73 s | 0 % | 2 % | | 29 / 0 · 15 / 0 | 49 · 42 |
| **P0@P2s (post hoc)** | as P0 | as P0 | as P0 | as P0 | **19 / 10 · 13 / 2** | **15 · 10** |

- **P0@P2s precision and recall:** on all labels, 19 of 29 found (66 % recall) and 19 of 34 flagged right (56 %
  precision). On human-only labels, 13 of 15 found (87 %) and 13 of 23 flagged right (57 %).

- **P0's offsets:** median 0.47 s, 67 % within 1 s.
- **P0 on concurrent spans:** onset median 0.51 s, 35 % within 0.3 s, 82 % within 1 s.
- **P0 on solo spans:** onset median 0.07 s, 69 % within 0.3 s.
- **P0 per song (onset median):** Wordsmith 0.04 s, Ridgway 0.08 s, HILA 0.14 s, Rxbyn 0.64 s, Orlando 0.89 s,
  Mayday 2.20 s. Colour Out has no human onsets.
- The concurrency counts in the P2, P2s, H0 and INLINE rows are near-trivial: their backing spans sprawl across lead
  lines, so they flag almost every span concurrent.
- **Why P2 fails on full songs:** a backing path holds a few words spread over four minutes. With little to anchor
  it, it settles wherever the lead sings similar sounds. In Rxbyn it put the backing about 85 s early. Round 1's
  20-second MedleyVox clips had dense backing on both sides, which hid this.

**Lead timing.** n = 419 lead onsets:

| Lead path | Median | Mean | ≤ 0.3 s |
|---|---|---|---|
| P0 (lead and backing in one path) | 0.04 s | 0.26 s | 89 % |
| P2 lead alone | 0.04 s | 0.38 s | 90 % |
| **P2s lead alone, starred** | **0.04 s** | **0.19 s** | **93 %** |

Per-song lead onset MAE in seconds:

| Song | P0 | P2 | P2s |
|---|---|---|---|
| color-out | 1.150 | 1.113 | 0.613 |
| hila | 0.057 | 0.129 | 0.058 |
| ridgway | 0.033 | 1.709 | 0.217 |
| rxbyn | 0.113 | 0.143 | 0.130 |
| tfr-mayday | 0.358 | 0.244 | 0.228 |
| tom-orlando | 0.393 | 0.266 | 0.264 |
| wordsmith | 0.039 | 0.038 | 0.029 |

Taking the backing out of the lead path helps where the backing pulled the lead (Colour Out, Mayday, Orlando). It
hurts where the backing words were the anchor between lead phrases: Ridgway gets 7x worse, and HILA and Rxbyn get
slightly worse. As in round 1 (2 of 3 songs), the lead-only path does not help every song.

**Karaoke models** (lead/backing splits run on the Demucs vocals; the backing stem is the quieter output). These
were measured only, never shipped:

| Model | Frame P | Frame R | Phrases found (of 19) | False phrases | P1 onset median / ≤ 1 s | H1 onset median / ≤ 1 s | Runtime (x song) | Licence finding |
|---|---|---|---|---|---|---|---|---|
| UVR 6_HP-Karaoke (VR) | 0.05 | 0.73 | 12 | 188 | 16.94 s / 8 % | 1.51 s / 46 % | 0.91x | none stated |
| frazer-becruily (Mel RoFormer) | 0.05 | 0.72 | 11 | 174 | 14.74 s / 8 % | 1.57 s / 41 % | 8.65x | none; author says non-commercial |
| UVR_MDXNET_KARA | 0.08 | 0.69 | 11 | 190 | 35.52 s / 2 % | 0.89 s / 56 % | 0.41x | none stated |
| UVR_MDXNET_KARA_2 | 0.11 | 0.68 | 11 | 161 | 11.73 s / 13 % | 0.60 s / 61 % | 0.61x | none stated |
| UVR BVE-4B-1 (VR) | 0.06 | 0.68 | 14 | 147 | 14.30 s / 10 % | 0.85 s / 56 % | 0.67x | none stated |
| Mel RoFormer karaoke (gabox v2) | 0.11 | 0.66 | 11 | 135 | 24.13 s / 3 % | 1.42 s / 39 % | 2.82x | not stated |
| Mel RoFormer karaoke (aufr33/viperx) | 0.09 | 0.64 | 11 | 162 | 24.95 s / 8 % | 1.82 s / 38 % | 1.97x | not stated |
| UVR 5_HP-Karaoke (VR) | 0.05 | 0.63 | 9 | 189 | 14.90 s / 10 % | 1.66 s / 36 % | 0.83x | none stated |
| Mel RoFormer karaoke (becruily) | 0.10 | 0.62 | 11 | 125 | 12.45 s / 11 % | 1.26 s / 46 % | 2.61x | none stated; author's sibling model is non-commercial |
| anvuew (BS RoFormer) | 0.03 | 0.40 | 9 | 149 | 28.65 s / 0 % | 1.70 s / 34 % | 5.09x | GPL-3.0 |

- **Detection:** frames and phrases are measured against the human backing spans, pooled over the seven songs.
  Precision is low partly because Jam-ALT doesn't transcribe every harmony, so some "false" backing is real but
  unwritten.
- **Timing:** every model's best arm is worse than P0 (0.16 s, 84 % within 1 s).
- **Runtime:** the separation alone, on top of today's pipeline, on a shared 10-core host. Ridgway's frazer-becruily
  run was paused under load and is left out.
- **Licences:** the UVR files carry no licence ("UVR model; no explicit licence" in the model list), so none is
  commercial-clean.

**AMLL backing truth.** The AMLL bench songs' audio is commercial and isn't in the bench release, so they can't be
scored here. A source-side sample of the [AMLL TTML database](https://github.com/amll-dev/amll-ttml-db) (every 11th
file, 319 of 3,507 TTMLs) gives these counts:

- **Backing:** 20 % of songs have `x-bg` spans. Of the 578 spans, 67 % overlap a main line (63 % their own host
  line). Median length is 1.60 s.
- **Second singers:** 18 % of songs have more than one singing agent. 38 % of the 894 adjacent line pairs with
  different agents overlap.

So source-timed backing and overlapping agents are common in the sources Encore imports. That supports keeping
source timing first, and is the reason phase 0 needs the owner's AMLL audio to score per-agent paths.

## 6. What this means

Round 2 replaces round 1's reading of §5.1-5.3:

1. **Source timing first.** TTML `x-bg` spans and agents (about one song in five in the AMLL sample) keep their
   source times. Re-alignment only corrects the offset.
2. **Bracketed backing keeps today's single-path time.** It is the best backing timing measured (median 0.16 s),
   and it costs nothing new. It is **not** untimed in place (INLINE: median 2.73 s), and it does **not** get its own
   whole-song path (P2: median 32 s).
3. **Add a starred lead-only decode for concurrency.** A backing span is concurrent where its P0 span overlaps the
   lead span from this decode. It finds 19 of 29 with 15 false of 49 (56 % precision); on human-only labels it finds
   13 of 15 with 10 false of 42. The rule is post hoc (§8), so phase 0 re-checks it on held-out songs. The decode is one extra Viterbi pass over emissions the
   worker already has, and it doesn't need the bracket text.
4. **Which lead time to show is open.** The lead-only path helps on average (MAE 0.26 → 0.19 s) but regresses Ridgway
   (0.03 → 0.22 s). Showing it needs a per-song or per-line rule, chosen on the bench.
5. **Per-voice paths only for dense voices.** A duet part or TTML agent that sings many lines is the case E2 rewards.
   It is unvalidated on full songs, so phase 0 measures it on the owner's AMLL agent songs before it ships.
6. **No separation or diarization.** Neither is needed for 1-5. No karaoke model beats P0 at timing, and none has a
   commercial-clean licence.

## 7. Rejected alternatives

| Option | Why not (now) |
|---|---|
| Backing as its own path over the whole song (round 1's P2) | Median onset error 32 s on full songs (12 s starred); the path lands on look-alike lead audio (E4) |
| Windowed re-decode around today's placement (H0) | Median 1.62 s, worse than not re-decoding (E4) |
| Untimed backing inside the host line (INLINE, proposal 48) | Median 2.73 s; marks every backing line concurrent (E4) |
| Karaoke split (anvuew) in the default pipeline | 5x song length or more on CPU: 4.6-4.9x with today's pipeline in round 1 (§5.4), and the split alone took 5.09x in round 2 (§5.5), so about 5.6x with the rest of the pipeline; worse than today's path for timing (E4); GPL-3.0; `.ckpt` pickle weights, which the worker's model-trust rule (safetensors or ONNX only) refuses without an exception |
| Any of the 9 other karaoke models (UVR MDX/VR, BVE, Mel RoFormers) | Best timing 0.60 s median, worse than today's 0.16 s; no licence stated, or non-commercial (E4) |
| Nemotron-3-Diarization | Fast and permissive, but recall 0.22 and 0 on same-singer harmony (Mayday) |
| pyannote 3.1 / community-1 | Not run: gated behind a token (the reason proposal 35 never ran it). In FruitsMusic (Table 3), its DER on singing is 92.9 % on mixes and 69.9 % on separated vocals, and still 50.3 % after in-domain tuning |
| DiariZen, Sortformer v1, ECAPA2, frazer-becruily karaoke | Non-commercial or no licence |
| Stereo side/mid cue | P 0.57 / R 0.47 on Mayday, the only stereo song measured |
| Windowed re-alignment of short backing lines (W1-W3) | On real songs, 4 of 28 onsets within 0.3 s, 18 of 28 2-6 s off, offsets up to 34 s (E3) |
| Joint two-path Viterbi | No implementation exists; full-song per-voice paths already fail (E4) |

## 8. Limits

- MedleyVox has no instruments. Its mix stands in for a perfect Demucs output, so E1 and E2 are upper bounds for
  separation leakage.
- E2's timing truth comes from the same aligner on isolated stems (§5).
- E3 has seven concurrent lines. It shows that short backing fails, not by how much on average.
- **E4's truth was not set by listening.** Its human edges come from Jam-ALT, JamendoLyrics and the bench captions.
  Its eye edges come from spectrograms and are about ±0.2 s at best. They are excluded from every E4 timing number.
  But 21 of the 78 concurrency labels (14 of 29 concurrent, 7 of 49 solo) rest on an eye edge, so §5.5 also gives
  each concurrency count on the 57 human-only labels. 26 of 104 spans have no trusted edge, and Colour Out has no human onsets. A listening pass would raise n, mostly on vocables
  and ad-libs.
- **E4's truth file is generated.** A script matched Jam-ALT's parenthesised tokens to the JamendoLyrics words, and
  three songs got a manual pass on top. Mismatches remain possible where an echo repeats the lead's words; three
  such lines in Colour Out were caught and dropped.
- **E4's H0 and P0@P2s arms were designed after P2's results were seen.** Treat their numbers as a lead for the bench,
  not a validated result.
- **P0 is the raw `generate()` path.** The worker's repair ladder may move both the P0 and the lead numbers.
- Not run:
  - **pyannote:** skipped. It is gated behind a sign-in token, and this study used none.
  - Multi-pitch trackers.
  - **The AMLL bench songs' `x-bg` and agent truth:** their audio is commercial and only on the owner's machine. E4
    counts the TTML side only.
- Runtime is from one busy shared host. A dedicated desktop CPU or a GPU will be several times faster; ratios between
  stages should hold.

## 9. Datasets for follow-up evaluation

- **MedleyVox:** isolated per-singer duet, unison and main-vs-rest segments. CC BY-NC-SA / CC BY (the record lists
  both). Evaluation only.
- **[MoisesDB](https://music.ai/research):** vocals split into lead male/female, background and choir. CC BY-NC-SA,
  sign-up. Best source for synthetic lead/backing truth.
- **[FruitsMusic](https://huggingface.co/datasets/fruits-music/fruits-music):** real-mix singer-diarization labels,
  33.5 % multi-singer segments; audio fetched from YouTube.
- **[JamendoLyrics MultiLang](https://huggingface.co/datasets/jamendolyrics/jamendolyrics):** human word and line
  timings, per-song CC licences. Use it as the "single-voice timing must not regress" check.
- **The bench's AMLL TTML songs:** real `x-bg` and agent truth, once `amll.py` keeps it. Phase 0's per-agent check runs
  here.
- **[Jam-ALT](https://huggingface.co/datasets/jamendolyrics/jam-alt):** human-corrected lines that mark backing with
  parentheses. Its overlap with JamendoLyrics gave E4's seven-song truth, and more songs from it can extend that.
