# Overlapping vocals: showing every concurrent line at once

Research for #5790. Main at `2be42f467`, December 2026. Evidence only: no product code changes. The proposal that
follows from it is filed separately and linked from #5790.

**The question.** When the lead, ad-libs, backing vocals or a duet partner sing at the same time, can Encore show and
highlight every concurrent line at the same time, accurately? What would it take, and what does it cost?

## 1. Answer in short

- **Timing a second line is a text problem first, an audio problem second.** If the lyric sheet says which lines
  belong to which voice, decoding **each voice's lines as its own monotone path** over the same vocal stem times
  concurrent lines well: 74 % of lines start within 0.3 s on 21 real songs from MedleyVox (§5.2). Today's single path
  over all lines gets 41 %. This needs no new model and costs one extra Viterbi pass per voice (milliseconds).
- **A lead/backing ("karaoke") split doesn't time lines better than that.** It's 65 % within 0.3 s on the same lines.
  It does *detect* when a second voice sings without any text (frame precision 0.96, recall 0.65), but it costs about
  **4x song length on 10 CPU cores**. The best licence-clean model is GPL-3.0 pickle weights.
- **Speaker diarization doesn't solve it.** The permissive, overlap-native Nemotron-3-Diarization is fast (under 0.1x song
  length) but finds only 22 % of concurrent frames. It finds **none** of the same-singer harmonies in tfr-mayday, the
  most common kind of backing vocal. pyannote is gated behind a token, and published singing results for it are 70 %
  DER or worse.
- **Short echoes, ad-libs and call-backs are the hard part.** On three full songs with human line truth, no automatic
  arm timed them reliably. All arms were 2-4 s off, often stretched across a gap, because these lines are short and
  quiet and often repeat the lead's own words (§5.3). Where a source carries their timing (Apple-style TTML `x-bg`
  spans, reviewed to ±100 ms in the AMLL TTML database), that timing is the only trustworthy one.
