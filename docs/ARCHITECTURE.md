# Encore — Architecture

> **Status:** living · canonical description of the system as built.
>
> This is the one architecture document: how the system works. The rules a change has to respect live
> beside it, in [`SERVER.md`](SERVER.md), [`FRONTEND.md`](FRONTEND.md), [`TESTS.md`](TESTS.md) and
> [`E2E.md`](E2E.md); subsystem contracts as checkable requirements are in [`arch/`](arch/README.md).
> Open work is tracked in GitHub issues.

## 1. Product and core loop

Encore is a self-hosted karaoke server with two surfaces:

- **Phone remote:** QR join (a name, no signup), then three tabs (Discover at `/`, Playlists, You) under the
  Now bar, whose drawer holds the song on stage with its controls (`/now`) and the line (`/line`). One-tap add,
  singer-owned reordering, and the live controls (transport, ±key, guide level) on the drawer's song card.
- **TV/stage:** one `/tv` page that picks its screen (attract, lobby, intro, the lyric stage and the rest) from the
  room's snapshot, plays the song from one `<audio>` element, and shows the join code.

The loop is deliberately simple:

> phone queues → server decides rotation → TV renders → server broadcasts truth → phones converge.

Round-robin is by **singer**, not FIFO: everyone's first pick before anyone's second, the song on stage and every
queued duet counted as a pick for its singer and its partner. A song processing at the front is skipped without losing
its fairness position (the **held-slot rule**).

## 2. Deployment and stack

```
┌─ Container 1: encore-core ───────────────────────────────────────┐
│ Bun · SvelteKit/Svelte 5 · Bun.serve HTTP + native WebSockets    │
│ Drizzle + bun:sqlite (WAL) · in-memory authoritative room state  │
│ yt-dlp + ffmpeg · phone UI + TV UI + REST + realtime hub         │
└───────────────────────────────────────────────────────────────────┘
┌─ Container 2: encore-worker ─────────────────────────────────────┐
│ Python · separator · WhisperX · ffmpeg                            │
│ dials home over WebSocket · stems + lyrics alignment             │
└───────────────────────────────────────────────────────────────────┘
```

| Layer   | Choice                               | Constraint it satisfies                                        |
| ------- | ------------------------------------ | -------------------------------------------------------------- |
| Runtime | **Bun 1.4.3**                        | native WS pub/sub, `bun:sqlite`, `Bun.spawn`, one core process |
| UI      | **SvelteKit + Svelte 5 runes**, PWA  | small bundle, fine-grained updates, phone-first                |
| Adapter | `svelte-adapter-bun`                 | SvelteKit handler and WS hub served by `core/server.ts`        |
| DB      | **Drizzle + bun:sqlite**, WAL        | durable index and party state without another service          |
| Worker  | **Python**                           | isolates the multi-GB ML stack from core                       |
| Media   | yt-dlp + ffmpeg                      | source resolution, decode, encode, probing                     |
| Storage | local roots or S3/MinIO `MediaStore` | single-box default, remote-worker seam                         |

**Locked:** do not re-litigate Bun/Node/Deno. Performance comes primarily from the architecture, but
Bun's primitives map directly to it.

Repository shape:

```
core/                       the Bun + SvelteKit app
  src/lib/contract/         the socket contract and types for both ends; the queue reducers, server only
  src/                      SvelteKit surfaces, the authoritative backend under src/lib/server/
  server.ts                 Bun.serve entry: the SvelteKit handler and the WS hub in ONE process
  drizzle/                  SQLite migrations
  tests/                    unit/ (bun test) and playwright/ (browser e2e)
worker/                     Python worker: encore_worker/ package, tests/, pyproject.toml
lists/                      the lists service (#6104): provider adapters, host, matcher test; core imports it for now
docker/                     core and worker Dockerfiles, compose files (base, cuda, intel), .env.example
docs/                       this file, LAYOUT, SERVER, FRONTEND, TESTS, E2E, plus arch/, benchmarks/, deploy/
dev.sh                      local dev runner: core + worker natively, no Docker
```

## 3. Authority and realtime

Core is the single authority for queue and playback. Phones predict and command; TV renders and
reports telemetry; workers report progress and artifacts.

```
phone  ── commands ──► core ── queue/playback/media broadcasts ──► all clients
TV     ── telemetry ─► core
worker ── dial-home job protocol ─► core
```

The socket's frames (D-01, `core/src/lib/contract/socket.ts`):

| Frame                          | Direction  | Purpose                                                 |
| ------------------------------ | ---------- | ------------------------------------------------------- |
| `hello {epoch, rev}`, `resync` | in         | join or rejoin; a resync asks for a whole snapshot      |
| `cmd {opId, op}`               | in         | every command, one intake                               |
| `snapshot`                     | out, one   | the room as this viewer sees it, with `epoch` and `rev` |
| `delta {from, rev, d}`         | out, each  | what changed since this socket's last view              |
| `ack {opId, rev, undo?}`       | out, one   | the command applied, or was applied before              |
| `reject {opId, code}`          | out, one   | the command refused, with a typed `ErrorCode`           |
| `event`                        | out        | notices                                                 |
| `hb {t0?}`                     | in and out | the heartbeat; the server echoes a client's `t0`        |

### One command, from frame to every socket

1. The phone sends `cmd`; `parseClientFrame` checks the frame. Its op applies on the phone at once
   (`party/ops.ts`), not through the server's reducer: the deltas that follow are the truth.
2. `ws/room-ops.ts` routes the op (react, the line ops through `realtime/line-cmd.ts`, `line.undo`, `play.*`); the hub
   checks it, and a refusal is `reject` with its code (`locked`, `not_yours`, `stale`, `not_joined`, …).
3. Applied, the hub persists and publishes `changed {kind: 'queue'}`, a signal with no payload, through the one
   sink (`setPublish`; HTTP routes use the same one).
4. The sink diffs the room once, logs those deltas as one `rev` in the ring, and sends each socket its own deltas
   from the view it last had. Then the sender gets `ack` at that `rev`.
