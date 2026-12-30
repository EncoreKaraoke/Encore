# 🎤 Encore

Self-hosted karaoke for a room full of phones. Scan a QR, queue anything from YouTube or your own
library, and sing — Encore strips the vocals itself, times the words to the music, and keeps the
rotation fair. One container to run it; a second if you want it making karaoke tracks for you.

| The TV, waiting for a pick                                                                                  | The TV, mid-song                                                                                              |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| ![The TV lobby: a join QR, the room code, and the three singers in the room](docs/screenshots/tv-lobby.png) | ![The TV during Maya's song: her lyrics, her name and song, and Ana up next](docs/screenshots/tv-up-next.png) |

| Joining from a phone                                                                                              | The queue, with you on deck                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/phone-join-390.png" width="300" alt="The phone join screen: a name and a colour ring"> | <img src="docs/screenshots/phone-queue-390.png" width="300" alt="The phone Queue tab: Theo singing, and Maya's You're next card"> |

These frames come from [`core/tests/playwright/specs/shot/readme.spec.ts`](core/tests/playwright/specs/shot/readme.spec.ts), with 320 px
phone variants beside them in [`docs/screenshots/`](docs/screenshots/). Every other surface has a capture recipe in
[`core/tests/playwright/specs/shot/frames.spec.ts`](core/tests/playwright/specs/shot/frames.spec.ts), which drives the
real app into each state and writes the frame set under `core/tests/playwright/.artifacts/` (`bun run pw:shot`). Those
frames are generated rather than committed, so regenerate them locally when you want to look. Design and rationale live in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Quickstart

**Docker** (with the Compose v2 plugin: `docker compose version` must answer):

```bash
cp docker/.env.example docker/.env     # optional: every setting in it has a working default
./dev.sh compose up                    # core only, on http://localhost:3000
./dev.sh compose --stems up            # core + the worker that makes karaoke tracks
./dev.sh compose --stems up --build    # after a git pull: rebuild both images, or the old ones keep running
```

On an NVIDIA box the same command adds the GPU override by itself when Docker has the `nvidia` runtime
and `nvidia-smi -L` sees a GPU (`--cuda` or `ENCORE_TORCH_EXTRA=cu128` forces it; `ENCORE_TORCH_EXTRA=cpu`
opts out), and says which worker image it picked and why.

Inside a container the box can't see its own Wi-Fi address. Open Admin from your phone at the machine's address
(e.g. `http://192.168.1.20:3000/admin`), and Network and joining offers **Use** that address, with no `.env` edit
or restart.

**Docker on a Mac is CPU-only**: Metal cannot be passed into a Linux container. For Metal separation, run
the worker natively with `bash dev.sh` (see [The process worker](#the-process-worker)).

`docker/.env` is optional (every value in it has a default), and the worker token belongs there. Both run
modes read it: a native `bash dev.sh` run loads all of it, and under Docker `docker/compose.yaml` passes
each service the settings from it that the service uses. In-container paths (data, media, binaries),
`PORT` and `HOST` are fixed by the image and compose, so under Docker you move the data with
`ENCORE_DATA_VOLUME` and `ENCORE_MEDIA_VOLUME` (the host directories mounted there) rather than
`DATA_DIR` and `MEDIA_DIR`, and change where core listens with `ENCORE_BIND` (see Security). `--stems` and `--cuda` are
`dev.sh` shorthand for `--profile stems` and the `docker/compose.cuda.yaml` override; everything else after
`compose` is handed to `docker compose` verbatim. The wrapper exists because the compose file lives in
[`docker/`](docker/) alongside both Dockerfiles and `.env`, so the equivalent by hand is
`docker compose -f docker/compose.yaml …` — and a forgotten `-f` acts on nothing rather than failing.

**All of Encore's state lives in one folder, `.encore/` in the repo**: `data/` (the database), `media/`
(the library) and, natively, `auth/` (the worker token). It is not a cache, so back it up. Move it with
`ENCORE_HOME` (in the environment or `docker/.env`) or `./dev.sh --home <path>`; both run modes follow it,
and `dev.sh` prints the folder it uses. Use an absolute or `~` path: `dev.sh` resolves a relative one against
the repo root, but a bare `docker compose` takes one only as `./…`, against `docker/`, and refuses `foo/…`. `ENCORE_DATA_VOLUME` and
`ENCORE_MEDIA_VOLUME` still move `data/` or `media/` on its own, for split disks.

State now lives in `.encore/`; move an old `data/` and `media/` there by hand if you have one.

**Core runs as uid 1000 and must be able to write `.encore/data` and `.encore/media`** (or the
`ENCORE_DATA_VOLUME` and `ENCORE_MEDIA_VOLUME` folders). On Linux, `./dev.sh compose up` makes both before
anything starts, and fixes their ownership itself when you are root, uid 1000 or in group 1000. Otherwise it
stops and prints the one line to run, once:

```bash
sudo mkdir -p .encore/data .encore/media && sudo chown -R 1000:1000 .encore/data .encore/media
```

Without that, Docker would create a missing folder as root, and a clone made by another uid gives the
folders that uid. If core still cannot write a folder, it stops at boot and names the folder, its uid and
the same fix. Docker Desktop on a Mac needs none of this.

The worker image runs as uid 10001 and writes the media folder through core's group 1000. It also boots
under any other uid (`docker run --user`, compose's `user:`, rootless Podman): its home, cache and state
folders are open to every uid, like `/tmp`, and hold no secret.

The worker image builds for linux/amd64 and linux/arm64 (Apple Silicon, ARM Linux); CI builds both on every
PR that touches it. On arm64 it leaves out torchcodec, which has no aarch64 wheel and which nothing in the
worker decodes through.

> **Run with `--stems` if you want songs made into karaoke.** Core accepts the request
> happily and then leaves it at `queued` **forever**, because stem separation happens in the worker —
> a separate process. There is no error on screen; the song just never processes. This is the single most
> common first-run surprise.

**Your own songs** go in `library/` inside the media folder: `.encore/media/library/` under `dev.sh` and
compose, `core/media/library/` for a bare `bun run start`. Core takes `mp3`, `m4a`, `flac`, `wav`, `opus`,
`webm` and `mp4` files placed directly in it (subfolders are not scanned), and watches the folder, so a new
file shows up in search with no restart. A song there is picked and made into karaoke like a YouTube one,
with no download, which makes it the way to a first song on a box where YouTube refuses.

**Local dev (Bun ≥ 1.4.3).** The TypeScript project lives in `core/`, with its own `package.json`:

```bash
cd core
bun install                        # uses public npm via core/.npmrc
bun run build && bun run start     # prod build, served on :3000
# or: bun run dev                  # vite dev server — UI HMR only, no realtime (see below)
```

Run this way, without `dev.sh`, core uses `core/data/` and `core/media/` (or `DATA_DIR` and `MEDIA_DIR`),
created on first boot with the schema, so there is no separate migrate step. The schema is one baseline,
remade when it changes: a database made from an older one is refused at boot, untouched, with a message to
delete the data folder (from a dev checkout, `bun run db:reset` in `core/`). `ENCORE_EPHEMERAL=1` gives an
in-memory DB that leaves nothing behind.

Then open **`/tv`** on the television, and **scan the QR** with phones.

> **Phones need the host's LAN IP, not `localhost`** — e.g. `http://192.168.1.20:3000/tv`. The QR
> encodes the right address automatically, and if it can't, the TV says so on screen instead of
> showing a QR that goes nowhere. Deploying on Windows with an NVIDIA GPU? Read
> [`docs/deploy/WSL2.md`](docs/deploy/WSL2.md) first — WSL2's NAT is exactly the case that breaks this.

> **The TV changes key live only in a secure context.** The live ±key shift runs through an `AudioWorklet`,
> which browsers only expose on `https://` or the `localhost` family. On a plain `http://<LAN-IP>` TV, a
> worker makes each key ahead instead (`shift` jobs, rubberband through ffmpeg): a key set on On deck is heard
> from the song's start, and one set mid-song once it is made. With no worker that can, the phones' Key
> control says "Key change is off on this TV." The guiding track and the phones are unaffected. If the
> display is driven by the Encore host, open `http://localhost:3000/tv` on it for live keys; the QR shows its
> home-network address. Otherwise see **[`docs/deploy/README.md`](docs/deploy/README.md)** for the ways to get
> a secure context, cheapest first.

> Prefer `bun run start` (→ `server.ts`) over the adapter's `build/index.js`. `server.ts` owns **both**
> the SvelteKit handler and the WebSocket hub in one process; serving `build/index.js` directly gives
> you a UI with no realtime at all. `vite preview` has the same defect — it answers 200 on `/` and 404s
> `/health`, so the screen looks right while the queue never moves — which is why there is no
> `preview` script.

### The process worker

You can also run the worker natively instead of in Docker. It is a [uv](https://docs.astral.sh/uv/)
project, so install uv first (`brew install uv`, `pipx install uv`, or the installer on that page).
On a Mac, install the Xcode Command Line Tools too (`xcode-select --install`): without them `git`, `cc`
and `/usr/bin/python3` are stubs that only offer to install them.
`bash dev.sh` installs the worker's dependencies and runs it beside core, picking the torch wheels for this
box and saying why. To do it by hand, pick them the same way:

```bash
cd worker
# The torch wheels, as dev.sh picks them: `cu128` on Linux x86_64 when `nvidia-smi -L` sees a GPU, else `cpu`
# (Apple Silicon gets Metal from the `mlx` extra, which installs nothing elsewhere). Set ENCORE_TORCH_EXTRA to
# override either way.
TORCH="${ENCORE_TORCH_EXTRA:-$( [ "$(uname -s)/$(uname -m)" = Linux/x86_64 ] && nvidia-smi -L >/dev/null 2>&1 && echo cu128 || echo cpu )}"
# torch + demucs + whisperx and the separator zoo (multi-GB).
uv sync --frozen --extra "$TORCH" --extra ml --extra text --extra ffmpeg --extra audiosep --extra mlx --extra romanize --extra nonlatin --extra translate

# The token file is the one core made on first boot (it logs the path); ENCORE_WORKER_TOKEN, if core has one, wins.
ENCORE_CORE_URL='ws://localhost:3000/ws?role=worker' \
  ENCORE_MEDIA_DIR="$PWD/../core/media" \
  ENCORE_WORKER_TOKEN_FILE="$PWD/../core/auth/worker-token" \
uv run python -m encore_worker                         # uv run puts .venv/bin on PATH for python/yt-dlp
```

Those three variables are the whole configuration. The worker measures the rest and prints what it found at startup:
the accelerator, the device, the separator backend and the **capabilities** it can prove (`fetch:ytdlp`,
`stems`, `stems:roformer`, `stems:audiosep`, `align`, …), each gated on the tool actually being
installed. A box that proves none says so in a warning, because that line is what explains a song stuck at
0%. What each capability gate checks is in [`docs/arch/05-worker.md`](docs/arch/05-worker.md) §9.

The worker **dials home** to core, never the reverse. It runs `yt-dlp` and the separator CLIs **by name
via PATH** (torch demucs as `python -m demucs.separate`), hence `uv run` above, and capabilities are probed
against PATH too. ffmpeg prefers the static build the `ffmpeg` extra bundles. `ENCORE_MEDIA_DIR` must point
at the _same_ directory core is using, or core will mark a job complete for a file it cannot serve. The
exception is a core that keeps media in a bucket (`MEDIA_STORE=object`): the worker publishes into that
bucket too, so it needs `--extra object` on the `uv sync` line above and core's `S3_*` keys (or boto3's own credential chain), and
`ENCORE_MEDIA_DIR` can be its own directory.
The worker picks its threads and its other performance settings at boot and prints why; each has an
override (`worker/README.md`, Configuration). `ENCORE_WORKER_CONCURRENCY` sets how many jobs run at once
(auto: 2 on a CPU box with 8 physical cores and 16 GB of RAM, so one song separates while another aligns; else 1).

A native worker also needs a **JavaScript runtime on PATH — install `deno`.** YouTube's player
challenge (the signature and `n` parameters) cannot be solved without one, and yt-dlp needs its solver
enabled via `--remote-components ejs:github`. Miss either and extraction degrades silently until no
audio-only format resolves at all, so every process fails at download with `Requested format is not
available` — which reads as a broken worker rather than a missing dependency. The worker image ships
`deno` plus `/etc/yt-dlp.conf`; a hand-rolled native run has neither, so install `deno` and either copy
`docker/yt-dlp.conf` to `/etc/yt-dlp.conf` or point yt-dlp at it with `--config-location`.

**`dev.sh` handles both halves for you.** It writes `docker/yt-dlp.conf` into a scratch
`XDG_CONFIG_HOME` the worker alone sees — so the solver is enabled without touching `/etc` or your own
`~/.config` — and if `deno` is not already on PATH it fetches the same pinned release
`docker/worker.Dockerfile` installs, into `worker/.dev-tools/bin`. The download is **sha256-verified against
the checksum the release publishes** before it is made executable, nothing is installed system-wide, a
system `deno` always wins, and `ENCORE_SKIP_DENO=1` opts out. Note that **node, bun and quickjs do not
substitute**: yt-dlp supports them but enables only `deno` by default, so a box with node and no deno
fails every download.

Separately: **not every YouTube video will download.** Upstream bot-checking rejects some, so a handful
of failed processes on specific videos is not a broken install.

## What it does

- **Phone remote** — scan to join (a name and a colour off a colour ring, no signup), then three tabs:
  **Discover** (`/`: one search box over YouTube and your library, ordered by whether you can sing it
  _now_, with one-tap add), **Playlists** (`/playlists`) and **You** (`/you`). The line (`/line`, or the
  drawer the Now bar opens) is the rotation and the now-playing transport.
- **Keep me** — after your first song, one tap on the You tab keeps you on that phone. Next time the QR
  opens on "Welcome back" and one tap puts you in. No email, no password; **Forget me** removes you.
- **Your turn** — while the song before yours plays, an **On deck** card (`/turn`) sets the key
  and guide your song will start in, and offers **Not yet** once to let the next singer go first. When
  the TV shows the "Now singing" card for you, your phone says **You're up**, on any tab.
- **Reactions** — phones send cheers from the now-playing strip, and the TV floats them up the side of
  the stage.
- **TV stage** — four room states (attract → lobby → waiting → playing), gapless two-player video, a
  "Now singing" card, and a song-intro card between turns. One TV per room: a second screen that opens
  `/tv` is a quiet room screen on the TV's clock, with its own join QR, and offers **Make this the TV** for a
  while after it opens or is tapped.
- **Making karaoke** — one tap on any YouTube result takes a turn and starts the worker stripping the
  vocals. The singer keeps their place in line while it works, and the card shows real progress and the
  time left, estimated from past jobs. The separator is a setting: Demucs, BS-RoFormer or the
  `audio-separator` model zoo. On Apple Silicon, with `demucs-mlx` installed, the worker runs
  Demucs through it (the `mlx` backend).
- **Word-timed lyrics** — the worker gathers every candidate sheet (LRCLIB, LRCmux, the video's own
  captions, and a Whisper transcript of the vocals stem), force-aligns each one against the vocals
  stem, and keeps the words that are actually sung, so "Telephone (feat. Beyoncé)" stops singing the
  lyrics of "Telephone". Words it had to transcribe itself are labelled as such on screen. Marker,
  highlight, size, font, case and row counts are all room settings. How the grading works:
  [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) §8 and [`docs/arch/04-alignment.md`](docs/arch/04-alignment.md).
- **Guiding track** — fade the original singer back in, quietly, for a song you don't quite know.
  Per song, with a room default.
- **Key shift** — ± semitone, shifted live on the TV, or made ahead on a worker when the TV can't shift,
  with the sounding key and the range the song demands updating as you move it.
- **Karaoke library** — processed songs persist in a self-describing media volume, browsable by artist
  and tag.
- **House rules** — fair rotation (the default: everyone's 1st pick before anyone's 2nd), first come
  first served, shuffle, whoever sang longest ago, or a manual order you drag. A room setting, so
  changing it re-orders what's waiting instantly and never interrupts what's playing.
- **Settings in three places** — `/room` is this room's (turns, the TV, lyrics on the TV, sound), `/admin` is
  the box's (the model profile, joining, song-making rules, the library), and `/you` is your name and colour.
- **Stage look** — black (the default), room glow, the singer's colour, a fixed colour, or an audio
  visualizer (plasma, starfield, ripples, phase curves). Every option is pinned dark so the lyrics
  stay readable. There are deliberately no spectrum bars: the TV does not listen to the audio, so they
  would only be pretending. Why: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) §4.
- **Metrics and audit** — `/admin/metrics` is the admin's: time per pipeline step with queue wait separated out,
  end-to-end per process, and cost per model measured against the model's own declared `rtFactor`. Any
  song links to `/admin/metrics/<mediaId>` — every run, every retry, which model ran it, and why it failed.
- **Real-time and optimistic** — every tap renders instantly, twenty phones stay in sync over flaky
  wifi, and reconnects self-heal.

## Security

> ⚠️ **Treat Encore as trusted-LAN-only software.**
>
> - Any device that can reach the port can join as a singer. **Settings, `/admin` (metrics included), song
>   deletes and a song's lyrics re-pick are the host's**: open the `Admin link:` core prints at startup (`docker compose logs core`) on
>   this machine, or on your phone with `localhost` swapped for the box's address, or set `ENCORE_ADMIN_TOKEN` and open `http://<this machine>:3000/admin#k=<that value>`. A new
>   link is made at every start, so a lost one is a restart away.
> - It is plain HTTP: anyone watching an open Wi-Fi can copy a cookie, the host's included. Put it behind an
>   HTTPS reverse proxy when guests aren't trusted.
> - **A saved account's password crosses the Wi-Fi in clear** on plain HTTP each time it logs in, and so does a
>   host's reset code when it is used. Use a password you use nowhere else, never port-forward Encore to the
>   internet, or put it behind HTTPS.
> - **A worker needs core's token.** Without one, anything that can reach the port could register as a
>   worker and receive job assignments. With `ENCORE_WORKER_TOKEN` unset, core makes a random token on
>   first boot and keeps it in a file only core and the worker can read: the `worker-auth` volume under
>   Docker, `auth/worker-token` beside `data/` (in `.encore/`) under `dev.sh`. The worker beside it reads the same file, so
>   there is nothing to set. Core logs the file's path at startup, never the token. A **worker on another
>   machine** needs that value: copy it (`docker compose exec core cat /app/auth/worker-token`, or
>   `cat .encore/auth/worker-token` natively) into the worker's `ENCORE_WORKER_TOKEN`. Or set your own
>   `ENCORE_WORKER_TOKEN` on both sides, at least 24 random characters (`openssl rand -base64 24`), which
>   wins over the file. The token travels in **cleartext**, in a header on a plain `ws://` connection: it
>   keeps devices that merely reach the port out, not anyone who can watch the LAN's traffic.
> - Core answers only to an IP address, `localhost`, the join address and the names in
>   `ENCORE_ALLOWED_HOSTS` (anything else gets `421`), so a web page cannot reach it by DNS rebinding.
>   Run natively, it also answers to the machine's own hostname and `<hostname>.local`. Under Docker,
>   opening it as `http://mybox.local:3000` needs that name in `ENCORE_ALLOWED_HOSTS` in `docker/.env`.
>
> Bind to a trusted interface or put it behind a gateway. Run natively, `HOST=127.0.0.1` keeps it off the
> network entirely. **Under Docker, `HOST` and `PORT` do nothing**: compose sets `PORT=3000`, passes no
> `HOST`, and publishes port 3000 on the address `ENCORE_BIND` names, every host interface by default so
> phones on the Wi-Fi can join. To keep a Docker install off the network, set `ENCORE_BIND=127.0.0.1` in
> `docker/.env`. Do not expose the port to a network you don't trust. The boundaries are written down in
> [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) §10.
>
> **LAN discovery** answers TV clients' UDP probes on port 7368, on the same address as HTTP (`HOST`, or
> `ENCORE_BIND` under Docker). It answers private and link-local addresses only, never with more bytes than
> the probe, at most 5 times per address per 10 s, and says only where the HTTP listener is.
> `ENCORE_DISCOVERY=0` turns it off. See [`docs/SERVER.md`](docs/SERVER.md#lan-discovery).
>
> **mDNS** makes Encore reachable as `encore.local` (UDP 5353, beside Avahi or Bonjour). It answers private
> addresses on the LAN subnet only, at most 5 times per address per 10 s, and gives only the name,
> address, port and service type. `ENCORE_MDNS=0` turns it off. See [`docs/SERVER.md`](docs/SERVER.md#mdns).

## Stack

**Bun** runtime · **SvelteKit + Svelte 5 (PWA)** · **`Bun.serve` native WebSocket pub/sub** ·
**`bun:sqlite` (WAL) + Drizzle** · in-memory authoritative state · bundled **yt-dlp + ffmpeg**. One
container for core; a Python worker (separators, forced alignment, Whisper, durable jobs on **DBOS**)
joins as container 2 for stems.

> **YouTube search** uses keyless `yt-dlp`, bundled in the Docker image. Core invokes it **by name via
> PATH**, so in bare local dev without `yt-dlp` installed YouTube search silently returns empty — no
> error, just no results — while the library keeps working. `brew install yt-dlp`, or launch core with
> the worker venv's `bin` on PATH.

## Layout

```
core/                 ← Container 1: the TypeScript project (own package.json, bun.lock, node_modules)
  server.ts           Container 1's entry: Bun.serve, HTTP + native WS pub/sub hub, ONE process
  src/lib/contract/   the realtime contract, made physical — imported by client, server AND worker
  src/lib/server/     authoritative backend (state, rotation, playback, jobs, media, db)
  src/lib/            client: optimistic store, ws client, components, TV gapless controller
  src/routes/         (client)/ phone (+page = Discover, /playlists, /you, /room, /song), (moment)/,
                      /tv, /admin (metrics included), /media, /api
  tests/              unit/ (bun) + playwright/ (Chromium; projects in playwright.config.ts)
  config/ drizzle/    drizzle + knip configs; migrations
worker/               ← Container 2: Python stems/align (dials home; `--profile stems`)
lists/                ← the lists service: outside lists' adapters behind a private API core calls (#6104)
docker/               ← both Dockerfiles, compose files and .env.example
docs/                 ← the written record; see the index below
.github/workflows/    ← CI definitions (see Testing and CI)
LICENSE  CREDITS.md   ← PolyForm Noncommercial 1.0.0; third-party material (code and media)
```

### The documents

| Document                                  | What it holds                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------- |
| [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) | how the system works, as a narrative: authority, rotation, media, jobs, lyrics  |
| [`LAYOUT.md`](docs/LAYOUT.md)             | where a file goes, and what may not move                                        |
| [`FRONTEND.md`](docs/FRONTEND.md)         | the rules a UI change must respect — styling, runes, components, routes, the TV |
| [`SERVER.md`](docs/SERVER.md)             | the same for the server, the shared contract, the job pipeline and the worker   |
| [`TESTS.md`](docs/TESTS.md)               | the two test rungs, what each can honestly decide, and what was cut             |
| [`E2E.md`](docs/E2E.md)                   | the browser harness, the selector contract, and what each probe proves          |
| [`UI-TENETS.md`](docs/UI-TENETS.md)       | the seven UI tenets in priority order, and the speed budget for each moment     |
| [`UI-DESIGN.md`](docs/UI-DESIGN.md)       | the visual rules: control contrast, the spacing and type ladders, one look each |
| [`UI-CHECKLIST.md`](docs/UI-CHECKLIST.md) | what a UI PR is checked against: the motion frames and the tenet checks         |
| [`CONTRIBUTING.md`](docs/CONTRIBUTING.md) | how a change is written up, documented and reviewed                             |
| [`PR-CHECKLIST.md`](docs/PR-CHECKLIST.md) | the self-review a builder runs before opening a PR, from past review must-fixes |
| [`arch/`](docs/arch/README.md)            | subsystem contracts as numbered requirements a machine can often check          |
| [`deploy/`](docs/deploy/README.md)        | getting a secure context, and the WSL2 case that breaks it                      |
| [`benchmarks/`](docs/benchmarks/)         | the stem-separation and forced-alignment measurements, and how to rerun them    |

`FRONTEND.md`, `SERVER.md`, `TESTS.md` and `E2E.md` exist so the source can state a rule in one line and
point at the reasoning, instead of carrying the reasoning inline. A rule that outlives one file belongs in
one of them.

## Configuration

**Core**

| Env                                          | Default                               | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                                       | `3000`                                | HTTP + WS port                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `HOST`                                       | `0.0.0.0`                             | bind address (use `127.0.0.1` to keep it off the network)                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ENCORE_BIND`                                | `0.0.0.0`                             | Docker only: the host address core's port 3000 is published on. Unset = every interface, so phones on the Wi-Fi can join; `127.0.0.1` keeps a Docker install off the network                                                                                                                                                                                                                                                                                                                              |
| `ENCORE_MAX_SCREENS`                         | `4`                                   | how many cookieless `/tv` screens one room allows at once (one more is told "too many", T-15 "{n} screens"); a screen with its cookie is never refused. `0` = no cap. Read once at start |
| `ENCORE_ADMIN_TOKEN`                         | unset                                 | a fixed host key, at least 24 characters (core refuses to start with a shorter one). Make it random, e.g. `openssl rand -base64 24`: its length is the only guard against guessing. The host link is then `/admin#k=<value>`. Unset means core makes a new key at every start and prints the host link — see Security                                                                                                                                                                                      |
| `ENCORE_WORKER_TOKEN`                        | unset                                 | shared secret required on `role=worker` WS upgrades; a worker without a matching `token` gets `401`. At least 24 characters (core refuses to start with a shorter one); make it random, e.g. `openssl rand -base64 24`. Unset means core makes one on first boot in `ENCORE_WORKER_TOKEN_FILE` — see Security                                                                                                                                                                                             |
| `ENCORE_WORKER_TOKEN_FILE`                   | `auth/worker-token` beside `DATA_DIR` | where core keeps the token it makes when `ENCORE_WORKER_TOKEN` is unset (0600; 0640 in a container, for the worker in core's group), and where the worker reads it. Compose pins `/app/auth/worker-token` on the `worker-auth` volume. Inside `MEDIA_DIR` (as with `MEDIA_DIR=X`, `DATA_DIR=X/data`) core logs a warning and boots: `/media` never serves the token or `DATA_DIR`. Core sets the file's mode at every boot, and its directory's only when that is the default `auth/` or one core created |
| `ENCORE_DISCOVERY`                           | on                                    | LAN discovery for TV clients (UDP, on the HTTP listener's address). `0` turns it off. See [LAN discovery](docs/SERVER.md#lan-discovery) |
| `ENCORE_DISCOVERY_PORT`                      | `7368`                                | LAN discovery's UDP port. Under Docker, compose publishes it on `ENCORE_BIND`                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `ENCORE_MDNS`                                | on                                    | mDNS: the LAN reaches Encore as `<name>.local`, and the addresses the TV and settings print for typing use it (QRs keep the IP). `0` turns it off. Under Docker it needs `network_mode: host`. See [mDNS](docs/SERVER.md#mdns) |
| `ENCORE_SERVER_NAME`                         | the host name                         | the name TV clients list this server under, and (made DNS-safe; unset = `encore`) its mDNS name. Set it under Docker, where the host name is the container's id                                                                                                                                                                                                                                                                                                                                           |
| `ENCORE_PUBLIC_ORIGIN`                       | unset                                 | address the TV's join QR advertises, e.g. `http://192.168.1.20:3000`. Unset = derive from the request. Set it when the machine showing `/tv` cannot reach its own public address (a WSL2 host, or a proxy that forwards no `X-Forwarded-*`). This is the _boot-time_ declaration; A-14's pick in `/admin/network` overrides it at runtime with no restart                                                                                                                                                 |
| `ENCORE_ALLOWED_HOSTS`                       | unset                                 | extra names core answers to, comma-separated (e.g. `mybox.local,karaoke.lan`; ports ignored). Core always answers to any IP address, `localhost` and the join address, and natively to the machine's hostname and `<hostname>.local`; any other `Host` gets `421`, which is what stops a DNS-rebinding page. Set it when you open Encore by a name                                                                                                                                                        |
| `ENCORE_TRUST_PROXY`                         | unset                                 | `1` → believe `X-Forwarded-Host` and `X-Forwarded-Proto`. Set it only behind a proxy or tunnel that sets them itself; otherwise anyone can send them                                                                                                                                                                                                                                                                                                                                                      |
| `ENCORE_HOME`                                | `<repo>/.encore`                      | `dev.sh` and compose only: the folder holding `data/` and `media/` (and natively `auth/`). `./dev.sh --home <path>` wins over it. Use an absolute or `~` path: a relative one resolves against the repo under `dev.sh`; a bare `docker compose` takes it only as `./…`, against `docker/`                                                                                                                                                                                                                               |
| `DATA_DIR`                                   | `./data`                              | SQLite (WAL) location — created if missing: `encore.sqlite` and the op ledger's `op-ledger.sqlite`. `dev.sh` sets it to `$ENCORE_HOME/data`                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `MEDIA_DIR`                                  | `./media`                             | `dev.sh` sets it to `$ENCORE_HOME/media`. Root of the media volume — created if missing. A song in `library/` that is a link to a file outside media is skipped (links out are never served); point `MEDIA_DIR` at your music, or bind-mount the folder, instead                                                                                                                                                                                                                                                                                    |
| `MEDIA_STORE`                                | `local`                               | `local`: media on core's volume, which a worker on another box must share. `object`: media in an S3-compatible bucket (`S3_*` below), so a worker needs no shared volume, only the worker's `object` extra and its own keys. Boot refuses `object` without `S3_BUCKET`, or with half a key pair                                                                                                                                                                                                     |
| `S3_BUCKET`                                  | unset                                 | `MEDIA_STORE=object` only: the bucket. Core sends it, with `S3_ENDPOINT`, `S3_REGION` and `S3_PREFIX`, to every worker at handshake, never a key                                                                                                                                                                                                                                                                                                                                                    |
| `S3_ENDPOINT`, `S3_REGION`, `S3_PREFIX`      | AWS, unset, none                      | `MEDIA_STORE=object` only: the S3-compatible server's URL (unset = AWS), its region, and a key prefix (`encore` stores `audio/x.flac` as `encore/audio/x.flac`)                                                                                                                                                                                                                                                                                                                                     |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`   | unset                                 | `MEDIA_STORE=object` only: a key scoped to the bucket, set on core AND on each worker (the same names in both). Both or neither: unset falls back to `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` (a worker: boto3's own chain). Never logged                                                                                                                                                                                                                                                        |
| `S3_SESSION_TOKEN`, `AWS_SESSION_TOKEN`      | unset                                 | `MEDIA_STORE=object` only: the session token temporary credentials (STS, SSO, an assumed role) need beside the key pair, on core and on each worker. Never logged |
| `ENCORE_LYRICS_BACKFILL`                     | on                                    | set `0` to skip the boot-time lyrics backfill for already-processed songs                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ENCORE_VOCALS_BACKFILL`                     | on                                    | set `0` to skip the boot-time guiding-track (vocals stem) backfill                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ENCORE_EPHEMERAL`                           | unset                                 | `1` → in-memory DB; nothing persists (handy for a throwaway instance)                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `FFMPEG_BIN`                                 | `ffmpeg`                              | ffmpeg binary core uses to recompress, and to probe a song's duration and loudness (without a usable one, a silent stem cannot be detected)                                                                                                                                                                                                                                                                                                                                                               |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | unset                                 | both set adds Spotify tracks to search results; a Spotify result is never processed. Either unset = no Spotify, no error                                                                                                                                                                                                                                                                                                                                                                                  |
| `LASTFM_API_KEY`                             | unset                                 | Last.fm's outside lists on Discover (#6103): its tag, country and world charts need it, and its terms ask for a Pro account. An admin still turns Last.fm on in `/api/admin/lists`; every provider starts off. Never logged                                                                                                                                                                                                                                                                               |
| `LISTENBRAINZ_TOKEN`                         | unset                                 | a ListenBrainz user token: adds its tag lists (LB Radio) to the week chart it gives without one. Never logged                                                                                                                                                                                                                                                                                                                                                                                             |
| `ENCORE_LISTS_URL`                           | unset (compose and `dev.sh` set it)   | the lists service core asks for outside lists (#6104): compose `http://lists:3100`, `dev.sh` `http://127.0.0.1:3100`. Unset, core runs the provider adapters itself. Down or unreachable, Discover just has no outside shelves. Under compose the provider keys above go to the `lists` service, not core                                                                                                                                                                                                  |
| `ENCORE_LISTS_TOKEN`                         | unset                                 | the bearer token core sends the lists service, and the one the service requires; at least 24 characters. Unset, the service makes one on first boot in `ENCORE_LISTS_TOKEN_FILE` and core reads it there                                                                                                                                                                                                                                                                                                   |
| `ENCORE_LISTS_TOKEN_FILE`                    | `auth/lists-token` beside the service's data directory | where the lists service keeps the token it makes (0600), and where core reads it. Compose pins `/app/lists/auth/lists-token` on the `lists-state` volume, read-only in core; `dev.sh` uses `.encore/auth/lists-token`                                                                                                                                                                                                                                                                                    |
| `ENCORE_PUBLISH_STEM_FORMAT`                 | `flac`                                | the container published stems are stored in. Core announces it to every worker at handshake; it applies to new songs only                                                                                                                                                                                                                                                                                                                                                                                 |

**Storage classes** — split by _replaceability_ so they can live on different volumes (see
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) §6). Each defaults under `MEDIA_DIR`.

| Env                   | Default              | Holds                                                                                                                                                                                                                                               |
| --------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ENCORE_AUDIO_DIR`    | `$MEDIA_DIR/audio`   | raw originals — **not regenerable; back this up**                                                                                                                                                                                                   |
| `ENCORE_DERIVED_DIR`  | `$MEDIA_DIR/derived` | stems, the guide mix, lyrics, thumbs — safe to delete                                                                                                                                                                                               |
| `ENCORE_META_DIR`     | `$MEDIA_DIR/meta`    | one-way JSON export of each song's row, imported after db:reset                                                                                                                                                                                     |
| `ENCORE_MEDIA_MAX_GB` | unset                | soft cap; evicts `derived/` LRU-first, with a YouTube song's kept original (about 4 MB; it downloads again). Unset = never delete. Every song's guide mix costs about as much again as its stems, so size the cap for that — eviction is whole-song |

**Worker** — two settings, and everything else is measured. Every variable below
is read in one place, [`worker/encore_worker/host/config.py`](worker/encore_worker/host/config.py), and a
malformed value (an unknown backend, ASR model or experiment, a non-number where a number goes) stops the
worker at startup with a message naming the variable and what it accepts.

| Env                | Purpose                                                                           |
| ------------------ | --------------------------------------------------------------------------------- |
| `ENCORE_CORE_URL`  | where core is, as `ws://<host>:3000/ws?role=worker`. No probe can guess this      |
| `ENCORE_MEDIA_DIR` | the volume core is also using. Must match, or core serves a file that isn't there |

Everything else is an **override**, with a default that suits one worker beside one core:

- **Placement** — `ENCORE_WORKER_TOKEN` (must match core's; a worker on another machine copies core's token
  file here), `ENCORE_WORKER_TOKEN_FILE` (read at every dial when the token is unset), `ENCORE_WORKER_ID` (`worker-` plus a stable suffix; unique per worker),
  `ENCORE_WORKER_CONCURRENCY` (auto 1 or 2 from cores and RAM; the separators split the cores between the jobs running)
- **Speed** — `ENCORE_THREADS`, `ENCORE_VAD_THREADS`, `ENCORE_EMISSION_THREADS`, `ENCORE_ASR_COMPUTE`, `ENCORE_ASR_THREADS`, `ENCORE_ASR_BATCH`, `ENCORE_COHERE_BATCH` and `ENCORE_DEMUCS_JOBS` (auto at boot), and
  `ENCORE_WARMUP` (auto: loads the models right after boot unless RAM or disk is tight; `0` skips it), and
  `ENCORE_WARM_SEPARATOR` (auto on CPU when RAM allows: demucs stays loaded between songs; `0` turns it off)
- **Device** — `ENCORE_DEVICE` (unset = CUDA, then an Intel GPU (`xpu`), then Apple MPS, then CPU, as torch finds them; otherwise a
  torch device string such as `cuda:1` or `xpu`), `ENCORE_SEPARATOR_BACKEND` (`torch` or `mlx`; unset picks
  `mlx` on Apple Silicon when `demucs-mlx` is installed)
- **Separation** — `ENCORE_FLAC_LEVEL` (`5`), `ENCORE_ZOO_MODEL_DIR` (where the `audio-separator` zoo
  caches its 100–400 MB checkpoints; defaults to `$XDG_CACHE_HOME/encore-worker/separator-models`, which the
  Docker image keeps on a named volume), `ENCORE_PUBLISH_STEM_FORMAT` (`flac`, the only
  format its encoder writes; any other value refuses to start)
- **Lyrics and metadata** — `ENCORE_ASR_MODEL` (`base`; one of `tiny`, `base`, `small`, `medium`,
  `large-v2`, `large-v3`, and only a fallback for a job that names none), `ENCORE_ASR_ENGINE` (`whisper`
  or `cohere`; unset = Cohere Transcribe on a CPU box with the RAM for it), `ENCORE_ALIGN_MODEL` (the
  English alignment bundle; unset = this device's default), `ENCORE_LRCMUX_URL` and `ENCORE_LRCLIB_URL`
  (the two lyrics providers, both self-hostable), `ENCORE_HTTPS_PROXY` (for those lookups; unset falls back
  to the standard proxy variables), `ENCORE_OFFLINE` (`1` skips the providers instead of paying their
  timeout per song; captions and Whisper still work, if Whisper's model is already cached), `ENCORE_ANNOTATE` (`1`; `0`, `false`, `no` or `off`
  turns off MusicBrainz lookups, and any other value leaves them on), `HF_TOKEN` (a Hugging Face read token
  for the gated pyannote diarizer, which tells a duet's voices apart; accept the model's terms on
  huggingface.co with that account first. Unset, diarization runs only from a copy already in the model
  cache; the boot log says whether it is on)
- **Music videos** — `ENCORE_SAVE_MUSIC_VIDEOS` (`1` keeps each song's music video, muted, from its first
  separation, for the TV's backdrop: about 13 MB at 480p. Check you're allowed to keep them)
- **Jobs** — `ENCORE_DBOS_DB` (`encore-worker.sqlite`; the durable job state, per box, never shared),
  `ENCORE_JOB_CEILING_SEC` (`21600`; the backstop for a job nothing else can stop),
  `ENCORE_KEEPALIVE_SEC` (`10`; must stay well under core's 30 s progress lease)
- **Binaries** — `ENCORE_FFMPEG_BIN` (unset = the best ffmpeg available, the bundled static build
  first), `ENCORE_YTDLP_BIN` (`yt-dlp`), `ENCORE_MLX_BIN` (`demucs-mlx`)
- **Benchmarking** — `ENCORE_ALIGN_EXPERIMENTS` (a comma-separated list of alignment arms to switch on;
  what each one does is in [`docs/arch/04-alignment.md`](docs/arch/04-alignment.md) §14)

What the worker measures for itself at startup: the **accelerator** and its name, the **separator
backend**, which **ffmpeg** it will use, the English **alignment bundle**, the **non-Latin routes** it can
honour, and the **capabilities** it can prove. It prints each one, so the startup log is the first place to
look when a song never processes.

Two things that look like env vars but are **settings**, so they change with no restart: the **lyrics
engine** (which Whisper checkpoint reads the words, and whether timings are per-word or per-line) is set in
the admin's Model profile (`/admin/profile`) and rides on every `align` job; the **stage look**, **house rule**,
**TV progress placement** and every **lyrics presentation** option are per-room, in `/room`.

## Status & roadmap

**Done:** the realtime spine (join, phone remote, search, gapless TV, room states + presence); making
karaoke on a durable worker, with Demucs, BS-RoFormer and the `audio-separator` zoo to pick from and real
progress and time left on every card; word-timed lyrics graded across every candidate sheet, with
provenance labels and romanised lanes for non-Latin scripts; the saved library, readiness search, media
storage classes, browse and retention; stats and audit dashboards; browser pitch-shift so ±key actually
transposes, the guiding track, and the song profile (detected key and the vocal range a song demands);
and the turn itself: On deck, the "Now singing" handoff with You're up, room reactions, and one TV per
room.

**Next:** hot-titles persistence, and accounts + multi-room. Open work is tracked in
[GitHub issues](https://github.com/EncoreKaraoke/Encore/issues), and
[`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md) says how a change is written up, documented and reviewed.

## Dev notes

```bash
bash dev.sh       # run core + a NATIVE worker locally — `--help` lists the flags, including
                  # --core-only, --ui, --reset and --fresh. On a Mac this is the only way to get
                  # Metal: see docs/deploy/README.md for why a containerised worker cannot.

cd core           # every bun command below runs from core/
bun run test      # unit/integration tests (bun test, 8 files in parallel)
bun run check     # svelte-check + types, 0 errors
bun run typecheck # app, server entry and the test tree
bun run lint      # eslint; `bun run format:check` is prettier
bun run check:fast # before you push: changed files only, then typecheck (docs/CONTRIBUTING.md)
bun run gates     # the full 11-leg release gate (test, worker pytest, worker ruff+mypy, types, lint, format,
                  # deadcode, build, css:baseline --css111, tv-bundle, gate:measured). The last leg needs a Chromium.
bun run deadcode  # knip; a clean run is ZERO findings
bun run pw        # the whole Chromium suite — needs a built app (`gate:measured`, `pw:flow|probe|shot` for one project)
bun run ui:review # motion frames + GIFs for a UI change, checked against docs/UI-CHECKLIST.md

# Worker — uv owns the env; `uv run` syncs it before it runs anything:
cd worker && uv python install 3.12   # .python-version pins it; uv fetches the interpreter
uv run pytest -q -m "not ml"  # the fast worker suite (asyncio_mode=auto): no torch, no models
uv run ruff check .          # lint (pyflakes/pycodestyle/isort/bugbear/pyupgrade/tidy-imports)
uv run ruff format --check . # format gate (ruff is the formatter; no separate black)
uv run mypy                  # type-check encore_worker/ and tests/ (config in pyproject.toml)
```

`pyproject.toml` pins the worker's tooling in the PEP 735 `dev` group (pytest, pytest-asyncio,
pytest-timeout, ruff, mypy) and `uv.lock` holds the resolution, so the gates above reproduce from the
repo alone. `[tool.pytest.ini_options]` sets `asyncio_mode = auto`, so without **`pytest-asyncio`** the
async tests are silently skipped as un-awaited coroutines rather than failing.

**The pytest leg needs no `ml` extra.** A plain `uv sync` installs the base dependencies plus the `dev`
group, which carries the `ml` extra's light half (soundfile, scipy, pyloudnorm, cmudict, pyphen) and no
torch. On that install `pytest -m "not ml"` runs with no model downloads; the DBOS tests skip where the
system SQLite is older than 3.42 (Debian bookworm's is). The alignment tests reach whisperx through one
seam, `ml.load_audio_mono_16k`, and
`tests/conftest.py` stands in for it when whisperx is absent. The skips each name what the box lacks: the
real model stack (whisperx, torch, pyannote), a runnable ffmpeg (the `ffmpeg` extra or one on PATH), or a
SQLite new enough for DBOS (3.42). `uv run --extra ml pytest -q` still runs everything, where the torch
wheels install (x86_64 Linux, macOS). `ruff check`, `ruff format --check` and `mypy` all exit 0 on a clean
tree; any non-zero exit is a real finding.

- `tests/playwright/world/selectors.ts` is the **selector contract**: one declaration of every hook the
  browser specs drive. No spec may spell a selector for itself, because a hand-written one rots in
  silence — three selector families moved at once while the suite stayed green, which is why the
  registry exists. `tests/unit/playwright/selectors-exist.test.ts` fails when a class or data/aria hook a
  selector names is in no file under `src/`. It checks existence only, not that the hook is on the surface
  the spec opens, so a hook that moved to another route still only shows up when a spec opens the page.
- `tests/playwright/specs/flow/party.spec.ts` — the full two-phone + TV flow.
- `tests/playwright/specs/shot/frames.spec.ts` — the frame set, each frame DRIVEN into its state rather
  than photographed as it loads. `bun run pw:shot`.
- Every UI surface is eyes-on verified rather than assumed from a passing test.
- A green suite is the floor, not the bar — several real defects here were invisible to passing tests
  and only surfaced by driving the app.

## Testing and CI

**The bar for a change is the local gate run**, not GitHub: `bun run gates` (or its legs one by one, as
above) on the exact commit, with no new failures against `main`. A UI change also carries its phone and TV
frames, and `bun run ui:review` GIFs for anything that moves.

[`.github/workflows/`](.github/workflows/) holds the workflow definitions: `ci.yml` (core) and
`ci-worker.yml` (worker) on pull requests (a PR runs only the fast jobs, plus `core-parity` when it touches what
renders and `core-component` and `core-tv` when it touches client or UI code; the push to `main` runs those three
for a merged PR whose head did not pass them; a draft PR skips them until it is marked ready),
an advisory `probes.yml` (the probe set, sharded) on `main` and on a ready PR that touches phone or TV UI, room
logic or the probes, `lint-cache.yml` on `main` (it saves the eslint
cache a PR's `core-lint` starts from), `cache-cleanup.yml` (it deletes a closed PR's Actions caches, so they don't
crowd out main's under the 10 GB limit), plus a daily `nightly.yml` and a twice-monthly `ml.yml`. `handoff.yml`
runs `check-handoff` on every PR and every edit of its body: each design ID the body and the tests cite exists, the pinned prototypes match their hashes,
and a redesign PR's body names a screen or requirement ID (see [docs/E2E.md](docs/E2E.md#parity-harness)). The two
PR workflows run on every PR, a fork's included, with a read-only token and no secrets; each skips its heavy
jobs when no path they cover changed. Core's checks run as jobs side by side: `core` (unit tests,
typecheck, format, build, deadcode, `gate:measured`), `core-lint`, `core-fuzz` (the flow fuzz and behaviour suites) and
`core-tv` (the TV's text fit, in 3 shards). The
`core-gate` and `worker-gate` checks pass when every job behind them passed or was skipped, and they are the
required checks on `main`, alongside the local gate run above. `main` merges through a merge queue, which runs
both gates on each queued group ([docs/CONTRIBUTING.md](docs/CONTRIBUTING.md#merging)).
The `tv-bundle` job, also behind `core-gate`, builds core and runs `core/scripts/tv-bundle.mjs`: the `/tv` route's
gzipped JS and CSS against the TV budgets, and no phone-only module on the TV.

## License

Encore is **source-available, not open source**: it is licensed under the
[PolyForm Noncommercial License 1.0.0](LICENSE), which allows any non-commercial use, including changing
and sharing it, and does not allow commercial use. Third-party material (code and media) keeps its own
licence: the vendored shadcn-svelte components, the Lucide icon geometry, the benchmark songs and the
reaction artwork are all credited in [`CREDITS.md`](CREDITS.md), along with the model weights the
worker and the benchmarks download.
