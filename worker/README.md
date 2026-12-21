# worker

Encore's processing worker. It dials the core over a websocket, takes jobs (`fetch`, `stems`,
`stems-upgrade`, `stems-remake`, `align`, `align-remake`, `shift`), and publishes what they produce into the shared media directory, or into core's
bucket when core keeps media in one (`MEDIA_STORE=object`): the audio, the separated stems, and timed lyrics.

`align` and `stems` run as [DBOS](https://docs.dbos.dev/) workflows; `fetch` does not, because one
download is cheaper to retry than to checkpoint. DBOS is durable execution as a **library**, backed by a
local SQLite file, so there is no server to host. Steps are checkpoints: a worker that dies mid-alignment
resumes at the step it was on and does not redo the ASR pass, and a stems run that already separated
resumes at publish. The align job is a state machine, not a linear pipeline, because it has to loop
back. It re-times the same text with a different parameter, moves to the next text, or runs ASR on demand.

> **Where the rest is written down.** This file is the operator's tour: the state machine, the knobs, the
> settings, the suites. The **design** (what each mechanism is for, what must not break, what was measured
> and rejected) is in two documents. The code points at them rather than repeating them.
>
> | Document | Covers |
> | --- | --- |
> | [`../docs/arch/04-alignment.md`](../docs/arch/04-alignment.md) | the decode, the repair ladder, the gates (lexical lift, envelope, LINE_SYNC, calibration by model), grading, the claim clock, text hygiene, word ends, and the `XA-NN` invariants (§12) |
> | [`../docs/arch/05-worker.md`](../docs/arch/05-worker.md) | layers, separation and the measured stem roles, the audio profile, artifacts and scratch, ffmpeg, providers, transport and ownership, durability, configuration, and the `XW-NN` invariants (§10) |
>
> Every **measurement** (sweeps, per-song readings, threshold fits, benchmark history) is in
> [`../docs/benchmarks/forced-alignment/LOG.md`](../docs/benchmarks/forced-alignment/LOG.md) (current numbers in its
> [`README.md`](../docs/benchmarks/forced-alignment/README.md)) and
> [`../docs/benchmarks/stem-separation/README.md`](../docs/benchmarks/stem-separation/README.md).

---

## The align state machine

`workflows/align.py` (`run_align`). The state names in brackets are the workflow's own `job:state` names.
The timing step also reports `align-global`, `align-windowed`, `align-line-sync` and `align-language`.

```mermaid
stateDiagram-v2
    direction TB
    [*] --> Acquire

    Acquire --> Texts : audio on disk [acquire]
    Texts --> Time : the pool, ordered by corroboration [texts]

    Time --> Verify : document + TimingReport [time]

    state Verify {
        direction LR
        [*] --> decide
        decide --> accept : usable, and no defect with an untried knob
        decide --> retime : a defect WITH an untried knob
        decide --> next : nothing honest left for this text
    }

    Verify --> Diarize : accept
    Verify --> Time : retime (same text, next knob)
    Verify --> Time : next text in the pool
    Verify --> AsrFallback : pool exhausted, no ASR text yet

    AsrFallback --> Time : ASR text joins the pool [asr-fallback]
    AsrFallback --> NoLyrics : ASR heard nothing
    Verify --> NoLyrics : pool exhausted, ASR included

    Diarize --> Publish : [publish]
    Publish --> [*]
    NoLyrics --> [*]

    note right of AsrFallback
        THE MANDATORY TIER. ASR on the mix needs
        only the audio, which every job past
        acquisition has. An absent ASR text means
        the transcriber failed, which is a defect
        to recover from, NOT evidence that the
        song has no words.
    end note

    note right of NoLyrics
        THE WORST CASE, reachable only after ASR
        has been tried. A RESULT, not a failure:
        readiness waits on align, so raising here
        would strand an instrumental in
        "processing" forever.
    end note
```

**No lyric outcome is a job failure.** The floor is `NoLyrics`, and it is a success terminal. A job fails
on an infrastructure fault (audio that will not download, a missing model, a device fault or
out-of-memory, audio ffmpeg will not decode) or on a refused publish (see below). Alignment raises the
faults as `adapters.ports.InfraFault` with the fault's own `retryable`, rather than declining attempt after
attempt and ending in a `NoLyrics` that nothing measured (XA-17).

When the core requeues a job whose run failed, was cancelled, or abandoned its publication, DBOS would
answer that workflow's id with what it recorded. So the worker runs a deterministic fork of it
(`{job}~requeue-{n}`, `workflows/durable._run_id`): align resumes from the step that failed, stems separates
again (05-worker.md §8, §8.1). A failed job also leaves nothing in the lyrics store. Every attempt is staged
in job scratch, and `publish` places them only after its ownership check (XA-13).

Within a run, DBOS retries only two align steps, and only on a retryable fault: `acquire_audio` gets 3
attempts, `fetch_provider_lyrics` 2, every other step 1 (`workflows/dbos_align.py`). If DBOS is not
installed or fails to start, the worker logs it and runs every job without durability.

### The fallback ladder

Three tiers, tried in order of *authority* rather than of expected quality (`domain/lyrics/policy.py`,
`Tier`):

| Tier | What it is | Why here |
| --- | --- | --- |
| `CANDIDATE` | a provider's lyrics sheet (LRCmux, LRCLIB), or the upload's authored caption track | A real lyrics sheet is the best answer when it is right |
| `ASR` | Whisper, on the vocals stem, then the mix | **The mandatory fallback.** Less likely to have the right words, but it cannot be the wrong song or misplaced in time, because it came from this audio |
| `MACHINE` | YouTube's automatic caption track | The same kind of evidence as ASR, measured worse |

A pool with no ASR entry has not earned the right to conclude that the song has no words.
`policy.asr_is_mandatory()` is that check. When it fails, the workflow runs ASR on demand instead of
terminating. A job whose first candidate times well never loads a speech model, because forced alignment
is itself the wrong-song detector.

### What the job asks for

The align params, each read by one pure function in `steps/api.py`:

| Param | Honoured as |
| --- | --- |
| `pinnedFrom` | With a paste: the document it corrects. Its line timings seed the paste, which is then aligned as a line-timed claim (`steps/align_text.py` `seed_times`); an added line is claimed in the gap a line-timed document left, or decoded with the line before it in an aligned one; a line left as it was keeps its old words verbatim. After an eviction it is the fix's own document, which eviction keeps. Missing, or under half the lines pairing: the paste is decoded blind |
| `pinnedRef` + `pinnedText` | A **paste**: the only text, decoded blind unless `pinnedFrom` seeds it. A person chose it, so it is never judged a wrong text. If a wrong-text gate would refuse it, it publishes with every line graded `low` (`pin-unvouched` on the trail) and is reported with `vouched: false`. It is published under `pinnedRef`, a new name per host fix (core's `editLyricsRef`, `derived/lyrics/{id}-edit-r{rev}.json`) |
| `pinnedRef` alone | A **re-pick**: the stored candidate's words, re-timed blind (its old timings are not read), written back under the same ref with its label intact |
| `syncMode` | `forced` (the default) or `lines`. `lines` publishes no word timing: each text's only attempt is its own line timings through the gated LINE_SYNC rung (04-alignment.md §5.3). It is honoured only where there is a vocals stem, and never for a pin |
| `asrModel` | The whisper checkpoint the ASR fallback loads: one of `host.config.ASR_MODELS`, else the worker's default, with the fallback on the trail |
| `language` | The job's language when a text does not carry its own; `en` if neither does |
| `fetcher=local` + `remoteUri` + `originalBytes` | The song's original, kept by its fetch job, is the `sourceUri` store ref; the caption tracks that job kept are read from the store and yt-dlp is not called. A worker whose file is missing (another machine) or not `originalBytes` long (empty, truncated) downloads, and fetches captions, from `remoteUri` |
| `fetcher=local` alone | A **library file**: the `sourceUri` store ref is the song. It has no upload, so no caption track is asked for (#1160) |

**A pinned job never falls back.** Only the accepted attempt is placed at the pinned ref. A pin that
cannot be timed publishes nothing: no other text and no ASR, so the lyrics the core already holds stay as
they are (`pin-declined` on the trail). A ref outside `derived/lyrics/*.json` is refused unread.

### The retime knobs

`policy.decide` turns a defect into the next thing to try (`Knob`). The thresholds are in
`domain/lyrics/report.py`.

| Signal | Threshold | Knob |
| --- | --- | --- |
| the attempt is unusable (nothing timed, or words out of order) | — | `line-sync`: publish the text's own line timings, through their own gate |
| residual offset after placement | `SUSPECT_RESIDUAL_SEC = 2.0` | `reshift`: re-place the text against the **aligned output** |
| timings run past the end of the audio | `OVERSHOOT_FRACTION_MAX = 0.10` of the duration | `drop-windows`: search the raw segments rather than presplit's windows, else `reshift` |
| coverage below the floor (windowed engine only) | `MIN_COVERAGE = 0.80` | `align-on-mix`: vocals stem → full mix |
| nothing relates the decode to the text's claimed line starts | — | `line-sync` |
| a gate refused the text | — | next text in the pool |
| no untried knob addresses the defect | — | accept, with "accepted DESPITE …" on the trail |

The default global engine reads only `line-sync`; the other knobs are the windowed engine's
(`policy._READS`).

### How a text gets its timings

Timings are evidence, never instructions. The default `time` path computes the song's CTC emission matrix
once (cached; for English the `HUBERT_ASR_LARGE` bundle on every device, `adapters/ml.py`), then force-aligns the text globally: no search windows, and no trust in the text's
own timings. In order:

- **Text hygiene.** Every source is cleaned at its adapter boundary (`domain/lyrics/clean.py`): markup,
  entity-escaped markup, per-word timestamp spans, music-note decoration, speaker dashes. It deliberately
  does not decide whether a line is a lyric. That needs the audio, and the never-sung rule measures it
  (04-alignment.md §8).
- **The lexical lift** asks, on the emission matrix alone, whether these are the words sung (§5.1).
- **The global decode** gives lines, words, syllable spans and per-line scores (§3, §3.1).
- **The claim clock** puts the text's claimed timings on this recording's clock, once, when that explains
  enough lines (`domain/lyrics/claimmap.py`, §7). Then `domain/lyrics/reconcile.py` compares them with the
  decode, and disagreement is repaired in place: a re-decode of the same matrix inside a window other
  evidence vouches for (§4).
- **The envelope gate** asks whether there is singing where the text says (§5.2).
- **Word ends** are a display post-pass, on a vocals stem only. Each end is held while the singing goes
  on, and starts never move (`domain/lyrics/ends.py`, §10).

The windowed whisperx aligner survives as a capability fallback, for a language with no CTC model, and
for the LINE_SYNC rung. `reshift` and `drop-windows` parameterise that windowed search.

---

## Layers

```mermaid
flowchart TD
    T[transport/<br/>websocket, reconnect, ownership ledger] --> W[workflows/<br/>DBOS workflows: pure orchestration]
    W --> S[steps/<br/>DBOS steps: thin I/O shells]
    S --> D[domain/<br/>pure functions over data]
    S --> A[adapters/<br/>whisperx, demucs, pyannote, yt-dlp, providers]
    S --> R[artifacts/<br/>keys, the store, scratch]
    A --> D
    D --> H[host/<br/>config, hardware, ffmpeg]
    A --> H
    R --> H
    T --> H
    P[protocol/<br/>wire frames, zero deps]
```

Dependencies point down only, and every layer but `host/` may import `protocol/`. `tests/test_layers.py` enforces the
graph (`ALLOWED`) by walking every module's imports. `domain/` may not import `dbos`, `asyncio`, `torch` or
any model library. Heavy ML imports are written *inside a function* (`tests/test_ml_devices.py`), so a
box with no ML still imports the adapters, resolves its capabilities, and declines the work instead of
crashing at startup. The full rules are in 05-worker.md §1.

Steps have serialised inputs and outputs, so the dataflow **is** the function signatures, and mypy checks
it. The exchange is two constraints. Steps return JSON-serialisable values only: refs and paths into the
media dir, never bytes or tensors. And workflow bodies must be deterministic, so every side effect,
`time.time()` included, lives in a step. `stems` has no fallback ladder and reads top to bottom
(`workflows/stems.py`). Its acquire, decode, separate and publish are checkpoints
(`workflows/dbos_stems.py`), so a requeue after separation goes straight to publish.

---

## Durability and ownership

DBOS gives **process-level** durability. The SQLite file (`ENCORE_DBOS_DB`) is local to the worker box and
must not be shared.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Running
    Running --> Reconcile : socket drops and reconnects
    Reconcile --> Running : core confirms we still own this job
    Reconcile --> Cancelled : core reassigned it: stop,<br/>do not publish
    Running --> Resumed : worker process restarts<br/>DBOS recovers the workflow
    Resumed --> Cancelled : not in the new process's ledger:<br/>publish fails closed
    Running --> Orphaned : box gone; core requeues<br/>to another worker
    Running --> Publish : work complete
    Publish --> Committed : ownership re-asserted
    Publish --> Cancelled : lease lost DURING the work
    Orphaned --> [*]
    Cancelled --> [*]
    Committed --> [*]
```

A running workflow may stop owning its job: the core's reaper requeues a job whose lease expired, and
another worker may already be running it or be finished with it. So publication is guarded, at two points:

1. **The transport claims jobs** (`job:claim`): on `job:assign`, and on reconnect, before it serves
   anything, for every job in its ownership ledger (`transport/ownership.py`). It stops the ones the core
   answers `revoked`. An `unknown` answer is logged as `DESYNC`, forbids the publish, and stops the work
   too (#4561). The core holds the job's `workerId`, and that is the authority. The ledger is in memory and
   holds only jobs this process accepted, so a workflow DBOS recovers after a restart is never claimed and
   its publish is refused.
2. **`publish` re-asserts ownership as its first act**, immediately before it writes
   (`confirm_ownership`, raising `NotOurJob`). It re-claims first only if the job is unconfirmed. This is
   not redundant with (1). A lease can expire *during* a long alignment, and a check that ran only at
   reconnect would leave exactly the window where two workers publish different lyrics for one song.

So **nothing before `publish` is externally visible, and `publish` is the only step that can be refused
for a reason unrelated to the work.** A refused publish is sent as a retryable `job:failed`, for every job
type; the core ignores it once the job is another worker's. Details: 05-worker.md §7, §7.1, §8.

---

## Protocol

Every frame is a frozen dataclass in `protocol/frames.py`. Shared string values (actions, stages, sync
modes, capabilities) are in `protocol/vocabulary.py` and mirror the core's TypeScript contract.

| Frame | Direction | Carries |
| --- | --- | --- |
| `worker:hello` | worker → core | worker id, capabilities, concurrency, version, host info. Also the resolved profile, the separator backend, the torch device and torch's thread count, which core stamps on every attempt it assigns this worker. And `warnings`, the boot notes it prints (proposal 39) |
| `worker:catalogue` | worker → core | the selectable separation models, sent after `hello` because enumerating them is slow; repeats the full capability set |
| `worker:warnings` | worker → core | the full set of notes after the lyrics check: once after the first connect, and on every `worker:recheck` |
| `worker:heartbeat` | worker → core | free slots and the running job ids: on connect, and at the interval `welcome` names |
| `job:accept` | worker → core | the job was taken |
| `job:reject` | worker → core | the job was refused, with a required reason |
| `job:progress` | worker → core | stage + pct, for the phone's bar; also the lease keepalive. `etaSec` is declared, never set |
| `job:state` | worker → core | state name, attempt, active knob, and the verdict that caused the last transition |
| `job:complete` | worker → core | artifacts, facts (what actually ran), and the full decision trail. `stages` is set (`stage_clock`); `selection` is declared, never set |
| `job:failed` | worker → core | the error and whether it is retryable: an infrastructure fault or a refused publish (retryable). An unknown action is a `job:reject` ("unknown action: …") |
| `job:claim` | worker → core | "do I still own these job ids?", after an accept, on reconnect, and before publishing an unconfirmed job |
| `worker:welcome` | core → worker | the heartbeat interval, the ack timeout, the media store, the container for published stems. The worker reads the interval, the container, and a `mediaStore` of kind `object` as the bucket it publishes into (`MediaBucket`), so a worker with no shared volume still reaches core's media |
| `job:assign` | core → worker | job id, processing id, media id, job type, source URI, params |
| `job:cancel` | core → worker | the song left the queue (`core/src/lib/server/jobs/cancel.ts`), a test step ended, or a revoke |
| `job:revoked` | core → worker | the core reassigned this job: stop, and do not publish |
| `job:claim-ack` | core → worker | the answer to a claim: `owned`, `revoked`, `unknown` |
| `worker:recheck` | core → worker | the host tapped Check again on Ready for tonight: run the lyrics check now |
| `worker:config` | core → worker | the admin changed this box's settings: concurrency, threads, device, aligner or ASR model, each optional (`Configure`) |
| `worker:config-ack` | worker → core | the answer to a `worker:config`, by its `configId` (`ConfigAck`) |

`job:revoked` and `job:claim` make the ownership guard implementable, and they are deliberately BOTH a push
and a pull. `job:revoked` closes the window continuously, which a poll cannot. `job:claim` exists because a
push is exactly what a disconnect loses, and a disconnect is the event that causes a reassignment.

`job:state` exists so that "why did this job publish these lyrics" is on the job row, where `/metrics` and
the operator can read it, rather than in a process log. `job:progress` stays coarse on purpose: a stage is
for a progress bar a singer is watching, a state is for an operator.

`frames.parse` raises `ProtocolError` on an unknown or malformed inbound frame; the client logs and skips
it and keeps the connection (`transport/client.py`, `_on_frame`). Wire conventions: 05-worker.md §7.

---

## Configuration

`Config.from_env` (`host/config.py`) reads the environment. The one other reader is `artifacts/object.py`,
which takes the `S3_*` keys below and nothing else. An unknown backend, ASR model
or experiment name, a non-positive number (so `ENCORE_FLAC_LEVEL=0` too), or an uncalibrated
`ENCORE_ALIGN_MODEL` (`__main__.align_model_for`) is refused at startup with a message naming the variable
and the accepted values. A flag reads anything but `1`, `true`, `yes` or `on` as off.

**The boot profile.** On startup the worker picks its own performance settings from the device and the
cores it may use (the tightest cgroup `cpu.max` included, so `docker --cpus` and a systemd unit's `CPUQuota=` count), prints one line per pick with
the reason, and tells core in `hello` (`device`, `backend`, `threads`, `demucsJobs`, `concurrency`,
`vadThreads`, `emissionThreads` (on CPU, or off it when `ENCORE_EMISSION_THREADS` or `ENCORE_THREADS` is set by hand), `asrCompute`, `asrThreads`, `asrBatch`, `warmup`, `warmSeparator`, `protocol`, and `handSet`: the ones set by hand, so the speed page can mark each). Every pick below
marked "auto" is overridden by setting its variable. On a 32-core aarch64 CPU box with nothing set it
prints:

```
[worker] concurrency 2 (auto 2 (cpu, 32 cores, 124 GiB RAM: one song separates while another aligns))
[worker] threads 32 (auto 32 (cpu, 32 cores; the models take turns)); voice detection 16 (auto 16 (half the 32 cores, at most 16)); separators 16 (auto 16 (32 cores / 2 at once; 16 for a song alone)); demucs -j 2 (auto 2 (cpu, 16 separator cores: chunks in worker processes, a model each); 4 for a song alone)
[worker] asr compute float32 (auto (cpu)); threads 4 (auto 4 (32 cores, at most 4)); batch 8 (auto 8 (cpu))
[worker] warm-up on (auto on (ENCORE_WARMUP=0 turns it off))
[worker] warm separator on (auto on (ENCORE_WARM_SEPARATOR=0 turns it off))
```

and in a `docker --cpus 4` container on the same host, `threads 4`.

Right after the first dial, off the event loop, the warm-up fetches any missing checkpoint and loads the
models the first song would otherwise wait for, one line each (`[worker] warm: HUBERT_ASR_LARGE 7.4 s`).
Jobs are taken during it; one that arrives first loads what it needs itself, as before. demucs is not
loaded at boot, only its checkpoint fetched: on CPU the first song starts the warm separator, which keeps
the model and its `-j` pool workers loaded for the songs after it (`adapters/demucs_warm.py`;
[docs/arch/05-worker.md](../docs/arch/05-worker.md) §9.3). Auto skips the warm-up when under
4 GB of RAM or 5 GB of disk where the models are cached is free, since loading early would only crowd the
first song or fill the disk (`hardware.resolve_warmup`).

Concurrency is auto 2 on a CPU box with at least 8 cores and 15.0 GiB of RAM, which a 16 GB box
reports (a cgroup's memory limit counting), else 1. The cores are physical where Linux sysfs says which threads share one, so a 4-core
8-thread box keeps 1; elsewhere the logical count stands. It is always 1 on a GPU or MPS device, where the
separators take turns on the card. At 2,
one song's separation runs while another song aligns. The models in this process (whisper, the aligner,
pyannote, the zoo) take turns behind one process-wide lock (`host/mlrt.py`) and keep every core. Each
separator child gets the cores divided by the jobs running when it starts (the `separators N` part of the
threads line is the share with both running), and demucs `-j` follows those cores, so a song picked alone
keeps every core and `-j 4`. Measured on a 32-core box ([docs/arch/05-worker.md](../docs/arch/05-worker.md)
§9.2): 3 songs queued at once were ready 9–19% sooner at 2, a song picked alone took the same time, and the
worker peaked at 8.7 GB at 2 against 7.5 GB at 1. Sliced to 8 and 12 cores, 3 queued songs were ready 22%
and 17% sooner at 2, at a 7.5 GiB peak on 8 cores (aarch64; no x86 box measured yet).

| Variable | Default | Meaning |
| --- | --- | --- |
| `ENCORE_CORE_URL` | `ws://localhost:3000/ws?role=worker` | the core's websocket. The `/ws` path and `role=worker` are both required |
| `ENCORE_WORKER_TOKEN` | unset | the shared secret core checks on a `role=worker` upgrade; the same value on both sides, at least 24 random characters (`openssl rand -base64 24`), or core refuses to start. Wins over the file below. Sent as `Authorization: Bearer` on the upgrade, never in the URL, so a proxy's access log never holds it. Core refuses a token in the URL, so a worker from before #4640 needs updating. Never printed |
| `ENCORE_WORKER_TOKEN_FILE` | unset | the file core writes its token to when it has no `ENCORE_WORKER_TOKEN` (compose and `dev.sh` set it). Read at every dial, so a worker that starts first picks it up once core writes it |
| `ENCORE_WORKER_ID` | the id saved in `<ENCORE_DBOS_DB>.worker-id`: `worker-` plus 6 random hex digits, e.g. `worker-3fa2c1`, made at the first start | this worker's id. Core treats a repeated id as the same worker reconnecting, so two live workers must never share one. Unset, the worker keeps its saved id for as long as its state lives, whatever its MAC or hostname do; a state file from before the id was saved keeps the id it had. Set, it wins and nothing is saved |
| `ENCORE_WORKER_VERSION` | the build's | the version sent in `hello`. Unset, it's the build's, as core's is: `ENCORE_VERSION` (the image's build arg, which `dev.sh compose` sets), else `git describe` of the checkout, else `dev` |
| `ENCORE_WORKER_CONCURRENCY` | auto: 2 on a CPU box with 8 physical cores and 15.0 GiB (a 16 GB box), else `1` | jobs at once (above). Above 1, each separator child's threads are the cores divided by the jobs running when it starts |
| `ENCORE_THREADS` | auto: on CPU all cores (each separator child `cores ÷ jobs running`), else torch's own | torch's intra-op threads, and `OMP_NUM_THREADS`/`MKL_NUM_THREADS` for the demucs and roformer children; set, it is used for both, and for voice detection too |
| `ENCORE_VAD_THREADS` | `ENCORE_THREADS` when that is set, else auto: on CPU measured at boot by the warm-up (a quarter, half or all of the cores, whichever runs the VAD fastest), or half the cores at most 16 with the warm-up off; else torch's own | torch threads for the pyannote models alone: whisperx's voice detection, which runs inside every transcription, and the diarizer. On a 32-core box their pass is 5–12× slower at 32 threads than at 16 (proposal 40, `docs/arch/05-worker.md` §9.2) |
| `ENCORE_EMISSION_THREADS` | `ENCORE_THREADS` when that is set, else auto: all cores on CPU, else torch's own | torch threads for the alignment model's emission pass, prefetched beside whisper or not, so every word score is the same whichever path made it (`docs/arch/05-worker.md` §9.2) |
| `ENCORE_MEDIA_DIR` | `/media` | the shared media volume (core's `job:assign` names none). When core's `welcome` names a bucket (`MEDIA_STORE=object`), the worker publishes into that bucket too, where core looks; this directory still holds the job's scratch |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | unset | the bucket's key pair, the same names core reads, so one `.env` serves both. Read only by `artifacts/object.py`, and only in bucket mode; with neither set, boto3's own chain (`AWS_*` env, a profile, an instance role) answers. Never printed |
| `S3_SESSION_TOKEN` | unset | the session token for temporary keys (STS, SSO, an assumed role), sent only with the key pair above |
| `ENCORE_DBOS_DB` | `encore-worker.sqlite` | DBOS's durable state, per box. A relative path is relative to the working directory, and the worker id is saved beside it, so starting from another directory gives a new state file and a new id |
| `ENCORE_SEPARATOR_BACKEND` | auto | `torch` or `mlx` |
| `PYTORCH_ENABLE_MPS_FALLBACK` | `1` on Apple Silicon | torch's own setting: an op mps lacks runs on the CPU instead of failing the job. The worker sets it at boot unless you set it; `0` turns it off |
| `ENCORE_ALIGN_MODELS` | auto: one per 8 GB of RAM, 1 to 4 | alignment bundles (one per lyric language) kept loaded at once; the least recently used is freed when another loads, and reloaded if its language comes back ([docs/arch/05-worker.md](../docs/arch/05-worker.md) §9.4). With `1` and two jobs at once (`ENCORE_WORKER_CONCURRENCY`), two songs in different languages reload a model on every alignment, so keep it at 2 or more there |
| `MALLOC_ARENA_MAX` | `2` on Linux (glibc) | glibc's own setting: how many malloc arenas the process keeps. glibc's default (8 per core) grew a CPU worker about 100 MB a song; the worker sets 2 at boot unless you set it ([docs/arch/05-worker.md](../docs/arch/05-worker.md) §9.4) |
| `ENCORE_DEVICE` | auto | the compute device, overriding the hardware probe: `cpu`, `cuda`, `cuda:1` for the second NVIDIA card, `mps` or `xpu` (any other value stops the boot, naming it). A device or threads the admin changes from core (`worker:config`) is saved in `$XDG_CACHE_HOME/encore-worker/config-overrides.json` and read at boot where this and `ENCORE_THREADS` are unset; the worker exits with status 75 to take it, so run it under something that restarts it (the compose file does). The admin can't pick a device this box lacks, such as `cuda:5` with one card, and a saved one the box no longer has is dropped at boot |
| `ENCORE_ROFORMER_DEVICE` | auto: the box device, but `cpu` on MPS | roformer's own `--device`, the same values as `ENCORE_DEVICE`. `bs-roformer-infer` on MPS measured pathological, so a Mac runs it on CPU (#5660); `mps` puts it back to re-measure |
| `ENCORE_DEMUCS_JOBS` | auto: on CPU one per 4 separator cores, up to 4 and about 1 GB of RAM each; else `1` | torch demucs `-j`, chunks separated at once, picked per job from the cores its separator gets. Above 1 on CPU they run in worker processes, each with its own copy of the model (`adapters/demucs_pool.py`), because demucs's own `-j` threads share one model and returned NaN chunks, saved as a silent song (#1125). On 32 cores `-j 4` separated 3 songs in 0.31–0.97× their length against 0.46–1.34× at `-j 1`, with stems within one 16-bit step of `-j 1`'s, and the worker peaked at 7.6 GB rather than 4.0 GB. One per 4 cores rather than 8 made songs alone on 8 cores 3–8% sooner and 3 queued songs 5–7% sooner on 8–32 cores, with the same words ([docs/arch/05-worker.md](../docs/arch/05-worker.md) §2.6). Ignored on a GPU: demucs only pools `-j` on CPU |
| `ENCORE_ASR_MODEL` | `base` | the default whisper checkpoint: one of `ASR_MODELS` |
| `ENCORE_ASR_ENGINE` | auto: `cohere` on a CPU box with RAM for its jobs (11.5 GiB each) plus 16 GiB, transformers 5.27 or later, and `ENCORE_ASR_MODEL` at `base`; else `whisper` (on a CUDA card too, until the card bench sets its VRAM gate: docs/benchmarks/asr-cuda/README.md) | the engine behind the default ASR: `whisper` or `cohere` (Cohere Transcribe 2.0, fetched as safetensors only from `CohereLabs/cohere-transcribe-2.0` at a pinned commit, no remote code). Cohere's text is far better (WER 18.4% against base's 37.8% on the Jamendo 20) and about 10 s a song slower; whisper still detects a song's language for it and transcribes the languages Cohere does not read. A job naming another checkpoint gets that whisper (#5700). On a CUDA card, `cohere` set by hand runs on the card in float16 at batch 1 (#4679) |
| `ENCORE_ASR_COMPUTE` | auto: `float16` on CUDA, else `float32` | whisper's compute type: one of `ASR_COMPUTE_TYPES`. `int8` is never the auto pick: on CPU whisper ran up to 26% faster, but it dropped words and the alignment after it took longer, so songs were ready later on 5 of 6 readings (#5625) |
| `ENCORE_ASR_THREADS` | auto: the cores, up to 4 | whisper's CTranslate2 threads. 4 measured fastest on 32 cores, and 16 was no faster |
| `ENCORE_ASR_BATCH` | auto: `8`; `4` under 4 GiB RAM free; CUDA `16` from an 8 GB card (7.5 GiB), `4` under a 4 GB card (3.5 GiB) | voice segments whisper transcribes at once. Decoding one at a time was 10-15% slower on CPU with the same words (#3899); 4 saves about 0.5 GB at the same words |
| `ENCORE_WARMUP` | auto: on unless under 4 GB of RAM or 5 GB of model-cache disk is free | `0` skips the boot warm-up: nothing is fetched or loaded until a job needs it. `1` runs it whatever is free |
| `ENCORE_WARM_SEPARATOR` | auto: on a CPU box with 4 GB free plus about 1 GB per demucs `-j` worker | `0` starts torch demucs afresh for every song, as before. `1` keeps it past auto's RAM bar, on CPU torch only; elsewhere, or under 4 GB free at boot, it reads off. `auto` is the same as unset. One is kept, while nobody uses it; it is let go after 20 songs, 10 idle minutes, a failure, or under 4 GB free |
| `ENCORE_ALIGN_MODEL` | `HUBERT_ASR_LARGE` | the English alignment bundle, a torchaudio pipeline name with a calibration row; set, it wins over a job's `aligner` (the admin's model profile) and is the only aligner the worker lists |
| `ENCORE_ALIGN_EXPERIMENTS` | none | comma-separated names from `ALIGN_EXPERIMENTS`: most switch on an arm, seven switch off a default-on feature (04-alignment.md §14) |
| `ENCORE_FFMPEG_BIN` | best available | the ffmpeg to run (`host/ffmpeg.py`, 05-worker.md §5) |
| `ENCORE_YTDLP_BIN` | `yt-dlp` | the yt-dlp to run |
| `ENCORE_MLX_BIN` | `demucs-mlx` beside the worker's Python, else from PATH | the demucs-mlx to run. `stems` is only advertised on the mlx backend when it is found |
| `ENCORE_ANNOTATE` | on | `0`, `false`, `no` or `off` switches off the MusicBrainz annotation after a fetch |
| `ENCORE_ZOO_MODEL_DIR` | `$XDG_CACHE_HOME/encore-worker/separator-models` | where separator checkpoints are cached, deliberately not `/tmp` |
| `ENCORE_KEEPALIVE_SEC` | `10` | progress interval while a long step runs; must stay well under the core's progress lease |
| `ENCORE_JOB_CEILING_SEC` | `21600` | how long, from job start, the keepalive vouches for a job |
| `ENCORE_PUBLISH_STEM_FORMAT` | `flac` | `flac` only, since the encoder writes nothing else: any other value refuses to start, and a `welcome` announcing another still gets FLAC under `.flac` |
| `ENCORE_FLAC_LEVEL` | `5` | FLAC compression level |
| `ENCORE_OFFLINE` | off | no outbound internet: skip the lyrics providers; captions and ASR still run. When the `ENCORE_ASR_MODEL` checkpoint isn't cached, the worker logs `auto lyrics off: ...` at start and skips ASR, so a song with no other words completes with no lyrics and the host can paste them |
| `ENCORE_SAVE_MUSIC_VIDEOS` | off | each song's first separation also keeps its music video from the watch URL, alongside separation so ready never waits: muted, 480p H.264 (`derived/video/<id>.mp4`, about 13 MB a song), with its brightness beside it, for the TV's backdrop (proposal 31). It saves each video: check you're allowed to |
| `ENCORE_LRCMUX_URL` | `https://api.lrcmux.dev` | the lyrics multiplexer, tried first |
| `ENCORE_LRCLIB_URL` | `https://lrclib.net/api/get` | the direct provider |
| `ENCORE_AMLL` | on | `0` stops looking songs up in amll-ttml-db, read only for backing vocals' timing (docs/arch/05-worker.md §6); off when offline |
| `ENCORE_HTTPS_PROXY` | unset | an explicit proxy for provider lookups; unset falls back to the standard variables |

One is set rather than read: importing `encore_worker` sets `ORT_DISABLE_TELEMETRY=1` unless it is already set, and
the image sets it too. Otherwise onnxruntime's telemetry sends usage events to Microsoft and writes a
`:memory:.ses` file into the working directory (#1307). `ORT_DISABLE_TELEMETRY=0` turns it back on.

---

## Development

```bash
uv python install 3.12        # uv fetches a pinned interpreter
uv sync --frozen --extra ffmpeg --extra romanize --extra object   # base + the dev group, as CI installs it: no torch
uv run pytest -m "not ml"     # the fast suite
uv run ruff check . && uv run ruff format --check .
uv run mypy

uv sync --extra cpu --extra ml --extra text --extra romanize --extra nonlatin --extra translate    # the ml tests, CPU
uv sync --extra cu128 --extra ml --extra text --extra romanize --extra nonlatin --extra translate  # the same, NVIDIA
```

The extras (`pyproject.toml`): `cpu` / `cu128` pick the torch wheel index, `ml` is the model stack, `mlx`
the Apple-silicon separators, `audiosep` the separator zoo, `ffmpeg` a bundled ffmpeg, `object` the bucket client, `text` text
extraction and language identification, and `romanize` + `nonlatin` the non-Latin lane. `dev.sh` and
`docker/worker.Dockerfile` both install `romanize` and `nonlatin`. Without them `build_romanizer` answers
None, so no CJK line gains its second script, and the per-language stage-2 table cannot route zh or ko to
MMS_FA (04-alignment.md §9.2). They stay extras so the CI install (above) has no `nonlatin`,
which is the configuration the hermetic tests assert the absent behaviour on. MMS_FA's CC-BY-NC attribution is
04-alignment.md §14.2. `translate` is `sentencepiece` alone, for the English line under a CJK lyric (proposal 49,
04-alignment.md §11.4); `dev.sh` and the image install it too. Without it `build_translator` answers None and no
line gains a `translation`. Its opus-mt models are fetched on first use and converted into the user cache, about
80 MB per language. `object` is boto3, for a core that keeps media in a bucket (`MEDIA_STORE=object`);
`artifacts/object.py` imports it only when core's welcome names one, and the image installs it. A worker
without it facing such a core fails the publish: "installed without the `object` extra".

`cpu` and `cu128` are declared mutually exclusive in `[tool.uv]`, which lets one lockfile hold both
resolutions. The pins are identical between them; only the wheel index differs, so switching backends
cannot silently move a model version. `tests/test_packaging.py` holds that and the other resolution
invariants as assertions, because each one is a workaround for a measured failure.

### The test suites

```bash
uv run pytest                 # everything; needs the `ml` extra for the model-backed tests
uv run pytest -m 'not ml'     # the fast suite: no torch, no models (CI runs this on every worker PR)
uv run pytest -m dbos         # through a real DBOS on temp SQLite (needs SQLite >= 3.42)
uv run pytest -m ml           # against real models and synthesised speech
```

`--strict-markers` is on. A mistyped marker is an error, not a warning, because `-m 'not ml'` silently
running a test that needs gigabytes of checkpoints looks like a broken test rather than a broken marker.
Anything a marked suite proves that the fast suite could also prove belongs in both, since `-m ml` is
deselected on every edit.

CI: `.github/workflows/ci-worker.yml` runs ruff, mypy and the fast suite on PRs that touch the worker or
the docs it cites. `.github/workflows/ml.yml` runs the whole suite, `ml` included, on a schedule.
`tests/test_docs_pointers.py` fails when a `docs/` path, section or title the code cites stops existing.

---

## Running it

Run it natively with the main README's command, [The process worker](../README.md#the-process-worker): it picks
the torch wheels, installs the extras `dev.sh` does, and sets the three variables a run needs
(core's address, the media folder core serves, and the token file core made). With fewer, core refuses the socket
or serves files the worker never wrote.

`dev.sh` at the repo root runs the core and the worker together, and `docker/compose.yaml` runs the worker
image (`docker/worker.Dockerfile`) against `ws://core:3000/ws?role=worker`. `dev.sh` picks the torch wheels by
itself and prints the pick and why, e.g. `torch cu128: nvidia-smi sees a GPU`:

| Box | Torch |
| --- | --- |
| Linux x86_64 where `nvidia-smi -L` sees a GPU | `cu128` |
| Apple Silicon | `cpu`, with the Metal separators from the `mlx` extra |
| Linux aarch64 with NVIDIA (GH200, DGX Spark) | `cpu`, because the lock carries `cu128` wheels for x86_64 only |
| anything else | `cpu` |

`ENCORE_TORCH_EXTRA=cpu|cu128` overrides the pick, and also the `cu128` that `./dev.sh compose --cuda` builds by
default.

YouTube needs two things outside `dev.sh` and the image, which set both up: [deno](https://deno.com) on PATH,
and the line `--remote-components ejs:github` in a yt-dlp config (`~/.config/yt-dlp/config`, or copy
`docker/yt-dlp.conf` there). Without them every YouTube song fails with "Requested format is not available",
and the worker prints a warning at boot.

A box with no capabilities still connects and says so rather than exiting. A process that vanishes leaves
an operator guessing, and the core simply routes nothing to it.

### Where it runs

| Platform | Supported | Notes |
| --- | --- | --- |
| macOS, Apple Silicon | native (`bash dev.sh`), or Docker on CPU | Docker has no GPU on a Mac (no Metal in the VM), so a native run is the fast one |
| Linux x86_64 / aarch64 | native or Docker | NVIDIA in Docker: `./dev.sh compose --cuda`. A native aarch64 install of the `ml` extra is unverified (`torchcodec` has no linux-aarch64 wheel); Docker is the tested path there |
| Windows | WSL2 + Docker only (`docs/deploy/WSL2.md`) | Native Windows is NOT supported: cancel and timeout use `os.killpg`, which Windows lacks, and `dev.sh` is bash |