5. A resend that already applied (the op ledger, or a sung turn's late Add, #4172) applies nothing. The hub
   publishes the same `changed` signal, and the sender gets `ack`.
6. A reconnect's `hello {epoch, rev}` gets an empty delta at that rev (nothing missed), the missed deltas from the
   ring in one frame, or a snapshot. One frame, so a phone never walks through a song that ended while it was away
   (#5205); it says "Connected again" once that answer is applied. The ring keeps deltas only, no event payloads; a
   replay across a hidden surprise is a snapshot. A rev gap sends `resync`.
7. An op whose socket drops before its answer is sent once more on the next socket, with its opId (#5204): step 5
   answers it with its first ack if it had landed. Only a second drop, or no socket back within 10 s, fails it.

The TV needs about 1.5 Mbps to the box (#5206). The stage stem is a full-size file (FLAC, about 1 Mbps), so on a
slower link the TV plays the song slower than real time, in stalls too short for its stall notice. The TV belongs on
the room's wifi, not a phone link.

Validate every client field before it reaches state or SQLite: one missing `singerId` once killed the whole server.

### Where the client's copy of that truth lives

The phone's half of the loop above is owned by ONE object rather than by a route: the party client,
`core/src/lib/party/client.ts` (`PartyClient`, one per document), and the store it writes,
`core/src/lib/party/store.svelte.ts`. It holds the D-01 socket and the room as the last snapshot and deltas left
it. The old owner, `stores/room.ts`'s `RoomLink` with its `QueueStore` and `WsClient`, went with the old wire
(#2177). Beside the client: its options and store types (`client-types.ts`, re-exported by `client.ts`), its four
timeouts (`socket-timers.ts`) and the phone's turns that were yours (`your-turns.ts`).

The socket is not a property of a route — one phone joins one room once — so two properties of the owner are
deliberate:

- **The socket lives for the DOCUMENT, not the route.** `openParty()` returns the one client a document has,
  and nothing closes the connection on navigation, so a tab switch keeps it. The document closing takes the
  socket with it.
- **Only the phone shell connects.** `EncShell`, which the `(client)` and `(moment)` layouts mount, wraps the
  phone's screens and nothing else, so `/tv` — which holds its own `role=tv` socket — never opens a second
  `role=phone` one and is never registered as a singer. The surfaces outside those groups are the same three
  exemptions the phone-route walk enforces: `/tv`, `/admin` and `/components`.

### The phone's surfaces

The `(client)` layout docks the **Now bar** at the bottom (`core/src/lib/client/nowbar/`, G-18) with the tab bar
under it: Discover `/`, Playlists `/playlists`, You `/you`. The bar's pill says what is on stage and where you are
in the line, and a tap opens the **drawer**, the layout's own, at `/now` (the song card: transport, key, guide
level, cheers) or `/line` (the line, with reorder). The live controls sit on the song card because they act on the
song on stage, which is not in the line. `--dock-h` is the bar's measured height, so every scrolling column
reserves it. docs/FRONTEND.md has the details: [App navigation](FRONTEND.md#app-navigation-g-19) and
[The Now bar pill](FRONTEND.md#the-now-bar-pill-g-18).

The routes divide by the question each answers:

| Surface                                                              | Answers                   | Notes                                                                                 |
| -------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------- |
| `/` (Discover), `/search`, `/browse/[shelf]`, `/crates`, `/surprise` | what can I sing           | Discover's shelves and crates; Search runs its queries from the page as you type      |
| `/now`, `/line`                                                      | what is on, and who is up | the drawer, shallow over the page beneath (AR-33); a cold load opens it over Discover |
| `/song/[mediaId]`, `/song/[mediaId]/report`, `/save/…`, `/duet/…`    | this one song             | sheets, shallow from a card; a cold load opens the sheet over Discover (AR-32)        |
| `/playlists`, `/you/*`                                               | my songs, and me          | playlists, name, account, this phone, past nights                                     |
| `/room/*`                                                            | how this room runs        | C-01's settings areas (turns, sound, TV look, phases, screens, crates, people, host)  |

The full-screen moments (`/join`, `/turn`, `/ended`, `/removed`) are the `(moment)` group's, with no Now bar. The
old dock, its Queue sheet, `/queue` and `/library` are gone: [The old dock and `/queue`,
deleted](FRONTEND.md#the-old-dock-and-queue-deleted) says where each part went.

## 4. Rotation, presence, and room state

### Rotation

`insertEntry` / `assignSeqs` / `applyAndReseq` own the order (the policy runs in `insertEntry`). Only `done`
entries are terminal, pruned on apply and hydrate. A not-ready file entry is skipped by `isEntryReady` but keeps its
`rotationSeq`, so processing never burns a singer's turn.

WHICH ordering is a room setting (`RoomSettings.queueOrder`), and the registry is
`core/src/lib/contract/queue/queue-order.ts` (built with `makeRegistry`, like every other flat registry): fair
rotation (the default and the pre-setting behaviour),
first-come-first-served, a stable shuffle, whoever-sang-longest-ago, and manual. Adding one is a registry
entry plus one pure function — as long as it needs nothing but the queued entries and `Ordering`.

Three things make this work, and all three are load-bearing:

- **The ordering is threaded, not looked up.** Every function takes an optional `Ordering`
  (`{ order, lastSungAt }`) defaulting to fair, so a caller with no settings to hand behaves as it did
  before the setting existed. The server assembles it in ONE place — `orderingOf(deps)` in
  `realtime/queue-refusals.ts` — because a second source is how the server comes to pick a different "next" than
  the queue every client is looking at.
- **Only the server orders.** `applyAndReseq` runs on the server alone; phones send ops (`party/ops.ts`)
  and take the order from the room's deltas, so no phone predicts with a policy the room isn't using.
- **No page changes it.** Since D-43 (OD-07) the order is read-only on the wire: `PUT /api/room/settings`
  refuses `queueOrder` with `400 bad_request`, so a room stays on fair rotation unless its row is set by
  hand. `rotationSeq` is stored per entry, so such a change shows at the next `state.reorder()`;
  `reorder()` returns null when the order is unchanged and never interrupts the current song.

`least-recently-sung` reads `Singer.lastSungAt`, stamped at song START (their remaining picks should
drop behind everyone else's the moment their turn begins). It lives on the singer, not in `plays`,
because that table deliberately carries no singer id: this records THAT someone sang and when, never
what. With no history the policy is exactly fair, so a party starts identically either way.

A drag-reorder stays policy-agnostic: `reorderWithinSinger` rewrites the stored list, permuting the
singer's own songs among the queued slots that singer already holds, so no other singer's row shifts and
nobody can jump anybody. (`moveToIndex` is the cross-singer sibling, counting every queued entry.) The
phone therefore offers reordering **unconditionally**. It did not always: while rank under `shuffle` was
re-derived from the entry id a move was a legal no-op there, and the arrows were hidden for it. Nothing
re-derives a position now — the stored list is the source of truth — so there is no ordering that can
discard a move.

### Presence

The WS upgrade identifies a singer from the session cookie. `PresenceTracker` is ref-counted and
broadcasts only on 0→1 / 1→0. `queue:sync` carries the current online snapshot. Never infer presence
from the `participants` table — it is persistent and append-only.

### Which screen the TV shows

`/tv` renders `core/src/lib/tv/TvApp.svelte`, which paints the server load's `TvSnapshot` at once and keeps it
current from its one `role=tv` socket. `screenOf(snapshot, local)` (`lib/tv/screen-of.ts`, pure) picks the T- screen
in order: offline for over 3 s and not mid-song (T-16), shut out (T-15), sound blocked on the main screen (T-07), a
copy's board or words role (T-13, T-14), then the room's scene (attract, lobby, intro, the lyric stage and the rest).
The screens are `lib/tv/screens/`. docs/FRONTEND.md has each one, from [The new TV](FRONTEND.md#the-new-tv-enc-tvf-001).

### Behind the lyrics

D-44's `tvBehind` (`lib/tv/behind.ts`, pure) is `one` (the night's colour), `beat` (the song's three colours over it)
or `viz`, the visualizer band (`stage/StageViz.svelte`). The band's canvas is the `beat-visualizer` TV extra
(`lib/tv/extras/beat-visualizer/`), loaded with a dynamic `import()` only while the box has it on
(`extras-load.ts`), so the base `/tv` chunk carries none of it; off, or while it loads, the band is one static
gradient with no canvas.

Nothing on the TV analyses the audio live. The worker precomputes the song's energy envelope, onsets and palette
(`derived/visual/{id}.json`, read by `song-colours.ts`), and the TV reads them on the lyrics' own clock, so the beat
is as exact as the words. There is deliberately no spectrum or oscilloscope: an envelope is not a spectrum.

**Motion budget.** `lib/tv/frame.ts` owns the page's one `requestAnimationFrame` chain (lint rejects any other under
`lib/tv`); the canvas registers on it at 30 fps and leaves when it unmounts, and the chain stops while nothing is
registered or the page is hidden.

### Colour tiers

Retired with the old screens (ENC-CLN-002). The OKLCH singer and stage tiers (`presentation/colors.ts`) had no
caller left once the old TV and the colour ring went (#2177). A singer's colour is one of the design system's ten
slots (`--enc-color-singer-*`), measured by DS-17, and the lyric reel keeps its own legibility with a text stroke
on any field. The room stores no colour (D-44's `tvBehind` is beat, one colour or visualizer).

## 5. The TV's player

The TV plays every song from ONE `<audio preload="auto">` element, made on the first song and kept for the page's
life (`lib/tv/stage/page-audio.ts`), routed once into the page's one AudioContext (`lib/tv/clock.ts`):
instrumental and guide gains, then the pitch worklet, then the speakers (`stage/stageAudio.ts`). It follows the
room's `now` (the song, play and pause, a real jump, key and guide level) and anchors the song clock on the element's
own events, so the lyrics and the progress read what the room hears. Nothing plays unprocessed: every song is a
separated instrumental, so there is no video and no second player.

The TV never decides what plays next. Its telemetry reports the song's end, and only the seat's counts (SERVER.md
[The TV seat](SERVER.md#the-tv-seat)); core's rotation advances and the TV follows the new `now`. When a
singer's phone shows Start (D-37), T-03's singer reveal plays between songs and builds the audio graph during it, so
the stage's arrival doesn't; otherwise it is a hard cut. A stall shows Catching up after 1 s, reloads at 4 s and reports the song failed
at 8 s, but only while the TV can reach core: with the link down it holds, and once the link is back it reloads the
song at the room's playhead and watches it again (#4629). The phones say "You're up" only once the TV confirms the start
([The TV confirms a start](SERVER.md#the-tv-confirms-a-start)).

Implementation: `core/src/lib/tv/stage/stageAudio.ts`, `stage/page-audio.ts`, server `realtime/player.ts`;
docs/FRONTEND.md's [The mid-song lyric stage](FRONTEND.md#the-mid-song-lyric-stage-t-04) has the rest.

## 6. Media identity and storage

### Identity

`sourceRef` is **immutable origin identity**. Processed playback lives in `Media.instrumentalRef`, and
players call `playbackRef(media)`. Never overwrite `sourceRef` with an artifact path: doing that made
a result unmatchable against its own future searches and minted duplicate unprocessed rows.

### Playability

**Nothing plays unprocessed.** A song is playable when it has a separated instrumental, and not
before — no YouTube embed, no singing over the original vocals, and a local library file is a process
candidate like any other source rather than a special case.

`playbackRef` returns `''` for anything unprocessed and `isPlayable` is defined in terms of it, so "what
do I load" and "is there anything to load" cannot disagree. Both require a `ready` status **and** an
`instrumentalRef`: the two are written by separate steps, and a status running ahead of its artifact
would hand the player an empty source. `listReady` mirrors the same rule, so a browse row can never
resolve to a file that is not on disk.

This replaced a `playMode: 'iframe' | 'file'` column that encoded two questions at once — is this ref
a playable file, and has it been processed — leaving two sources of truth for playability. `stemStatus` +
`instrumentalRef` already answered the second; the first stopped existing when the embed path did.

Readiness therefore has three honest states: `ready` (processed), `processing` (a job in flight, rotation
holding its slot), and `unacquired` (nothing to play yet). The third used to mean "playable as-is,
with the original vocals", which is why it was renamed rather than reworded.

### Search sources

A query with no `?source=` asks the **default set** — `ytmusic` + `local` + `spotify` — and `?source=`
narrows. The phone has no picker for it: it searches `/api/songs/search`, which always asks the default set;
`?source=` (including `all`) is only on `/api/search`, which the Playwright fixtures use:

| Source    | What it searches                                    | In the default set?                                            |
| --------- | --------------------------------------------------- | -------------------------------------------------------------- |
| `ytmusic` | YouTube Music's catalog (`songs` filter, InnerTube) | **yes** — catalog rows: the real artist and the track duration |
| `local`   | files on this box (a disk-scan FTS index)           | **yes** — the user's own media, and it is in no other index    |
| `spotify` | Spotify metadata only — never acquirable            | **yes** — clean canonical artist/title as an annotator         |
| `youtube` | all of YouTube, keylessly via `yt-dlp ytsearch`     | **no** — reachable as `?source=all` or `?source=youtube`       |

**Plain `ytsearch` is not in the default.** What that buys, measured: the real performer instead of a
channel name ("The Black Eyed Peas", not "Tasty"), the track duration instead of a video length, and a
median **459 ms against 1628 ms** — `ytsearch` spawns a yt-dlp subprocess, and on one probe it was killed
at its 10 s timeout and returned nothing where `ytmusic` answered.

What it costs, also measured — and the first draft of this section overstated the case, so the correction
is worth keeping. An initial sweep of 18 hard queries "returned a usable hit for every one", but that sweep
had **no negative control**, and the `songs` filter _never returns empty_: `zzzzzzznotasongzzzzzz` answers
with "A Million Laughing Emoji's". It measured "did rows come back", not "did the right song come back".
Against a SPECIFIC upload the catalog substitutes a catalog entity — `bohemian rhapsody live aid 1985 full`
leads with a 148 s studio-soundtrack cut where `ytsearch` finds the actual performance.

A narrowed default whose escape hatch only appears when nothing matched has no escape hatch at all, because
nothing-matched is a state this default cannot reach. `?source=all` on `/api/search` adds `ytsearch` back.

The default is a SET rather than simply `?source=ytmusic` because of `local`: those are the user's own
files, they live in a disk-scan index rather than the catalog, and narrowing to a single source would
silently hide them.

`ytmusic` results are tagged `source: 'youtube'`, deliberately: a music hit IS a YouTube video id, so
the same video found both ways collapses to one library row (origin identity is `source` + `sourceRef`),
and the fetcher, thumbnail derivation and retention all already speak that identity. Where a hit was
FOUND is not part of what it IS. InnerTube is unofficial, so every field read is defensive and a
reshaped response degrades to an empty result — `safeSearch` already treats a dead source as a miss.

### Metadata provenance

A YouTube title is not metadata. `Media.artist` holds whatever the source reported — often a channel
name like "Music of All Times" — so two derived fields carry what the song actually is:
`artistCanonical` and `titleCanonical`. They exist because the LRCLIB query matches on
`artist_name` + `track_name`, and library browse groups by artist.

They are filled in two tiers, and `Media.annotation` records which:

| Source        | Means                          | Set when                                                      |
| ------------- | ------------------------------ | ------------------------------------------------------------- |
| `normalizer`  | a title parse and nothing more | search materialises a result, gated on `confidence !== 'low'` |
| `musicbrainz` | a citation, with an `mbid`     | a `fetch` job identified the download                         |

**Refusing is the design.** A wrong artist is worse than a missing one: it silently poisons the lyrics
query that consumes it, and afterwards it is indistinguishable from a correct one. So a lookup with no
confident artist/title does not happen, a MusicBrainz match must AGREE on both names after
normalisation rather than merely score well, and duration decides confidence (±2s → `high`, ±5s →
`medium`, beyond → nothing written). ±2s is not arbitrary: it is the tolerance LRCLIB itself matches
on, so a `high` annotation is by construction good enough for the lookup that consumes it.

**Never regresses.** Once a media holds a `high` citation, a later `medium` cannot overwrite it — a
re-fetch or a backfill would otherwise turn a known-good artist back into a guess. A `normalizer` value
is always overwritable, because a citation beats a parse even at medium confidence.

That rule needs memory, so the citation persists on the `media` row: `mbid`, the annotation's
source+confidence (only ever as a complete pair), and the per-field `provenance`, all exported to
`meta/` with the row. Every write of the row decides its names again (`namesOf`, `names.ts`) from the
row's earlier provenance, and refuses to downgrade a citation back to a re-parse of the raw title — the
same regression, reintroduced through persistence.

Album and year are deliberately **not** taken from MusicBrainz. Measured against the real service they
resolved "Take On Me" to a 1991 hits compilation and "Bohemian Rhapsody" to an undated bootleg, because
a search hit's release list is partial and the recording is chosen by duration, so a live cut matching
the file's length brings its own release with it. A trustworthy album needs a second release-group
lookup.

### Storage classes

Split by **replaceability**, which makes backup and eviction policy obvious:

| Class   | Default root         | Contents                                     | Policy                          |
| ------- | -------------------- | -------------------------------------------- | ------------------------------- |
| state   | `DATA_DIR`           | SQLite: the library, queue, singers, jobs    | small; back up                  |
| audio   | `ENCORE_AUDIO_DIR`   | native downloaded originals                  | unrecoverable; never auto-evict |
| derived | `ENCORE_DERIVED_DIR` | stems, lyrics, captions, video, song colours | regenerable; first to evict     |
| meta    | `ENCORE_META_DIR`    | one-way JSON export of each song's row       | tiny; portable; back up         |

Refs remain portable relative strings whose first segment selects the root:

```
audio/<id>.<ext>
derived/stems/<id>-instrumental.flac
derived/stems/<id>-vocals.flac
derived/stems/<id>-guidemix.flac
derived/lyrics/<id>.json
derived/captions/<kind>/<id>.captions.<ext>
derived/visual/<id>.json
derived/video/<id>.mp4      (only when asked for: docs/SERVER.md, "A music video is kept only when asked for")
derived/video/<id>.json
meta/<id>.json
work/<jobId>/
```

The `media` row is the truth (#5429), with its tags, lyrics edit history and "They're different" pairs
in their own tables: raw source metadata, canonical metadata with per-field provenance, artifact refs,
Keep, play count and last play, added and fetched dates. `meta/<id>.json` is a one-way export of it,
written after every change, which boot imports into an empty `media` table, so `db:reset` keeps the
library. Runtime code never reads it, and hand edits to it are not supported. IDs, not titles,
name files. `safeMediaPath` performs containment per root.

### Audio policy

- Raw audio keeps YouTube's native container — no useless lossy→WAV transcode.
- Worker decodes transiently for separation; `work/<jobId>` is deleted by the **worker** that owns it.
- Instrumental is **16-bit FLAC**: the file heard at volume gets no second lossy generation.
- Vocals are **16-bit FLAC** (they were AAC 192k): they feed ASR and pitch analysis AND are played
  to the room as the guiding track, so they get the same no-second-generation treatment. Sharing one codec
  with the instrumental is also what makes the two decode to a sample-exact common start.
- The **guide mix** is both stems in ONE 4-channel FLAC (ch 0/1 instrumental, ch 2/3 vocals), split apart
  in WebAudio on the TV. It exists so the guiding track shares the instrumental's playhead and cannot
  drift; two media elements are two clocks and cannot be sample-locked from script. Written whenever the
  separation produced a vocals stem, and best-effort: a failed guide-mix encode publishes the stems alone
  (`worker/encore_worker/steps/separate_steps.py`). It roughly DOUBLES a song's derived stem bytes, which is
  the cost of the guarantee.
- Demucs emits 44.1 kHz; removing explicit `-ar 44100` is hygiene, not a sample-rate change.
- Stereo is the source ceiling; a 5.1.2 receiver upmixes it.
- `ENCORE_MEDIA_MAX_GB` is an optional soft cap; eviction is derived-only, true-LRU. A fetched song's kept
  original counts as derived, since its watch URL re-acquires it; an upload's original never does. So does a
  song's cover in `derived/thumbs/`, which the cover route caches there (#5484); retention and a song's delete
  clear it with the song.

Measured migration: old per-song storage ~108 MB → ~14–21 MB depending on FLAC complexity; live
`derived/` fell from 911 MB to 136 MB without dropping library songs. The guide mix adds roughly the two
stems again, so a song that has one costs ~28–42 MB of `derived/` — **re-check `ENCORE_MEDIA_MAX_GB` after
enabling it**, since eviction is whole-song and crossing the cap costs a full re-separation to undo.

## 7. Worker and job lifecycle

Workers **dial home** to core, advertise `capabilities` and `concurrency`, and receive jobs over WS.
The durable SQLite ledger deduplicates `(mediaId, jobType)`.

```
queued → assigned → running → ready
   ▲         │          │
   └─ timeout/reject ───┘ (a lease timeout spends an attempt, retry until max;
                          a reject requeues and spends none)
                          └─ nonretryable/exhausted → failed
```

- Ack lease: assignment must be accepted in 10s.
- Progress lease: running job must report at least every ~30s.
- Reaper requeues expired jobs, each expiry costing an attempt, and fails them at the cap; boot resets
  orphaned `assigned`/`running` to `queued` at no cost.
- Priority is the earliest `rotationSeq` needing that media, not FIFO.
- Acquisition is its own job. A process starts at `fetch`, which chains to `stems` through
  `followUps()`, so a separation is never dispatched before its input exists. A local media skips
  acquisition: its bytes are already on the volume.
- A completed `stems` job enqueues `align` through `followUps()` — it needs the vocals stem, so
  starting it before separation would race and contend.
- Core flips media refs/status only after the worker completes and artifacts exist.

### The attempt ledger — history, as opposed to state

The `jobs` row above is the **dispatch slot**: exactly one live row per `(mediaId, jobType)`, mutated
in place. That shape is what makes dedup correct, and it is also why it can hold no history — a retry
reuses the row, so there is nowhere to put a second attempt. It carries `createdAt` and `updatedAt`
and nothing else, and `updatedAt` is overwritten by every progress frame.

`job_attempts` is the other half. One row per attempt, opened when the job enters the queue and
sealed at its outcome; once sealed it is never written again, and a retry opens a new row. It carries
**four clocks** — `enqueuedAt`, `assignedAt`, `startedAt`, `finishedAt` — because one cannot separate
time spent waiting from time spent working, and each is null until that moment actually happens (a job
nothing picked up has no start, and 0 there would invent work). It also carries the **resolved**
engine/model/backend/device and asrModel/syncMode, which cannot be re-derived later: they resolve from
operator-editable global settings at dispatch, and a worker may resolve something different again.

`processingId` groups the steps of one run. `mediaId` cannot: a song may be processed more than once (a failure
frees the dedup slot; `stems-upgrade` re-separates a finished song), so grouping by media blends
distinct runs and makes an end-to-end duration meaningless. `stems-upgrade` deliberately starts a NEW
process — it is background work on an already-finished song, and folding a 43-minute upgrade into a process
that delivered a singable song in 90 seconds would make every end-to-end average a fiction.

The ledger is **observability and never a failure mode**: it is optional on the repository, and a
lifecycle event with no open attempt is a no-op rather than a throw, so deploying it with jobs in
flight does not fail on the first completion. The worker measures per-stage wall clock from the
progress stream it already emits (so no processor contains timing code) and reports it, plus what it
actually ran, on `job:complete` — all additive optional fields, so an older worker still completes.

`plays` is the same idea for performances: `media.play_count` remains the lifetime total, but a
counter has no time axis, and `queue_entries` is wiped on every flush and on
boot. One row per play, deduped on `entryId` by a unique index so a restart cannot double-count the
song that was on screen.

A worker accepts a job when it advertises a capability that serves the job's **action**, matched on the
action prefix rather than as a literal string. Both axes namespace their capabilities — `stems:roformer`
for an engine, `fetch:ytdlp` for a downloader — so a literal comparison rejected work the worker could
genuinely run. That bug made every acquisition bounce with "unsupported job type: fetch" while the core
kept the job `assigned` and the song sat at 0%, which reads like a hung download rather than a refused
assignment.

The worker's stems path is orchestration, not numeric computation: it builds argv, spawns tools, and
parses progress. This is why separator engines can change behind the `Separator` protocol (`worker/encore_worker/adapters/ports.py`).

### Where audio comes from: the fetcher axis

A job **declares** how to obtain its source audio; nothing infers it. `JobParams.fetcher` is `ytdlp`
(download it) or `local` (it is already a path under the media volume), and the worker parses that at
its boundary, so an unknown fetcher raises before a byte moves.

This replaced shape inference. The core used to emit either a watch URL or a bare file key, and the
worker recovered the intent by testing for an `http(s)` prefix — in three places. A ref matching neither
assumption, such as `spotify:track:…`, was silently classified as a local file and died stages later
inside ffmpeg with "No such file", naming the symptom and hiding the cause. `local` is therefore a
first-class fetcher rather than an absence: "already here" is exactly the case the old test got wrong.

`fetch` routes on `fetch:<fetcher>` rather than on `stems`, so a box that can pull audio and a box that
can separate it need not be the same machine. That is what makes a credentialed fetcher droppable later
without touching dispatch; `local` carries no capability because there is nothing to route.

The registry in `core/src/lib/contract/process/fetchers.ts` whitelists what is possible so a stored setting can be
validated and a picker rendered from one source; the _choice_ is a setting, not a per-request argument.

A `fetch` finishes by **identifying** what it downloaded (see §6 Metadata provenance). Annotation is a
step rather than its own job because it needs exactly what a download produces and nothing a separate
job would add: the real title and the exact duration. It is best-effort by construction — a declined
match, an unreachable service, or `ENCORE_ANNOTATE=0` all leave the normalizer's values in place and
never fail the process. A karaoke night must not stop because a metadata service is down.

MusicBrainz calls pass through one **process-global, serialised** gate. The documented limit is one
request per second per source IP, and the penalty is total rather than partial: exceeding it declines
_every_ request with 503 until the rate drops. A per-client interval check is therefore not enough —
two clients in one process, or two concurrent fetch jobs racing an unlocked timestamp check, produce
exactly the burst that gets an IP refused. The gate serialises, retries a 503 with bounded exponential
backoff, and runs off the event loop so a paced wait cannot stall another job's progress reporting and
expire its lease.

### Separator engines, models, and backends

Separation is selected along three independent axes:

| Axis        | Chosen by                       | Meaning                                                                          |
| ----------- | ------------------------------- | -------------------------------------------------------------------------------- |
| **engine**  | the model profile (admin, D-31) | which algorithm family — `demucs`, `roformer`, `melband`, `audiosep`, `ensemble` |
| **model**   | the model profile (admin, D-31) | which checkpoint within that engine, from a fixed whitelist                      |
| **backend** | the worker                      | how that engine executes on this box — `torch`, `mlx`                            |

Engine and model are audible choices and live in the one-row model profile (`ModelProfile.stems`, `model_profile`),
which the admin edits through `GET`/`PUT /api/admin/profile` (D-15, D-31). Backend is
a property of the hardware a worker happens to run on and is never user-visible: the same `demucs`
engine runs through PyTorch on a Linux box and through MLX on Apple Silicon, producing the same stems.

A worker advertises a **capability token** per engine it can run, and dispatch routes a job by that
token, so a heterogeneous fleet works without the core knowing anything about hardware. A
demucs/torch worker advertises exactly `stems`, which keeps single-capability workers unchanged;
other combinations extend the token per **engine** (`stems:roformer`). The backend the engine
runs through is deliberately absent from the token — it is a property of the box, not a routing
choice, per the rule above — so an MLX worker running demucs still advertises `stems`, not `stems:mlx`.

Backend selection lives in `worker/encore_worker/host/hardware.py` (`resolve_backend`). Unset, it picks
`mlx` on Apple Silicon when `demucs_mlx` is importable AND the `demucs-mlx` CLI is on PATH, and `torch` otherwise
(with the module but no CLI it says so and picks `torch`). `ENCORE_SEPARATOR_BACKEND`
always wins when set, and a value outside `torch`/`mlx` raises at startup (`host/config.py`).

The device is a separate choice from the backend: `ENCORE_DEVICE` wins when set, otherwise the probed
accelerator (`cuda`, then `xpu`, then `mps`) or `cpu`, resolved once at boot by `device_for` in
`worker/encore_worker/host/hardware.py` so separation, alignment and diarization share it. `xpu` is an Intel GPU,
found only by an xpu build of torch (the `xpu` extra); `docker/compose.intel.yaml` builds it, and is parked,
never run on real hardware.

### What the worker measures, and what it is told

The boundary is deliberate and runs one way: **the core decides what a process produces, the worker decides
how its own box executes it.**

Core-side, because these are persisted onto `Media.separator` and feed the never-regress upgrade ladder
(`isQualityUpgrade`): separator engine, model, ASR model, sync mode, fetcher, lookup keys. If workers
chose their own, two boxes would publish inconsistent instrumentals and quality ranking would mean
nothing.

Worker-side, because they change throughput and not output, and only the worker can see them: device and
backend (see above). The accelerator is **probed, not assumed** (`hardware.probe()`): `cuda`, `xpu` or `mps`
only when torch is importable and reports it available. The transcriber's device goes through
`transcriber_device` in `worker/encore_worker/adapters/ml.py` because CTranslate2 accepts only `cpu` and
`cuda`, so an Apple box separates on its accelerator and still transcribes on the CPU.

**Capabilities are proven too** (`hardware.capabilities()`). Each token is backed by a probe — `yt-dlp` on
PATH → `fetch:ytdlp`, `whisperx` importable → `align`, `pyannote.audio` → `diarize`, and, only when ffmpeg is
on PATH, demucs (or the `demucs-mlx` CLI under the `mlx` backend) → `stems`, the `bs-roformer-infer` CLI →
`stems:roformer`, `mlx_audio` → `stems:melband-mlx` and `stems:melband`, `audio_separator` → `stems:audiosep`
and `stems:melband` (Kim on torch, #6015). The resolved set
is printed at startup. A box claiming work it cannot do is what leaves songs at 0% forever, which is
indistinguishable from a hung worker. The gates are tabulated in
[`arch/05-worker.md` §9.1](arch/05-worker.md#91-what-each-capability-gate-is-proving).

The worker also reports hardware **up**: `worker:hello` carries an optional diagnostic `host` (`WorkerHost`
in `core/src/lib/contract/core/events.ts`: platform, accelerator, device name, torch version, and more),
kept on the worker's registry entry (`core/src/lib/server/jobs/registry.ts`) and summarised in the hub's
join log line. The worker also sends `backend` and `device`: `workerProfile` shape-checks them, and core stamps them on every
non-fetch attempt (`job_attempts`; SERVER.md, "Jobs and the worker"). Every
`host` field is optional, so a probe failure omits it rather than failing the handshake.

Symmetrically, the core now says when it cannot place work: a queued job whose capability no connected
worker advertises is logged by name via `hasCapableWorker`, and flagged `unservable` on `media:status`
when the song is not already playable — a stalled `align` follow-up on a published song is left alone,
because missing lyrics is not missing audio. Before any job exists, `queue:sync` carries `canMake`, one boolean
(no worker ids, hosts or counts): whether connected workers offer `stems` at the room's quality and `align`.
It turns true the moment a capable worker joins and false only after the last one has been gone 10 s
(`MAKER_GRACE_MS`). Boot counts as a loss, so a core restart doesn't flash "can't make" while the worker redials,
and a box with no worker says it 10 s after boot. Beside it, `canFetch` (same grace, same boot rule, also a boolean
only) says whether a connected worker offers the room's fetcher, `requiredCapability('fetch')` as dispatch routes it.
A box with no yt-dlp is `canMake: true, canFetch: false`: it makes library uploads, which need no fetch, and nothing
from a search. Either flip re-sends the room a `queue:sync`.

### Settings scopes

Settings live in two layers, split by **who a setting belongs to**, beside the box's one-row model profile:

| Scope             | Belongs to                          | Examples                                                                                                                  |
| ----------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **global**        | the deployment                      | the join address, songs in flight per singer, the phone cap (`GlobalSettings`)                                            |
| **room**          | one party                           | TV progress + stage background, lyrics presentation                                                                       |
| **model profile** | the deployment and its worker fleet | separator engine + model, upgrade policy, the source **fetcher**, the process-quality ceiling (`ModelProfile`, D-15/D-31) |

Separator policy is box-wide (the model profile) rather than per-room because an engine is only usable if some connected
worker advertises its capability — a fact about the server's hardware, not about a party. Two rooms
on one core cannot meaningfully disagree about whether a RoFormer worker exists. The fetcher is box-wide
for the same reason plus one more: it depends on the box's binaries and credentials, so a room cannot
choose a downloader its workers cannot run. `local` is never a legal default — it describes one media's
bytes, so storing it would mean "never download anything" — and the normalizer degrades it on **read**
as well as write, which is also what a de-whitelisted value needs.

The room layer is keyed by room id, so multi-room is a row per room rather than a migration. The quality
ceiling (`maxQualityRank`) moved from the room to the model profile (D-31) and caps process quality only
**downward**: the profile's stems pick is already bounded by what the fleet can run, so raising it would
name an engine no worker advertises and the job would sit queued forever. `resolveProcessSeparator`
applies that rule.

Both layers are authoritative server state. A write to either broadcasts `settings:changed` carrying
the combined payload, and `queue:sync` includes both for mid-party joiners — a client never merges
two events to learn the effective state.

### The third lifetime: ephemeral per-song overrides

`global` and `room` are both _persistent_. Three fields on `PlaybackState` are a third lifetime that is
neither — they override the room's choice for the **current song only**, with `null` (or `0` for
`keyShift`) as the resting value meaning "defer to the room": `keyShift`, `background` and `guideLevel`.

- **`keyShift`** — ± semitone transpose for the current song, written by the `key` command handler in
  `realtime/player.ts`, gated on the song's stems being ready (there is nothing to re-pitch before
  separation) and clamped to ±`MAX_KEY_SHIFT`. Covered by `keyshift.test.ts`.
- **`background`** — the TV stage look for the current song, written by the `background` command handler
  (`realtime/player.ts`, `state.setPlayback({ background: cmd.style })`). The style is whitelisted
  (`isTvBackgroundStyle`), with `null` accepted explicitly as "hand the song back to the room default"
  and any other value ignored rather than rejected, because it is a cosmetic control and a malformed
  frame must not tear down the socket. The TV paints `room.tvBehind`; `playback.background` is stored and persisted, but nothing on the TV reads it yet.
  Covered by the dedicated `background.test.ts` suite.
- **`guideLevel`** — the per-song guiding-track (retained-vocals) level, written by the `guide` command
  handler, gated on `hasGuidingTrack` (a song with no vocals stem has nothing to turn up) and clamped,
  with `null` again meaning "defer to the room".

Each field rides `playback:state`, and each is cleared per song. **That clearing is the trap.**
`PlaybackState` is a long-lived singleton — nothing rebuilds it per song — so every ephemeral field is
cleared through `EPHEMERAL_RESET` in `realtime/player-stage.ts`, which every reset site spreads (a song start
through `songStart()`). A field left out of it silently leaks the previous singer's choice into the next
turn, and the type checker cannot catch it. The two nullable ones reset to `null` (INHERIT, the room default) rather than to a
concrete value, so a room that wants a permanent faint guide does not lose it at every song boundary.
Adding a new ephemeral field is one line in `EPHEMERAL_RESET`.

### Quality ladder and upgrades

Engine+model pairs carry a declared quality rank, mirrored in the shared contract and the worker. A
completed process can chain a `stems-upgrade` that re-separates from the **retained raw audio** — no
re-download — and the swap is refused unless the new artifact strictly outranks the published one.
`Media.separator` records what produced the current instrumental so that comparison is possible. An
unranked pair scores zero and can never win, so an unknown or de-whitelisted model cannot displace a
known-good artifact.

### 7.1 What each action actually runs

`stems` / `stems-upgrade` and `align` are DBOS workflows (`worker/encore_worker/workflows/durable.py`) whose
steps are checkpoints, so a retry resumes at its step: a stems retry after separation goes straight to publish.
`fetch` runs directly, one download whose
retry is cheaper than its bookkeeping. The worker's layers, steps and invariants are
documented in [`arch/05-worker.md`](arch/05-worker.md).

## 8. Lyrics

Lyrics separate **text acquisition** from **timing**:

- Text sources split by ROLE, not by quality. A **candidate** is authored text claiming to be the song's
  words — trustworthy about words, untrustworthy about _which recording_, because a lyrics database holds
  one record per release and they all match the same artist+track. A **baseline** is evidence of what is
  actually audible in this audio: never authoritative, but about the right recording by construction,
  which is the one property every authored source lacks.
  - Candidates: LRCLIB records, uploader-authored captions, reserved manual tier.
  - Baselines: local transcription of the vocals stem, local transcription of the raw mix, YouTube's
    automatic captions.
- **The mean of the baselines picks the winner.** Every candidate — and every alternate version of it — is
  scored against every baseline that can speak, and the composite is the unweighted mean. One baseline is
  a single opinion with its own blind spots; three with independent failure modes make a steadier ruler.
  Weighting is deliberately absent: nobody has measured a per-baseline coefficient.
- **Abstention, not zero, is what makes a weak baseline safe.** Agreement is `null` below
  `MIN_TOKENS_TO_COMPARE`, so a baseline that transcribed to almost nothing simply does not vote. That
  covers the two measured failures: a silent vocals stem (2 of 9 on this library shipped as `ready`), and
  YouTube's automatic captions collapsing a song into `[Music]` markers (absent or useless on 3 of 5
  uploads probed).
- **Two local transcriptions, not one.** The stem gives better words when separation worked; the mix is
  the only baseline that still speaks when it did not. Their errors are largely independent, which is what
  makes averaging them worth the second pass.
- **Machine-translated caption tracks are refused outright.** A Spanish song's captions can be offered
  translated into English: as a baseline that text is fluent, long enough to clear the compare floor, and
  about the right song in the wrong language — so it would not abstain, it would vote confidently against
  every correct candidate. Ranking it last is not enough when it is the only track present.
- **Automatic captions are a baseline and never a candidate.** As a source of record they are dangerous —
  ASR wearing a caption's clothes, made from the mixed audio, worse than this worker's own transcription of
  an isolated stem, and rankable as authoritative. As a baseline the same text is just a third opinion. yt-dlp
  names the two kinds identically, so they are never told apart by filename. The fetch's one yt-dlp call
  (`fetch_argv`: `--write-subs`, `--write-auto-subs`, `--write-info-json`) writes both and sorts each by the info
  JSON's `subtitles` and `automatic_captions`, and a kept original's align reads them from the store. Only a song
  with no kept original makes one yt-dlp call per kind at align (`caption_argv`, `YtDlpCaptions`).
- **Selection is comparative; the threshold is absolute; both run.** Argmax needs no threshold, which is
  why it separates two versions that both score far above the wrong-song cutoff (measured: 0.548 for the
  wrong version against 0.938 for the right one, cutoff 0.25). The threshold then answers a different
  question — is even the winner about this song — and when it says no, the best baseline is published
  alongside so the room gets words that ARE about this audio rather than only a warning on words that are
  not.
- Timing source: one WhisperX force-alignment layer for any text source.
- ASR transcription yields segment/line bounds, **not word timings**; `align()` supplies words.
- Only what is PUBLISHED gets aligned. Grading five candidates against three baselines costs fifteen
  token-set intersections and no alignment; a trustworthy winner publishes alone, so the common run costs
  exactly one alignment.
- Candidates are retained with source, timing fidelity, confidence, language and creation time;
  `pickBestLyrics()` chooses without destroying upgrade paths. The artifact key carries a **tag** as well
  as source and timing, because a source is no longer one text — two baselines are both `asr` and two
  caption tiers are both `captions`, and without it the second write of a pair destroys the first.
- **A text identified as another song ranks below every honest guess** (`lyricsRank` tier 1). Demoting its
  confidence alone left it tied with the baseline that convicted it, and the tie-break then preferred it,
  because a suspect candidate carries a numeric agreement while a baseline carries none. Publishing the
  baseline is only worth something because the suspect now loses to it.
- Authoritative text + line timing still ranks above a baseline + word timing: correct words with coarse
  highlighting beat wrong words with polished animation.
- Provenance is visible: auto-transcribed lyrics must not masquerade as authoritative.

Live scoring was removed (see DECISIONS, "Deferred"): it compared mic pitch against a reference pitch curve, which
is not how any credible karaoke system scores, and a phone mic in a loud room cannot support the
claim. A redesign is scoped but unbuilt.

## 9. Performance model

The load-bearing choices are architectural:

1. **Optimistic UI:** every mutation renders locally this frame.
2. **In-memory authoritative room state:** broadcasts never wait on a DB read.
3. **One player, kept warm:** the TV's one `<audio>` element and its audio graph outlive every song, and the
   singer intro builds the graph before the lyric stage arrives (§5).

Supporting rules: diff broadcasts on the hot path; full sync only on connect/gap; search debounce +
cancel + cache; heartbeat/reconnect/resync; transform/opacity-only motion; skeletons only where data
must arrive first. A moving worker progress bar turns unavoidable processing into watching rather
than waiting.

Do not prematurely optimize multi-node scale, SQLite query plans on non-hot paths, or transcoding
ladders. One room and one core are the intended default.

## 10. Security boundaries

Keep these intact:

- `/media`: per-root path-containment checks through `safeMediaPath`.
- Session tokens: stored as SHA-256 under a unique index; singer identity comes from the cookie, not client
  claims.
- The host key: settings, the operator pages and song deletes need an `encore_admin` session, from the link
  core prints at boot or `ENCORE_ADMIN_TOKEN` (`docs/SERVER.md#the-host-key`, with the threat model).
- Kept people: "Welcome back" and every `/api/me/keep` and `/api/me/sessions/others` write read the person from this phone's device cookie,
  never a name, the URL or a body; device tokens are stored as SHA-256 and expire on the server after 180 days
  unused (`docs/SERVER.md#kept-people`).
- Requests from other sites: every unsafe-method request, on any path, and the `/ws` upgrade must come from
  our origin, and bodies must be JSON; no check reads the raw path (`docs/SERVER.md#requests-from-other-sites`).
- yt-dlp: query is one argv element, with a kill timer — never shell-concatenate user input.
- Containers: non-root, `no-new-privileges`, `cap_drop: [ALL]`, pinned base/dependencies.
- Workers dial home; core does not need inbound reachability to arbitrary worker hosts.

Known and accepted, not an oversight:

- **A singer is anyone on the LAN.** Any device obtains a session by POSTing `/api/join` with a name, so a
  "joined singer" check is a liveness check. That is why singers hold only the party's capabilities (skip,
  reorder, remove) and the machine's are the host's.
- **Among singers, ownership is the one narrowing.** A singer's own entry is theirs: On deck moves and prefs (the key
  and guide presets included) are refused from any other socket. On someone else's song the transport (play, pause,
  restart, seek) is the `playback` room control, a skip is the `skip` one (D-02), and the playing song's `key` and
  `guide` are the `sound` one (#5674, `realtime/player.ts`), each open to everyone unless the room's host locked it, and
  a refusal is `player:locked` to the sender alone; your own song is always yours, and a joined duet partner's live key
  and guide are theirs too (DL-BLD-188). When the
  room's `whoCanSkip` is `singer` (#1571), a skip is the singer's and the room host's (#4930); anyone else's is refused like a key change.
- **Plain HTTP.** Anyone sniffing an open Wi-Fi can copy any cookie, the host's included. The fix is an HTTPS
  reverse proxy, documented in the README rather than shipped.
- **A `role=worker` socket needs core's token**, which core makes on first boot when `ENCORE_WORKER_TOKEN` is
  unset ([SERVER.md](SERVER.md#the-worker-token)). It rides in the upgrade's `Authorization` header, cleartext on
  `ws://`, so it stops a device that reaches the port, not one that sniffs the Wi-Fi.
- **The `plays` table has no singer column**, so no per-singer figure can be served from it even by mistake.
- **Your night is the one per-singer history, and it lives apart.** `performances` (with `nights`) holds
  each turn's song, times, key and a cheer count in people, and nothing about the phone. Who cheered is kept only
  to count each person once (`performance_cheers`, read by nothing else; [SERVER.md](SERVER.md#your-night)). It is served
  only to the singer it is about, through `/api/me/nights`, which reads the singer from the cookie and the
  kept person from the device cookie, never an id from the URL; another singer's night is 404. No frame
  carries it to another phone or the TV, and `plays` does not read it. Recording is on by default
  for home parties; a singer can opt out or delete it all, a guest's rows go after 90 days, and Delete me
  takes a kept person's (`docs/SERVER.md#your-night`).
- **Personal data has one owner and one way out.** The only per-person data is a kept person's name, colour
  and phones, each singer's nights, and their playlists (`playlists` and `playlist_items`, each item a song's
  origin and a title snapshot; sung songs are read from `performances`, never copied). Every read and write of it goes through
  `/api/me/*`, which takes the owner from the cookies and never from the URL or body, so another owner's row is
  404 and no frame carries it to the room. Delete me removes all of it, a guest's goes after 90 days unused,
  and `/api/me/export` hands it back as one file with no token or hash (`docs/SERVER.md#playlists`).

## 11. Code shape: functional core, imperative shell

> **Status:** approved (#5417). Rows marked *target* are not true of all the code yet; see the last paragraph.

Rules are plain data and pure functions; the edges do the I/O and decide nothing. Core today, for example:
`server/rotation.ts`, `jobs/transitions.ts`, `tv/scene.ts`, `party/derive.ts`, `tv/notices/queue.ts`,
`contract/state.ts`, and the worker's `domain/` and `protocol/`.

| Layer | What we use | Paradigm | Banned |
| --- | --- | --- | --- |
| TypeScript | TS strict + `noUncheckedIndexedAccess` | Discriminated unions for states and messages, `readonly` data, parse `unknown` at the edge | `any`, `as` casts on frames, boolean flag params |
| Server routes | SvelteKit 2 under a custom `Bun.serve` (`server.ts`); API-first, no form actions | `load` reads; `+server.ts` JSON endpoints write; a handler parses, calls one service, answers. The caller comes from `withCaller` (`http/with-caller.ts`); *target*: resolved once in `hooks.server.ts` into `event.locals` | Rules in a handler, a new `cookies.get` session lookup, a new self-fetch of `/api` from `load` |
| Realtime | Bun's native WebSockets + `lib/contract` (`RoomOp`, `parseRoomOp`) | One typed contract; one tap = one op or one HTTP call = one atomic server change; the server is the truth | Several sends for one tap, polling for your own result |
| Data | Drizzle on `bun:sqlite`; `schema.ts` + `0000_baseline.sql`, applied by `db/migrate.ts`, no migrations | Schema first; repositories (`repository.ts`, `*-repository.ts`) are the only importers of `db/schema` and drizzle (`schema-reach.test.ts`, #5852); a transaction for every multi-row write | SQL or `app.db` in routes or domain code (`db-reach.test.ts` fails on it), per-row writes in a loop |
| Svelte | Svelte 5 runes | `$state` / `$derived`; derivations pure; `$effect` only for real side effects; props down, callbacks up (`bind:` for `open`/`ref` is fine) | An `$effect` that copies one state into another, `svelte/store` |
| Primitives | shadcn-svelte copied into `lib/components/ui`, over bits-ui | We own that copy; local changes go in its README. Screens use it through `ui/` and `enc/` wrappers; variants via `tailwind-variants` | New bits-ui imports in screens, hand-rolled dialogs, focus traps or Esc handling |
| Styling | Tailwind 4, `--enc-*` tokens from `design/tokens`, scoped `<style>` | Tokens only; an exception carries a one-line why | Raw colours, arbitrary sizes such as `leading-[1.2]` |
| Icons | `enc/icons` (DS-20 sprite); `ui/icons.ts`, `ui/tv-icons.ts` until their switch PRs; `@lucide/svelte/icons/<name>` | One component per icon ([FRONTEND](FRONTEND.md)) | Inline SVG in a screen, the `@lucide/svelte` barrel |
| Copy | `lib/copy` (`en.ts`, `en-tv`, `en-tv-screens`, `en-admin`, `en-error`) | Every visible string a key; short; one key per meaning | Literal strings in markup, one text under several keys |
| Worker | Python 3, mypy strict, `.pyi` stubs for demucs, DBOS | `domain/` pure (frozen dataclasses, numpy); `workflows/` deterministic, retries in their `dbos_*` wrappers; `steps/` the thin `@DBOS.step` shell (adapter → `domain` → JSON-safe record); `adapters/` do I/O; `host/` holds the frozen `Config` | Module state in `domain/`, a broad `except` that drops the reason |
| Tests | `bun test` (`tests/unit`), Playwright (`gate`, `flow`, `probe`, `parity`, …), pytest `-m "not ml"` | Core tested with plain data; Playwright for flows, parity and probes; a failing test first | A sleep where a wait on state works |

**Rules**

- **Core arguments are data plus `now: number`.** Never `app`, `db`, `deps`, `locals` or a callback that does
  I/O; a pure callback such as a comparator is fine. No module-level `let` memo. "Pure" in a comment is a claim
  this rule checks. The worker's `domain/` may import `host/` and `protocol/` only, with the backends
  `tests/test_layers.py` lists.
- **Shell** reads, calls the core, writes. A branch on product meaning (who may sing, what the TV shows, which
  stem to keep) moves to the core.
- **State** is one instance the app or page creates: a class or a factory, whichever reads better. Its body holds
  wiring, not rules. No inheritance except `Error` and platform bases.
- **Singletons.** Server process state hangs off the one `EncoreApp` (`getApp()`, on `globalThis` because
  `server.ts` and the SvelteKit bundle load separate copies); per-app state is a field on it, or a `perApp(key,
  init)` slot. No other server module-level mutable value: it is shared by every request. On the phone and TV a
  per-page store or client singleton is fine (`party`, `adminStore`, AR-09). The worker may keep a process-lifetime
  cache of loaded models or clients in `adapters/` or `host/`: one owner module, a typed key, one function clears
  it.
- **Components** render state and emit intents (`ops()?.run(...)`). A timer lives in an `$effect` that returns its
  cleanup and counts to a deadline from state; no product timing decided by a timer.

| Anti-pattern | Bad | Good |
| --- | --- | --- |
| A name that hides a side effect | a `…Fits` check that also ends the seat when it returns false | a plain check, or a name that says it ends (`keepSeatOrEnd`) |
| Several ops for one tap | Sing instead sends `line.swap`, then `line.remove` | one `line.swap` whose `dropTurnId` takes the later turn out in the same op |
| A replay changes state twice | an op with no `opId` dedupe, or its ledger row written after the change | op and ledger row in one transaction; a resend gets the stored ack |
| Optimistic UI that claims too much | a "Saved" toast or an Undo before the ack | claim on ack; an optimistic order rolls back to the next snapshot |
| Boolean mode flag | `refusalOf(code, true)` | `undoRefusalOf(code)`, or an enum |
| Rules in a handler or component | the "who counts tonight" filter in `ws/room.ts` | a pure function of presence and singers, called by the socket (`tonightOf`, `realtime/room-rules.ts`) |
| Server module state | a module-level `new WeakMap()` or `new Map()` of per-room or per-app state | a field on the app, or a `perApp(key, init)` slot (`server/per-app.ts`); `per-app.test.ts` fails on a new one |
| God module | `ws/room.ts` (1,041 lines); `_time_text_global` (~1,000 lines) | see the size rule below |
| Copy-paste | 22 hand-rolled per-app `WeakMap`s | one `perApp(key, init)` |
| "Pure" that isn't | `endedView(app)` reads `app.now()` and the DB | `endedView(now, pending, endedBy)` |
| Swallowed error | `except Exception: return None` in `align_steps.py` | catch the named error; keep the reason |

**Enforcement.** A new instance of a row above, in lines a PR adds, is a must-fix. A PR adding more than ~50 lines to
a file over ~600 lines puts the new logic in a new file. Existing violations are not grandfathered: they are tracked
debt under #5417, ranked by risk and reach, and fixed on purpose by re-architecture PRs, without waiting for a PR to
touch them.

### Layers: screens compose from shared parts

> **Status:** approved (#5852); the lint fails, except for the few files each layer still lists.

Imports point one way: **contract** (wire shapes and pure shared rules, such as `contract/controls.ts`) → **view**
(`$lib/party`) → **parts** (`lib/components`) → **screens** (`lib/client`, `lib/tv`, the `(client)`, `(moment)` and
`tv` routes).

- A part takes its words and data as props: it imports neither `$lib/copy` nor `$lib/party` (view types are fine).
  A part that needs the room's connection, the turn on stage, or whether the phone hosts or has joined reads `roomStatus()` from
  `components/enc/room-status.ts`, a context the phone's `EncShell` sets (admin and galleries see the no-room default).
  Its `nameOf` gives a person's first name for an error that names someone (SettingsRow's locked toast).
  Nor does a part import `$lib/client`, types included: the size class is the kit's `viewport.svelte.ts` (the
  screens' `layout` reads it), and the page heading that takes focus is its `page-heading.ts`.
- A screen component reads the room through `$lib/party`, not `$lib/contract`. Its `.ts` helpers may call contract
  rules. `/tv` screens take the TV's view types (`TvSnapshot`, `Phase`, `Slot`, …) from `party/tv-view.ts`, and
  phone screens theirs (and the wire limits such as `NAME_MAX`) from `party/phone-view.ts`.
- The view takes its words from the screen: `$lib/party` imports no `$lib/copy` (the ops queue's come in as
  `OpWords`), except the song tags' own `en-song-tags`, which the TV shares.
- The contract imports nothing above it.
- On the server, code outside `realtime/` (`ws/`, the domains that act on a room, the routes) reads the room through
  its one facade, `realtime/index.ts`, types included. What a song looks like on the wire (`songOf`) is
  `songs/song-of.ts`, so song and library code need no room code for it.

`config/eslint-surfaces.mjs` holds these as `encore-layers/imports` errors in `bun run lint`, except the files a
layer's `still` list names (galleries are fixtures and exempt). `bun run structure:count`, printed in CI's core-lint,
lints with the warn-mode blocks (`layerRules`) and counts the files and imports still flagged, plus the copies of
patterns that become one part (rows, chips, song cards, hand-written sheet footers). A file leaves `still` when it
stops reaching across; none joins it.