- **Direction:** make voices first-class in the lyric document (`voice` and `role` per line), let lines of different
  voices overlap, and time each voice separately. Keep source timing for backing lines when a source has it, and keep
  bracketed backing **in place, untimed** (proposal 48's behaviour) when it doesn't. Separation and diarization stay
  out of the default pipeline. §7 lists what was rejected and why.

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
| pyannote speaker-diarization-3.1 / segmentation-3.0 | MIT, **gated** (HF token) | Up to 2 at once | FruitsMusic (ISMIR 2024): DER 92.9 % on mixes, 69.9 % on Demucs vocals, 50.3 % after in-domain tuning; human 22.7 % ([paper](https://arxiv.org/abs/2409.12549)) |
| pyannote community-1 | CC-BY-4.0, gated | Yes (regular output) | None found. pyannote 4.0 removed the overlapped-speech pipeline ([changelog](https://github.com/pyannote/pyannote-audio/blob/main/CHANGELOG.md)) |
| Nemotron-3-Diarization | OpenMDW-1.1 (permissive), ungated, safetensors | Up to 8 at once | None published; **measured here** (§5.1) |
| Streaming Sortformer v2 | CC-BY-4.0 | 4 | None found |
| DiariZen, Sortformer v1, ECAPA2, VoicePalette | CC-BY-NC-4.0 weights | | Out: non-commercial |
| SpeechBrain ECAPA, WeSpeaker, 3D-Speaker, sherpa-onnx | Apache-2.0 | No (one label per segment) | ECAPA beat WavLM as a singer embedding on FruitsMusic |

The strongest recent singing result skips frame-level diarization. It clusters lyric **lines** by singer on
lead-isolated vocals, then smooths along the song (B3-F1 0.70 vs 0.39 for a commercial diarizer). It *excludes* lines
sung by several singers (16 % of lines) as an open problem ([Ng 2026](https://arxiv.org/abs/2611.33247)). An
end-to-end duet diarizer reached DER 23.4 but only with 1,027 h of in-house singing data and no released weights
([Munakata et al., Interspeech 2024](https://arxiv.org/abs/2406.16315)).

### 4.2 Lead vs backing separation

- **Demucs has no backing-vocal stem** (htdemucs, htdemucs_ft, htdemucs_6s; the repo was archived in January 2025).
- **Karaoke models** split "lead" from "everything else". Run on an existing vocal stem, the "instrumental" output is
  the backing vocals ("extract vocals first", [MVSEP](https://mvsep.com/algorithms)).

| audio-separator file | Weights licence | MVSEP lead SDR | Notes |
|---|---|---|---|
| `bs_roformer_karaoke_anvuew.ckpt` | GPL-3.0 ([card](https://huggingface.co/anvuew/karaoke_bs_roformer)) | 10.23 | 204 MB pickle; the only top-tier karaoke model with an explicit open licence |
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
| Karaoke `UVR_MDXNET_KARA_2` | 0.99 | 0.39 | 49 / 94 | 11 | 0.25 s | about 1.2x song length, 8 cores |
| Karaoke `bs_roformer_karaoke_anvuew` | 0.96 | **0.65** | **75 / 94** | 24 | 0.07 s | about 4x song length, 10 cores (§5.4) |
| Nemotron-3-Diarization (≥ 2 speakers) | 0.87 | 0.22 | 33 / 94 | 1 | 0.03 s | **0.03x** song length |
| anvuew OR Nemotron | 0.93 | 0.71 | 78 / 94 | 23 | 0.04 s | both |

By category:

- **anvuew** finds 72 % of duet frames and 58 % of main-vs-rest frames. So, against the model author's description,
  it does pull many duet partners out of the lead when they harmonise.
- **The old MDX model** finds only 15 % of duet frames (all 116 duet segments).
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

- **No arm times these lines reliably.** They are short, quiet, heavily processed (Mayday's echoes) or long held notes
  (Rinn), and several repeat the lead's own words, so a text-conditioned decode locks onto the lead singing them.
- **The lead gets better when backing lines leave its path.** Lead onset MAE fell on Mayday (0.358 → 0.244 s) and on
  Orlando (0.464 → 0.389 s). It moved slightly the other way on The Rinn (0.170 → 0.187 s). Medians were equal or
  better on all three (0.15 → 0.13, 0.064, 0.043 s).

### 5.4 Runtime (10 cores of the shared host; full songs)

| Stage | tfr-mayday 248 s | The Rinn 231 s | Tom Orlando 240 s |
|---|---|---|---|
| Demucs htdemucs (today) | 94 s | 88 s | 90 s |
| Emissions on vocals (today) | 56 s | 31 s | 32 s |
| Extra per-voice decode (P2) | < 0.1 s | < 0.1 s | < 0.1 s |
| anvuew karaoke on the vocals | **1037 s** | **954 s** | **957 s** |
| Emissions on the backing stem | 36 s | 32 s | 31 s |
| Nemotron-3-Diarization | 17 s | | |

A karaoke pass would take a song from about 0.5x to about 4.5x its length on CPU, against the worker-speed goal of
≤ 0.5x.

## 6. What this means

1. The cheapest accurate step is structural: **voices in the document, one path per voice**. That's what E2 rewards,
   it costs nothing at runtime, and it improves the lead.
2. **Lines that have their own voice in the source** (duet parts, TTML agents) are long enough to time separately
   (E2).
3. **Backing lines that a source times** (TTML `x-bg`, word-timed sheets) should keep that timing. Re-alignment
   should only correct the offset, because E3 shows we can't time short echoes ourselves.
4. **Backing lines known only from brackets** stay **in place, untimed**, inside their host line as proposal 48 draws
   them. Claiming a separate time we can't measure would light the wrong words.
5. Audio-only concurrency detection (karaoke split, diarization) is either too slow on CPU or blind to self-harmony.
   It isn't needed for any of 1-4.

## 7. Rejected alternatives

| Option | Why not (now) |
|---|---|
| Karaoke split (anvuew) in the default pipeline | About 4x song length on CPU; doesn't beat per-voice decode for timing (E2); GPL-3.0 pickle weights. Revisit as an opt-in on GPU boxes for detection |
| `UVR_MDXNET_KARA_2` (cheap karaoke) | Recall 0.39, 0.15 on duets; no licence |
| Nemotron-3-Diarization | Fast and permissive, but recall 0.22 and 0 on same-singer harmony (Mayday) |
| pyannote 3.1 / community-1 | Gated behind a token (the reason proposal 35 never ran it); 70 % DER on singing in the literature |
| DiariZen, Sortformer v1, ECAPA2, frazer-becruily karaoke | Non-commercial or no licence |
| Stereo side/mid cue | P 0.57 / R 0.47 on Mayday, the only stereo song measured |
| Windowed re-alignment of short backing lines (W1-W3) | 2-4 s errors on real songs (E3) |
| Joint two-path Viterbi | No implementation exists; per-voice paths already score 74 % |

## 8. Limits

- MedleyVox has no instruments. Its mix stands in for a perfect Demucs output, so E1 and E2 are upper bounds for
  separation leakage.
- E2's timing truth comes from the same aligner on isolated stems (§5).
- E3 has seven concurrent lines. It shows that short backing fails, not by how much on average.
- Not run:
  - pyannote (no token).
  - frazer-becruily and the Mel karaoke models (licences).
  - Multi-pitch trackers.
  - The AMLL bench songs' `x-bg` truth (their audio is not in the bench release).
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
- **The bench's AMLL TTML songs:** real `x-bg` and agent truth, once `amll.py` keeps it.
