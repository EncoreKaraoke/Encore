# The Chromium suite

`core/tests/playwright/`, run from `core/` with `bun run pw` (or one project: `gate:measured`, `pw:flow`,
`pw:probe`, `pw:shot`). Needs `bun run build` first — the specs serve the BUILT app, and `playwright.config.ts`'s
`globalSetup` fails with that remedy when `build/index.js` is absent. Paths below are relative to
`core/tests/playwright/` unless they say otherwise.

The app under test is the redesign: the phone's `(client)` and `(moment)` route groups (`/`, `/line`, `/now`,
`/search`, `/room`, `/join`, `/turn` and the rest), `/admin` and `/tv` ([`FRONTEND.md`](FRONTEND.md#the-new-ui-at-a-glance)).
Its styles come from the tokens pipeline (`core/design/tokens/tokens.json`, built by `bun run tokens` into
`src/lib/design/`), so a token change shows in parity, `component` and `shot` without a spec edit. CI builds with
`ENCORE_FIXTURES=1` for the fixture moments (D-32, below); build that way locally too.

## Gates

Seven projects; the gate's timing half runs as its own project (`tv` and `tv-perf` are under [The TV harness](#the-tv-harness)):

| Project      | Must it fail a build?                                 | What it holds                                                                                                                  |
| ------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `gate`       | **Yes** — leg 11 of `bun run gates`, and CI on `main` | CLAIM 1-8 and 15 on real resolved geometry, plus the register's own shape                                                      |
| `gate-speed` | **Yes** — the rest of `gate:measured`                 | the speed budget, CLAIM 9-14 (`measured-speed-*`): one worker, after `gate`, so the timings do not race the gate's own workers |
| `flow`       | **Yes** for `fuzz.spec.ts` and the behaviour suites   | long multi-client scenarios: party, playback, lobby, fuzz, the behaviour suites (see below)                                    |
| `probe`      | no — advisory `probes` check on `main`; nightly in CI | one subject per spec                                                                                                           |
| `shot`       | **cannot** — a screenshot cannot fail a build         | frames, each driven INTO its state                                                                                             |
| `parity`     | **Yes** — `--project=parity`, the `core-parity` job   | prototype-vs-app parity (`core/tests/parity/`): the pinned prototypes, served on loopback; see below                           |
| `component`  | **Yes** — `core-component`, in 5 shards (#4045)       | /components/enc in every frame and toggle, under `quality(page)` and axe-core WCAG 2.2 AA (QA-08, QA-09)                       |

CI is `.github/workflows/ci.yml` (`gate:measured` in the `core` job, on a push to `main` only; `fuzz.spec.ts` on its known seeds and the
behaviour suites in its own `core-fuzz` job beside it, on an `ENCORE_FIXTURES=1` build) on every pull request
that touches more than `worker/**` and the worker/nightly/ml workflow files (its `changes` path filter), and
`.github/workflows/nightly.yml` (side by side, one job each: `--project=gate --project=flow --project=probe` in 4
shards, `component`, `parity`, `tv`, and the parity matrix as its own job in 3 shards; dispatch it alone with `matrix_only`,
narrowed by a `screens` grep). A failing night opens one issue per failing project, labelled `redesign`, or comments on the one already
open (`scripts/nightly-failures.mjs` reads the JSON reports, QA-036). On a pull request `core-fuzz` runs
only when its `flow` filter matches: `core/**` outside the design system, design tokens, gallery, CSS, component and
parity tests and Markdown, or `ci.yml` itself. A push to main runs it always. A ready pull request also runs
`core-flow`: the other flow specs its change reaches, by Playwright's `--only-changed` (the spec files it changes,
and those whose imports reach a changed file), picked by `flow-select` (`core/scripts/flow-select.mjs`, #5765) in
one or two shards. A spec opens a page by URL rather than importing it, so flow-select also walks the app's client
imports (#6175). A change that a page under `src/routes` imports selects every spec that names the page's URL: a
`PlaylistPage.svelte` change reaches `/playlists`, so `13-playlists` runs. Layouts, the root page and server code
are left to the import walk, `core-fuzz` and the nightly, since nearly every spec reaches them. A change no flow
spec reaches, such as docs, runs none. Each merge-queue group runs the same selection against its base.

### Probes on GitHub

`.github/workflows/probes.yml` runs `--project=probe` in seven shards and a `probe slow` job for the slowest specs (`SLOW_PROBES` in
`playwright.config.ts`, picked by `PROBE_SLOW`), plus `gate:measured`, on every push to `main`
that changes more than docs, Markdown or the worker (its `paths-ignore`); `nightly.yml` runs both again each night. It runs them
in the Playwright image on an internal Docker network, as [Running in Docker](#running-in-docker) prescribes. Its
`probes` job lists every failure by file:line in the run summary, then the flaky tests. Each shard's
`probes-<job>` artifact holds the HTML report, `results.json` and every test's `core.log`. The check is advisory,
not required.

**On a pull request** the same run starts by itself on each ready head that touches what the probes cover: phone and
TV UI and its copy (`routes`, `lib/{components,client,tv,ui,party,copy}`), the server's room logic
(`lib/server/{ws,realtime,rooms,nights,singers}`), and the probe and gate specs and their harness (`world`,
`parity/quality.ts`; its `pull_request` `paths`). A draft runs none, a new head cancels its old head's run,
and a head that already has a run (a dispatched one included) is skipped. Reviewers read its `probes` check on the
head like `core-parity`; dispatch it by hand only to re-run a head. A PR outside those paths is probed on the push to
`main`. Locally, run only the specs the PR touches, or that exercise a path it changes (grep the probes for the
changed functions and UI actions). A failure that also fails on `main`, or a flaky test in a spec this PR doesn't add
or change, is not the PR's.

A probe that needs YouTube cannot pass on a network with no route out. End its title with `@youtube`: the
hermetic run leaves it out and lists it, and `nightly.yml`, which has a network, still runs it.

Motion is `shot` too: `bun run ui:review` records each row of `specs/shot/motion.spec.ts` as a GIF, a
ms-labelled filmstrip and `metrics.json`. What a reviewer checks it against is [UI-CHECKLIST.md](UI-CHECKLIST.md).

**Which project a check belongs in is decided by whether it can silently regress, not by how
interesting it is.** (The old join gate's placement was CLAIM 7 for that reason; it went with the old join,
ENC-JOIN-090. CLAIM 7 now holds the new TV's join QR inside the safe area, `measured-tv-join`, QA-034.)

`specs/gate/measured-design-register.ts` holds the control register and the measured numbers the gate specs
read, including the quarantine entries; each entry carries its reason in the file.

On the redesign's phone screens: CLAIM 1-2 (`measured-hit-extents`) sweep the join, `/`, `/search`, the drawer's
`/line`, `/crates`, `/playlists` and `/you` (#2046), then two host pages, at three viewports. CLAIM 3
(`measured-dock`) reads `--dock-h` from the Now bar on every tab. CLAIM 8 (`measured-now-status`) reads the Now
bar's status line whole, uncut and clear of its action, at 320 and 390 px (QA-034). CLAIM 9, 11 and 12 load the new join, `/` and the TV cold, and CLAIM 13 weighs `/`;
CLAIM 9's joined phone waits for the Sing door on `/`, and CLAIM 11 also holds the phone faces arriving late
(`measured-fonts`). CLAIM 10, 11 and 14 tap Add, On deck's key on `/turn` and the line's Try again, and
`measured-motion` holds CLAIM 14's two named exceptions, `youre-up` and `flicker-on` (DS-21).

## Parity harness

`core/tests/parity/design/` is a verbatim copy of the design repo's `prototypes/app`, `prototypes/style-guide`
and `tokens` at the tag and commit in its `SOURCE` file, minus the exclusions it lists. Never edit it here; re-copy it from a new tag.
`SOURCE` also pins every file's sha256, and `core/scripts/check-handoff.mjs` (the `check-handoff` job, PH-03) fails
on any drift, so a re-copy replaces those lines with the output of
`find . -type f ! -name SOURCE | sort | cut -c3- | xargs sha256sum`, run inside the copy. The same check reads
`tests/parity/handoff-ids.json`, the design repo's screen, requirement and acceptance-test IDs: every one a PR body, a
test title or `pairs.ts` cites must be in it, and a redesign PR's body (title starting `[ENC-`) must name one. Refresh
it with `node scripts/check-handoff.mjs --write-ids <design-repo checkout>`.
Playwright's `webServer` serves it with `tests/parity/serve.ts` on `127.0.0.1` at a random port per run
(`ENCORE_PARITY_PORT`). Before a comparison, `tests/parity/harness.ts` gives the prototype page the app's
`@font-face` rules and `--enc-font-family-sign/body` (`injectAppFonts`), and hides its Dev toggle, panel and
device frame (`hideDevChrome`). The parity project's Chromium runs with `--disable-lcd-text`, so both sides' text is
grayscale: otherwise the app's draws with subpixel antialiasing and the prototype's doesn't, and the same glyphs differ
at every edge (#2499).

`tests/parity/pairs.ts` lists every prototype-vs-app pair. It is generated from the design repo's handoff
(01 §2's route tables and each screen spec's §2 prototype states) and committed, so CI never needs the design
repo. After the handoff changes, refresh it from `core/` with a local checkout of that repo:

    bun tests/parity/generate-pairs.ts <path to the design repo checkout>

`tests/parity/pairs.spec.ts` runs two tests per pair and viewport. The `proto` test opens the prototype and
requires 0 JS errors. The `app` test is skipped while the app route 404s or, on the TV, until
its scene (`main.scene`) has drawn. Otherwise it compares against the prototype's screenshot from the same run
(phone, wide and admin, 1.0 % of pixels) or, for the TV, a semantic snapshot (TVS-39, `tests/parity/tv-semantic.ts`).
The TV pairs reach every `#T-xx/state` in the prototype's screen picker and every `?at=` moment: `TV_EXTRA_PAIRS`
(`harness.ts`) adds the moments no spec row draws, and `tests/unit/parity/pairs.test.ts` fails when a state or moment
has no pair.

The phone and admin pairs (#2810):

- **Their core.** It runs with the fixture door and the preview on, as the TV's does.
- **A joined phone.** A phone pair (every screen but `T-` and `A-`) opens as a phone that joined over HTTP, one per
  worker, as Sam, the `me` of every moment.
- **A signed-in admin.** An admin pair past the doors (every `A-` but A-04 sign-in and A-05 key help) signs in on both
  sides: the app page with the test core's key, the prototype tab with its own sign-in (`sessionStorage` `enc-admin`).
- **The admin's library.** The admin pairs get a core of their own whose library is the prototype's songs
  (`tests/parity/admin-library.ts`, from its `party.js` and `admin-data.js`): titles, artists, durations, sizes, plays
  and which are made. The prototype's three open lyrics reports are sent once the core is up, each by its guest joined
  with the prototype's colour (`seedPrototypeReports`), and the `?at=` fixture box counts the same three. Keep and
  failed jobs live in the database and aren't seeded. An admin pair is shot once its lists have drawn (no
  `[data-skeleton]` left).
- **The admin's job log.** That core also sets `ENCORE_FIXTURE_JOBS=1`, so the metrics routes (A-23, A-24) answer from
  the prototype's job log (`src/lib/server/dev/fixture-job-log.ts`, a port of `admin-data.js`) instead of the box's.
  The fixture door answers them only on a fixture build, with `ENCORE_FIXTURES=1` and `ENCORE_FIXTURE_JOBS=1`, to a
  loopback caller with an admin session; the numbers are the real metrics code over those rows. A worker's last 10
  jobs (A-08) come from the same log.
- **The admin nav.** `ADMIN_MASKS` (`tests/parity/harness.ts`) masks the nav in every admin pair: the app's lists areas
  the prototype predates (Banned songs, TV extras), a deliberate difference. The nav has its own pair instead,
  `A-06 Admin nav` at 1024, 1280 and 1440 (`ADMIN_NAV`): the nav region alone, with Banned songs, TV extras and Rooms
  (under People since A-19, Later in the prototype) dropped from both sides. Library's report badge compares: both
  sides count 3 open reports.
- **Masks are style tags.** Both sides' masks are added with `addStyleTag` before the shot, since the screenshot's own
  `style` option didn't reach the prototype page.
- **The moment, held.** The page's first paint is the fixture, but its socket's hello is answered with the real room,
  so the pair's `?at=` moment is posted to the fixture door again and its snapshot waited for. A page that opens no
  socket keeps its first paint, and so does an admin pair.
- **The moment's clock.** The page's clock is pinned where the prototype freezes that moment: its song 102 s from the
  end, 120 s when it's yours. The pair's URL carries the same instant as `clock=` (epoch ms), and the fixture door
  builds the room then, so a `?state=`'s own times (an undo window, an invite, your turn starting) read as made.
- **Fonts.** The app's faces are injected as `block` on the app side too, so a cold page doesn't draw the fallback.
- **Copy masks.** `PAIR_MASKS` also marks deliberate copy differences, each with its one-line reason.
- **The wide axis** (WIDE.md's matrix). `PAIR_AXES` in `harness.ts` runs a screen's pairs again with the side panel
  open (`panel`: the strip's Line and controls on both sides, from 1024 px up only), at the viewports it lists;
  `runsOf` makes the runs. Each WIDE screen's PR adds its screen once it matches.
  `AXIS_KNOWN` names a run's known difference, one element: the run drops
  it on both sides and compares the rest, so other drift still fails. Since the wide canvas (ENC-NGW-001), a client
  pair runs at phone sizes only, so the panel axis makes no run. The canvas's drift test is
  `flow/wide-canvas.spec.ts`: committed screenshot baselines of its rest and collapsed states at 1180 × 820 and
  820 × 1180, which the PR that changes them checks against wide.md's r6 shots.
- **A Dev switch.** A spec whose states all need the prototype's Dev panel (S-10) pairs the base routes its own
  Prototype row names, at that row's moment; its "Dev › Song maker is off" is the pair's `makeoff` step, which the
  harness flips on the prototype (the app's URL already says `maker=off`).
- **Known by width.** `PHONE_KNOWN` marks a whole-page pair's known difference at one width (S-09's shorter body, S-10's
  primary above #3295's taller Now bar), each with its reason; it runs as `test.fail`, like the TV's.

The TV's pairs:

- **Their own core.** They run on a core of their own with the fixture door and the preview on. The app side is
  `/tv?ui=next&…`, with `at=theo` when the pair names no moment (party.js's own default), so both sides show the same
  night. Its sound has had its press, so T-07 never stands in for the screen under test. CI's parity job builds with
  `ENCORE_FIXTURES=1` for them (QA-02).
- **The snapshot.** Each side is read into one snapshot: the lit sign, the hero, the line above it, the song line, the
  line's rows and total, and Who's here (count and chips).
- **The 960 rules.** `at960` applies them before comparing. Rows and chips count as far as both sides show them, and
  the totals must agree. The app may drop "Nice one" to fit.
- **Coverage so far.** A screen joins `TV_SEMANTIC` in `pairs.spec.ts` with its selector map (T-02, T-03 and T-04
  so far; the fixture door draws each pair's moment as party.js does, its people's join order included). Its pairs
  that differ today sit in `TV_KNOWN` with the issue that owns the fix, as expected failures, so a fix that makes one
  pass fails the run until its line goes. A pair whose `?state=` the fixture door refuses (400) fails, as any error
  does.
- **Screens past T-02.** T-01 and T-05 to T-16 show the same words on both sides, so each is a field map in
  `TV_SCREEN_MAPS` (`tests/parity/tv-semantic-screens.ts`), compared as read: for example T-01's sign, hero, QR
  cover, code and live line; T-05's singer, hero, song, steps and footer; T-06's band sentence; T-11's cards and Up
  next; T-13's now card and line rows. A sentence with a singer chip in it reads the chip as its names, without its
  avatar initial. A pair whose prototype side reads nothing fails rather than passing empty against empty. What a
  map leaves out on purpose is said beside it: T-01's address line (the box's own name), T-07's body (OD-18), T-16's
  body and Still stuck lines (the app's trimmed copy), T-13's copy chip (the screen's name), T-14's lines (each
  side's own clock).
- **T-16, the lost connection.** It is no room state, so its app side loads the lobby, then goes offline
  (`context.setOffline(true)`) and waits for T-16 to draw, as a real outage does. The retry line runs on the app's
  own backoff, so it is read the moment it says what the prototype's frame says ("Trying again in 5 s"). For
  `#T-16/now`, whose countdown writes over "now" at once (EncoreUI-Assets#13), both sides are read when their line next says "Trying
  again now...".

Screen builders: mark each song card `[data-song-card]`, in the same order as the prototype's `.songcard` elements.
The test then compares them card by card, each at 0.1 % of pixels (DL-BLD-10), and fails when the counts differ.
CI runs the whole `parity` project (the pairs, the harness, quality and song-card specs) in the `core-parity` job,
in 3 shards, `core-parity (1/3)` to `(3/3)` (ENC-QA-031, 05 §4.9), on a push to `main` that merges a PR whose own head did not pass it (`scripts/push-legs.mjs`, PR by PR), and on a PR that touches what renders: routes, components, client
code, design, copy, CSS, `app.html`, `static/`, `package.json` and `bun.lock`, the parity tests, the Playwright config
and image, or `ci.yml` (the `parity` filter). A server-only PR is caught on the main push instead; two
PRs that each ran it and only break together are caught nightly. It runs on an
internal Docker network with no route out, as `probes.yml` does. A screen over its threshold fails it (`tests/parity/match.ts`;
`harness.spec.ts` › "ENC-QA-031 …"). Branch protection requires it from phase 4.

`tests/parity/quality.ts` is the 05 §4.5 quality pass as one helper. Call `watchQuality(page)` before `goto`, then
`expectQuality(page, opts)` (or `quality(page, opts)` for the list) at each state: JS and console errors, sideways
scroll, clipped text, split words, tap targets (44, TV 48), contrast against the nearest solid background, singer
colour with a name, reduced motion, the motion budget (phone 400 ms, TV 1.5 s, per iteration, except
`[data-motion-exception]`), main action in reach, focus ring, order and sheet title, and the copy words. The caller
picks the viewports. `quality.spec.ts` runs it on the prototypes at `?at=theo`
and on one fixture per check (`quality-fixtures.ts`).

Every run that includes `parity` writes `core/parity-report/index.html` (QA-07): one section per pair and viewport,
failing first, with each of its tests (prototype side, app side), the prototype and app screenshots, the diff image and
the semantic diff. Playwright's comparator files (`-expected` is the prototype, `-actual` the app, `-diff`) are picked
up as they are; a spec adds the rest with `tests/parity/report/attach.ts`: `labelPair` (screen, name and viewport,
which group tests into one section), `attachShots` (both shots, so a passing pair shows them) and `attachSemantic`
(behaviour mode's two snapshots). CI uploads each shard's folder as the `parity-report-N` artifact and links it in the run summary.

## Speed gate

CLAIM 9-15 hold the [speed budget](UI-TENETS.md#speed-budget) and the TV safe area. The specs are
`specs/gate/measured-speed-{load,taps}.spec.ts` (`gate-speed`) and `measured-tv-safe-area.spec.ts` (`gate`);
the measurer is `specs/gate/speed-measure.ts`.

| Claim | What                                                                                | Budget                                 |
| ----- | ----------------------------------------------------------------------------------- | -------------------------------------- |
| 9     | a cold load paints its primary control                                              | the budget table's row, at 1×          |
| 10    | tap to first visible change: Add (+), On deck key, Try again                        | 100 ms at 1×                           |
| 11    | layout shift on cold loads and the phone session                                    | CLS 0                                  |
| 12    | no indicator on screen for under 300 ms (cold loads, a Sing search)                 | 300 ms grace                           |
| 13    | CSS and JS each route ships, gzipped                                                | a ceiling per route, ratchets down     |
| 14    | phone motion, declared duration plus delay                                          | 400 ms (`--enc-motion-duration-phone-max`) |
| 15    | TV text inside the 48/27 px safe area at 960×540, empty room and a song             | 0 elements outside                     |

**Times are taken in the page, never in Node.** A tap is `performance.timeOrigin + event.timeStamp` of the real
`pointerdown`; the change is the first DOM mutation inside the control's own region, stamped at the next frame (rAF,
then one `MessageChannel` hop). A Node-side clock would add a CDP round trip that grows with host load. A cold load is
a fresh browser context per rep (empty HTTP cache, only the cookies the row needs), timed from navigation start to the
frame that shows the primary control, and never earlier than first contentful paint.

**A timing claim holds the best of N.** Host load only adds time, so the fastest rep is the product's own cost, while
a regression the product made slows every rep. The median is printed beside it. The `gate-speed` project runs on one
worker after `gate` (`dependencies`), so the timings never race the gate's own workers.

**The 4× rows are reported, never gated.** CDP CPU throttling at 4× on the measured page is the tenets' stand-in for
the slowest phone, but on a shared, loaded box a throttled page swings 2–3× between runs on identical code. The 4×
numbers are printed in the gate output and attached to the run (`speed-*.txt`), and are checked on a quiet machine or
by the reviewer's A/B run (main and branch, same box).

**What counts.**

- _Layout shift:_ every entry, the ones within 500 ms of input included. CLS proper drops those, but tenet 3 is
  "nothing moves that you didn't move", and a tap's own consequence jumping is what it rules out. A navigation starts
  a new record, so the session test reads its state before each `goto`.
- _Indicators:_ the `Spinner` ring, `SkeletonRows`, anything `aria-busy`, and a button or status line whose text is a
  loading word ("Loading…", "Searching…", "Finding the room…", "Joining…"). They are polled every 8 ms beside a
  MutationObserver, because an opacity step fires no mutation. One still on screen when the watch ends is not a flash.
- _Motion:_ every animation and transition `document.getAnimations()` reports, by its declared timing, so a loaded host
  reads the same numbers. Loops (a spinner, a shimmer) are indicators, and the strip's progress fill (`.fill`) is
  exempt by design; neither counts. Nor do the two named phone exceptions, matched by attribute on the
  element or an ancestor: `data-motion-exception="youre-up"` and `"flicker-on"` (any other value still counts).
  `measured-motion.spec.ts` (`gate`) pins that rule and shows Reduce motion stopping motion on new screens, from the OS
  setting or `html[data-motion=reduce]` (`src/lib/design/motion.css`).
- _Bytes:_ each `stylesheet` and `script` response from the server, gzipped in the test, so the number is the build's
  and not the server's choice of encoding. A budget only ratchets down; raising one needs the owner's ruling.
- _TV safe area:_ every visible text-bearing element, image, button and icon under `.tv`. The backdrop, the visualiser
  and the lyric reel are the stage, not chrome; the reel's lines take their margin from their own padding and their
  position is not checked (CLAIM 5 covers their size only). The "no lyrics" status words are chrome and are checked. A
  canary word placed in the band proves the reader catches one.

**Known breaks.** A claim main fails today, by a named cause, is its own test. It runs its setup normally, then calls
`test.fail(true, 'KNOWN BREAK: <cause>, #<issue>')` right before its one assertion, so a broken setup is still red and only
the claim can be the expected failure. Fixing the cause turns it "Expected to fail, but passed"; the fixing PR deletes
the call. Each cause has its own test, so a fix flips only its own. None is open today: #1089 (QR "Finding the
room…"), #1090 (`/queue` "Loading the queue…"), #1092 (the Now card's `arrive`) and #3215 (an Add's ✓ and the Now
bar's hint) are fixed and gate as plain tests named for their issue.

## The `world` fixture

`world/fixtures.ts` is the only thing that knows how to make a party happen. It gives a
spec `world.baseURL`, `world.mediaDir`, `world.code`, `world.joinAs(page, name)`, `world.openTv()`
(1920x1080), `world.openPhone(name)` (390x844, joined, its own browser context so its own cookie jar),
`world.awaitDemoTrack(match?)` and `world.core.log()`.

**A core boots PER TEST.** Not per worker, and that is forced rather than chosen: the room code renders
on `/tv` only while the room is EMPTY, and a boot mints exactly one room — so two tests sharing a core
cannot both start from a virgin room, and the second reads a lobby instead of a code.

Both scratch directories are removed in teardown, unconditionally, including when the core crashed.

`test.use({ coreEnv: { … } })` reaches `startCore`'s environment, for a spec whose CONFIGURATION is the
experiment. It is an option fixture rather than something a test body sets, because core boots first.

**A test core advertises a stand-in LAN address.** Core binds `127.0.0.1`, and a box whose only address is loopback
shows no QR on its TV (#5273), so `startCore` sets `ENCORE_TEST_INTERFACES` to one home-network interface
(`TEST_LAN`, `10.0.0.20`). Phones still open core at `127.0.0.1`; only the advertised text changes, and Phones can join
reads ready. A spec about a box with no address uses `test.use({ coreEnv: NO_LAN })`.

**A test core has no internet, BY PROXY ONLY.** `startCore` boots core with `OFFLINE_ENV` (`world/core.ts`): every
`HTTP(S)_PROXY` variable points at a dead loopback port, and `NO_PROXY` keeps loopback direct. So the catalog searches,
lyrics lookups and the `yt-dlp` child, which inherits the env, fail at once, as on the hermetic Docker network, and core
still answers on `127.0.0.1`. Without it a GitHub runner's search answered with real catalog rows (#1134). **The limit
(#1405): it stops only clients that honour proxy variables.** Bun's `fetch` does, and so does every network path core
has today. A raw `Bun.connect` or `node:net` socket, a DNS lookup, or a child process that clears its env would reach
the network on a runner that has one; the hermetic network still blocks it locally. A new network client in core either
honours the proxy variables, or adds its own off switch to `OFFLINE_ENV`.

## Shared helpers

Everything a spec drives with lives in `world/`: `fixtures.ts` (above), `selectors.ts` (every hook; see
[below](#why-selectors-are-centralised)), `actors.ts` (route steps such as `openBrowseFromHome`, `openLine`,
`returnHomeFromBrowse`, `queueReady`, `goOffline`), `workers.ts` (the [fake worker](#the-fake-worker)), `seed.ts` (the
[demo library](#the-demo-library)), `audio.ts` (WAV writer), `autoplay.ts` ([autoplay](#autoplay)),
`chromium.ts` ([discovery](#chromium-discovery)), plus `presence.ts`, `reactions.ts`, `motion.ts` and
`motion-realtime.ts`.

## `world.awaitDemoTrack` exists because the library scan is detached

Core scans `MEDIA_DIR/library` in a boot pass that runs AFTER `/health` answers, spawning one ffmpeg per
file to read a duration. A phone that types before the scan finishes searches an empty index and nothing re-runs
the query, which looks exactly like broken search rather than an early read.

Pass a **bare single token**. `awaitDemoTrack('sweet-caroline')` walks into a real product defect: the
hyphen makes `LocalLibrary.search` build `sweet-caroline*`, FTS5 throws at tokenise time, `safeSearch`
folds the throw to `[]`, and the helper times out blaming the scan.

## e2e runs in a secure context; a guest's phone does not

Every spec loads the app from `localhost`, which browsers treat as a secure context. A phone on the LAN reaches the
box over plain `http://<box address>:3000`, which is not one, so secure-context-only APIs (`crypto.randomUUID`,
`navigator.clipboard`, service workers) exist in every e2e run and are missing on a real phone. e2e never sees
that gap. The unit suite covers it instead: client code takes ids from `$lib/uuid`, which falls back to
`getRandomValues`, and `tests/unit/lib/uuid.test.ts` fails if a client file calls `crypto.randomUUID` directly.

## Environment failures THROW; they are never skipped

A missing build, a core that will not answer `/health`, a `PW_CHROMIUM` pointing at nothing — all are
errors with the remedy printed. A permanently-skipped test is indistinguishable from the rot it was meant to
catch, so do not reach for `test.skip()` to paper over an environment.

`test.fail()` is the opposite tool and is legitimate: it declares a KNOWN defect, the test still runs,
still fails for the documented reason, and the suite goes red if the behaviour ever changes. **Scope it to one
test** — `test.fail()` at file scope applies to every test in the file.

## Chromium discovery

`world/chromium.ts` honours `PW_CHROMIUM` (validated: a wrong path throws with the path in it), then
falls back to the cache: the build the installed `@playwright/test` pins first, then the NEWEST
`chromium-*` / `chromium_headless_shell-*` build, in both the old `chrome-linux/` and the per-arch
`chrome-linux-arm64/`-style layouts. That fallback is not decoration: Playwright resolves by exact
revision, and a cache holding a different build than the one `@playwright/test` wants fails with
"Executable doesn't exist" while a perfectly good browser sits there. When no cached build launches on the
host (a newer build can need system libraries an old distro lacks), set
`PW_CHROMIUM=/path/to/chrome`, or run the suite in `mcr.microsoft.com/playwright:v<pinned>-noble` (CI does).

A per-file `test.use({ launchOptions })` **REPLACES** the config's rather than merging, so it silently
drops `executablePath`. Repeat `executablePath: resolveChromium()` and spread `BASE_LAUNCH_ARGS`, both from
`world/chromium.ts`.

## Running in Docker

Build the image the probes run in from `docker/playwright.Dockerfile`, the one CI's `probes.yml` builds: the
pinned Playwright base, the Bun core needs and ffmpeg. Rebuild it when either pin moves.

```sh
docker build -t encore-pw:1.56.1 -f docker/playwright.Dockerfile docker/
```

Run Playwright in Docker with `--network encore-hermetic` (made once with
`docker network create --internal encore-hermetic`), never `--network none`. With no network interface,
Chromium reports `navigator.onLine = false` from the start, so `setOffline(true)` fires no `offline` event and
the phone's "Reconnecting…" cue waits out its heartbeat. Take a page offline with `goOffline` (`actors.ts`),
which fails with that remedy instead.

## Keeping core's log

A failed test gets core's whole output as its `core.log` attachment. A passing test can still hide a server
error, such as a 500 on a page it only glanced at, so set `ENCORE_KEEP_CORE_LOG=1` to write every test's log to
`core.log` in its output directory under `tests/playwright/.artifacts/`. It is off by default; then
`grep -rl ' 500 \|Error' tests/playwright/.artifacts/*/core.log` finds the run to read.

## Autoplay

Headless Chromium here cannot be made to refuse autoplay: an unmuted `play()` succeeds from a cold load with no
input; `--autoplay-policy=user-gesture-required`, `=document-user-activation-required` and
`--headless=old` are all ignored; and `navigator.userActivation.hasBeenActive` is already `true` shortly
after load with nothing touching the page. Playwright compounds it — CDP evaluations carry
`userGesture: true`, so merely READING the page grants the frame sticky activation.

So the blocked state is unreachable by configuration, and a spec asserting "the hint appeared" would pass
for the wrong reason forever. `world/autoplay.ts` re-imposes the policy IN-PAGE:
`requireActivationForPlayback(page, { gateAudioContext })` rejects an unmuted `play()` with a real
`NotAllowedError` until a TRUSTED event arrives, and `autoplayIsBlocked(page)` is the premise check to
assert BEFORE asserting the app's reaction. It checks `event.isTrusted`, so a synthetic `el.click()`
unblocks nothing — which is what makes a tap-to-start test mean anything.

It is a stand-in for the one rule the app branches on, not a policy engine. A spec using it asserts that
the APP HANDLES a refusal; it does not assert that this Chromium refuses. Say which you mean.

The other way round, this Chromium sometimes builds the new TV's AudioContext suspended, depending on whether a
CDP call happened to grant the frame activation first, and the TV then rightly shows T-07 over the screen under
test (#2117). So `world.openTv()` and `openTvRoom` install `soundOn` (`world/sound-on.ts`), which resumes the
real context once the frame has activation, unless the app suspended it. It never fakes `state`: a context that only
reads `running` stops the clock's own resume, and the song sits at 0:00 (`tv-sound-on.spec.ts`). A spec of the TV's
own sound refusal opens it with `openTv({ sound: 'as-is' })`.

Never grant `--autoplay-policy=no-user-gesture-required` as a default: a television grants no gesture, so
proving playback with the policy relaxed proves it in an environment the product never ships into.

## Proving audio

Decoded bytes, not `currentTime`. `webkitAudioDecodedByteCount` must CLIMB while the UI claims to be playing,
sampled ~1.5s apart. That dwell is a MEASUREMENT INTERVAL, not a workaround for missing auto-waiting — decoded
bytes are a rate. The distinction is the FLAC-in-a-`<video>` defect: valid file, element "playing", zero
decoded bytes, silent room. A run that never managed to evaluate the claim must FAIL, not pass.

The fixture audio is EMITTED, not encoded — `world/audio.ts` writes 16-bit PCM WAV by hand, because a box
may have a decode-only ffmpeg and no flac/sox/lame, and a RIFF header is 44 documented bytes.

## Why selectors are centralised

`world/selectors.ts` is the one declaration of every hook a spec drives. No spec may spell a selector for
itself: a hand-written one rots in silence.

### Anchor discipline

Anchor on the contract the app owes a user (`aria-label`, `data-testid`, a vendored primitive's own
`data-slot`) rather than on styling; a presentational class is the weakest handle and is the one that rots.
Nothing verifies a selector against the source it should resolve in, so a rotted selector shows up only when a
spec opens the page and times out.

The retired-ids list at the top of `selectors.ts` warns rather than enforces. Its point is durable: a revived
name gets pointed at a class that has come BACK on another surface, so it resolves — against the wrong thing,
silently.

## Presence is a claim, so pick the right element to wait on

- A joined phone's home is Discover: `SEL.discover` is what post-join readiness waits on (`isJoined` in
  `world/actors.ts`). The old dock's `SEL.dock`, which every old page carried, went with it and `/queue`.
- `SEL.npStripTitle` names what is playing only with a song on: the Now bar's line has its avatar `.off` without
  one, and the key matches only the lit form. An idle room's absence is the contract, so a spec whose subject is
  the playing song has to queue something first.
- The same shape applies to any element that renders on one arm of a branch: a spec either asserts the arm it
  drove into or waits on a union.

The rule: wait on the element that is unconditional for the state you have actually reached, and assert
on the conditional one.

## Gestures

A synthetic `el.click()` is an UNTRUSTED event and grants no user activation, so it can neither unblock
autoplay nor resume an `AudioContext`. Use real Playwright input. For a drag, use `page.mouse` with
stepped moves — a handler reading pointer deltas needs real events.

## The fake worker

`world/workers.ts`: `startFakeWorker(world, opts)` connects over the worker protocol, claims
`fetch`/`stems`/`align` jobs and publishes real audio; `startObservingWorker` claims nothing, so a spec
can READ the params core dispatches without completing the job. It runs in-process, which buys typed
fault options instead of env strings and the assign record directly readable. By default it advertises a full
worker, `['fetch:ytdlp', 'stems', 'align']`, so the room's `canMake` and `canFetch` are both true; a spec that
wants an uploads-only box passes `capabilities: ['stems', 'align']`.

### Fault injection

Typed options: `silentInstrumental`, `silentVocals`, `skipWrite`, `noProfile`, `fail`, `slowMs`, `noVocals`,
`guideMix`. Each reaches a specific real state. Two to know: `noVocals` is a real state rather than a fault (a
worker that could not encode vocals reports none and the song stays playable), and `guideMix` is the ONLY way to
reach the ENABLED arm of the guiding-track slider.

## Behaviour suites

The redesign's flows (05 §4.3, QA-10) run in the `flow` project from `world/flow-room.ts`. Its `room` fixture boots
core with `ENCORE_FIXTURES=1`. `room.open(at, { guest, host, tv })` joins a guest phone
and a host phone and seats a TV, each on its own context, opens each at its path with `?at=<moment>`, then loads
the moment through `POST /api/dev/fixture` and waits until every socket holds it; `room.load()` loads the next one.
`expectScreen(page, 'G-06')` asserts the screen a flow diagram names: `[data-screen="<id>"]`, or today's stand-in
for an id whose screen has not switched yet. `specs/flow/harness.spec.ts` is the sample: two phones and a TV at
`?at=arrive`. `specs/flow/history-walk.spec.ts` is QA-11's history walk: Back, Forward and a stale link at each
finished moment (join, You're up → singing → after-song, End your song, leave, removed, ended).

Each flow diagram (EncoreUI-Assets `flows/NN-*.md`) is one spec, `specs/flow/NN-<flow>.spec.ts`, with one named test
per branch of the diagram, on a 390 phone. `01-join.spec.ts` is flow 01. core-fuzz runs `01-join`, `02-discover`
and `03-search` by name; `07-cheer` to `15-settings` run with the rest of the `flow` project in `nightly.yml`, and on
a pull request whose change they reach (`core-flow`).

It needs a build with the fixture door, `ENCORE_FIXTURES=1 bun run build`; on a default build the load answers 404
and the spec says so. A socket that connects after a load is sent the real room, so open the surfaces first.

The older `specs/flow/flow-NN-*.spec.ts` (flows 04-06 and 09-11) each walk one flow diagram (EncoreUI-Assets `flows/NN-*.md`), one named test per step. An action's op goes
to the real room, which has no such turn, so its test checks the op was sent, then loads the state it leads to.

Flows 09 to 11 (QA-14: setup, running the night, night phases) run their fixture tests on a 390 phone and a 1280
laptop. The admin pages have no room socket, so their tests open an admin browser of their own and sign in with the
test core's key; the pages read their own `?state=`. The steps no fixture can stand in for run on a real room, once:
A-10's worker test on a fake worker, the TV check and the sound check (09); take host, lock Skip and the host's phone
going away (`ENCORE_AWAY_AFTER_MS`, then the 1-minute grace), A-19's Release host and a dropped TV (10); and the
phase clock's prompt, its switch with no answer, a pick held for the song's end and Reduced motion (11), whose tests
steer the clock with the room's phase times. Each spec's header lists the steps it leaves out and why.
`specs/flow/admin-screens.spec.ts` opens the other Server admin screens from the links that lead to them, on a real
room: Settings' rows, Library's rows on a song a fake worker made, and Accounts' row for a guest kept with a login.
`specs/flow/tv-screens.spec.ts` does the same for a copy screen the host sets from its sheet (T-13, T-14, then
removed, T-15) and for a TV whose network drops (T-16).
`specs/flow/tv-stage-screens.spec.ts` loads the parity pairs' fixture states on the TV: a song still being made
(T-05), a skip's and a failed song's band (T-06), sound blocked until a press (T-07) and the night so far (T-11).
`specs/flow/s05-undo.spec.ts` is S-05's behaviour, on the line-edit room: Remove shows the toast with Undo; Undo inside
the window sends one `line.undo` and puts the row back on both phones; a toast left alone goes after its 5 s with
nothing sent; neither adds a history entry.

### Screen coverage

`bun scripts/screen-coverage.mjs <report.json>...` (QA-17, 05 §4.6) reads Playwright JSON reports of the `parity`
and `flow` projects. Setting `PLAYWRIGHT_JSON_OUTPUT_NAME=<file>` adds the JSON reporter to a run
(`playwright.config.ts`). For each surface it prints how many of the 107 P0 + P1 screens have a passing parity test
and a passing behaviour path, then lists the missing ones by ID. A-25 TV extras sits outside the 107, so it has its
own row, behaviour path only.

- **Parity:** the `app …` side of one of the screen's pairs passed, and no side of any pair failed.
- **Behaviour:** a test that called `expectScreen` for the screen (its `flow-screen` annotation) passed, and none
  failed.
- A flaky result fails the screen, as a failure does. A skipped one counts for nothing.

The nightly's `coverage` job runs it over the suite shards' and `parity`'s reports and writes its table to the job summary. Pull
requests don't run it.

The 107 P0 + P1 screens (111 with P2) are `tests/parity/screens.json`, generated from the pinned handoff's `docs/screens.md` with
`--screens <EncoreUI-Assets checkout>`.

### Words per screen

`bun run ui:words` (#5410) counts the words a person can see on each live phone and TV screen and prints them as
JSON, with the median overall and per surface. It's information for the lean-UI trend, never a gate.

- It runs `pairs.spec.ts` with `ENCORE_UI_WORDS=1`: each phone and TV screen's first pair with no step, app side
  only. Phones load at 320 x 640; TVs at the app's TV viewport, where 320 px means nothing.
- A word is a whitespace-separated token with a letter or digit, in a visible element larger than 1 px. Icon glyphs
  and screen-reader-only labels don't count, and neither does anything under `aria-hidden="true"`: LyricRow's and
  TurnLyric's highlight layer draws each lyric line a second time. A song's title and artist don't count either
  (DL-BLD-326): every element that shows only one carries `data-song-meta`. A line that mixes an artist with UI copy
  (TurnSong's "Artist · with Sam", a sheet's subtitle) is still counted. The count is read once it holds for 1.2 s; a screen
  whose count never held within 9 s is listed under `unsettled`. `tests/parity/words.spec.ts` covers the exclusions.
- A screen whose app side isn't built is skipped, so only live screens count. An app side that fails before it is
  measured is listed under `failed`.
- It needs a fixtures build, as the parity harness does. Extra arguments go to Playwright: `bun run ui:words --
  --workers=2`. Don't pass `--reporter`: it replaces the JSON reporter the counts are read from.

### Line editing

QA-12's cases for editing The line (G-20, H-06), from G-20-AT-06…14 and H-06-AT-05…12. Each test in
`specs/flow/line-edit*.spec.ts` names the cases it covers. Edits need the server, so the specs play in a real room,
`specs/flow/line-edit-room.ts`. Zed is on stage, paused. Yan is On deck, then Sam, Xi and Wu wait in that order.

| Cases            | From                       | What                                                                                                                                                                        |
| ---------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LINE-EDIT-01…03  | G-20-AT-06                 | A touch drag of a grip moves the row; the toast carries the TV line; Undo puts it back                                                                                      |
| LINE-EDIT-04…09  | G-20-AT-07                 | Keyboard: ↓ before Space says to press Space; Space picks up; ↓ is said; Space drops with one `line.move` and a toast; focus stays on the grip; Escape puts back with no op |
| LINE-EDIT-10, 11 | H-06-AT-10                 | Wu's row by keyboard from 4th to 2nd, with the TV line; Undo restores                                                                                                       |
| LINE-EDIT-12, 13 | H-06-AT-09                 | Your own song moved up or down: no TV line in the toast, no `notice.line` to the TV (not "to 1st": someone else's On deck row keeps 1st, proposal 14)                       |
| LINE-EDIT-14, 15 | H-06 §6                    | ⋯ › Remove from the line, with the TV line; Undo brings it back                                                                                                             |
| LINE-EDIT-16, 17 | H-07                       | ⋯ › Play next lands behind the On deck row; Undo puts it back                                                                                                               |
| LINE-EDIT-18, 19 | G-20-AT-09                 | Undo after the song changed: "Too late to undo", no button                                                                                                                  |
| LINE-EDIT-20, 21 | H-06-AT-06                 | The owner's phone is told about the removal; after Undo the row is back on both phones                                                                                      |
| LINE-EDIT-22…28  | G-20-AT-08, H-06-AT-06     | Swipe: 30 px snaps back; 60 px stays open at 88 px; Remove; past 60 % removes; a diagonal and a scroll do nothing; a full swipe on another's row has the TV line            |
| LINE-EDIT-29…32  | G-20-AT-13, 14, H-06-AT-11 | Reduced motion removes at once and runs no peek; the peek runs once per device                                                                                              |
| LINE-EDIT-33…36  | G-20-AT-12                 | Wide with a mouse: no swipe, ⋯ shows, the grip is at opacity 0 until hover or focus, 44 × 44                                                                                |
| LINE-EDIT-37…43  | G-20-AT-10, H-06-AT-07     | Locked line: "Alex's line" opens C-24; no grip or swipe on others' rows; mine swipes with Undo; Mine keeps grips; a raw `line.remove` is rejected `locked` and opens C-24   |
| LINE-EDIT-44…49  | G-20-AT-11, H-06-AT-12     | Offline: no grip; swiping others does nothing; my swipe is saved with no TV line and sent once on reconnect with its `opId`; others have no ⋯; mine has only Remove         |
| LINE-EDIT-50, 51 | H-06-AT-08                 | Host away: grips appear on others' rows without a reload; the TV gets `notice.open`                                                                                         |
| LINE-EDIT-52…58  | H-06-AT-05                 | The matrix, one per state: no host, host me, Alex host line open, Alex line locked, locked-all, people locked, offline                                                      |
| LINE-EDIT-59, 60 | H-06-AT-09, proposal 14    | The host moving Wu up: 1st with nothing playing; while a song plays, 2nd behind On deck with "On deck keeps its place" (no host bypass)                                     |

## The TV harness

Two projects prove the TV's numbers on a desktop Chromium at 960 × 540, DPR 2, by script (ENC-TVP-001). No TV
hardware is involved.

- **`tv`** (`specs/tv/`): fit, budget and paint guards, with reduced motion.
- **`tv-perf`** (`specs/tv-perf/*.perf.ts`, one worker): throttled traces. Every spec loops over `TV_RATES` (6× and
  4× CPU), and both must pass; a unit test checks every spec does.

The helpers are in `world/tv.ts`. Each returns its failures as readable lines, and each is proved against a fixture
page that passes it and one that fails it (`world/tv-fixture-page.ts`).

- **`tvQuality`** fails on `quality(page)`'s errors and clipped text, plus overflow, text outside the 48/27 px safe
  frame, text overlapping more than 8 px, and type under 20 px (24 px for a sentence: a text node of 4+ words outside
  a `data-tv-role` name, title or sign, DL-BLD-169, or a `data-tv-text="body"`). Every T- screen spec runs it on every
  state (DL-BLD-172).
- **`tv/contrast.spec.ts`** (TV-77) shoots each state with its text hidden and reports any text node whose colour,
  at the 10th percentile of the pixels under it, is under 4.5 : 1; **`tv/word-budget.spec.ts`** (DL-OWN-23, DL-OWN-24)
  fails when T-02's visible-word median is over 25 or T-04's, outside the lyrics and the cheer lane, is over 5. A
  song's title and artist (`data-song-meta`) are content, not UI copy, so neither gate counts them (DL-BLD-326).
- **`tvBudget`** fails on DOM over 800 or the screen's row; more than 4 promoted layers (CDP `LayerTree`, sampled at
  each tree change) or the row; more running animations than the row; and any animation of a property other than
  transform and opacity. Chrome's document layers (root, viewport, root scroller) are the page root and don't
  count, and neither does a scroller's container layer (`OverflowScrolling`), so an inner scroller counts once, as
  its scrolled contents. The message lists each counted layer's size and compositing reasons.
- **`tvPerf`** fails on long tasks over 50 ms, frame gaps over 50 ms, a median under 60 fps or p5 under 55, and
  Layout or style recalc inside `requestAnimationFrame`. With `forcedReflow` (T-04's AT-10 only, for now) it also
  fails on a Layout inside a script task. On failure it attaches `trace.json` and `frames.json`. Two
  rules (the ruling on #3012, `world/tv-perf-rules.ts`):
  - A gap is over 50 to the whole millisecond, so a gap of exactly 50 ms passes: three 60 Hz frames, read a hair over
    by rAF jitter.
  - A long task whose traced work (script, style, layout, paint) totals under `hostPauseWorkMs` (5 ms) is the host
    pausing the page, not the page's work. It doesn't fail, and neither does a frame gap inside it. It is reported as a
    `tv-perf host pause` annotation on the test and in the log.
- **`tvBudget`** counts a lyric row's clip-and-mirror wipe pair (`.ly-wipe` and its `.ly-fill`) as one layer and one
  running animation (TVS-28a).
- **`tvDamage`** fails on a paint outside the `[data-damage-exempt]` boxes between `ly:line` marks, an exempt box over
  its rate cap, a node painted more than once at one line change, and Layout or style recalc more than a frame from
  a line change. In this Chromium a `Paint` event's
  `layerId` is 0 and its clip is the cull rect, not the damage. So a paint is placed by the node its event names
  (the paint layer that repainted), at that node's page box after the trace. Every `Paint` event counts except the
  document's own when it wraps another. An exempt box must therefore be its own paint layer (positioned), or its
  paints name an ancestor. A style recalc whose only invalidations are running animations ("Animation") is Blink
  ticking them on a frame the rAF loop asked for, and is not counted; a Layout always is, except a time box's tick
  (`[data-damage-exempt$=time]`): its text's layout, at most once a second, with that pass's animation ticks and the
  Layout right after it (#3560). Layouts and style recalcs
  are reported on separate lines, each listing every cause. It attaches `damage.json` (px² per frame, by painted
  node). The 300 ms at each end of the trace is left out, because starting and stopping the trace restyle
  the page.
- **T-04 damage** (`specs/tv-perf/t04.perf.ts`, T-04-AT-19): `theo` for 30 s with no cheers, line swaps marked
  `ly:line` by a MutationObserver on the stack and at each wipe made on or dropped from a row, so a change of the
  lit row (a two-row line's handover, or a row's wipe ending before the next line) is a swap too (#3560), and the end
  of a line's glide is as well (#3678); a run with
  one notice in and out, which paints the TopBand in at most one frame each way; and a run sent `/soon`, whose switch
  to Get ready must paint nothing: each part of Next up that switches is drawn at 0.001 or 0.999 opacity, painted
  ahead, so the switch changes opacity values only (#3604). The one part left out is the overlay's brighten
  (`<span.overlay>`), the screen's budgeted flourish (TVS-28b), whose composited animation paints it as it starts and
  ends. AT-10 finds no forced reflow: the lyric fit and the row measure run from a `ResizeObserver`'s report, after
  layout (#3603). `frame.ts` marks each change in its callback count as an `enc:frame-users` User
  Timing mark (any build, #3785). AT-09 reads the newest one (`frameUsers`), and AT-17 watches them with a
  PerformanceObserver.
- **`paintGuards`** fails on TV-75 (a text stroke together with a text shadow) and TV-76 (a transition of `all`, or
  of anything but transform and opacity). Every T- screen and state runs it in `contain.spec.ts`'s pass, next to TV-55,
  so the two share one room per case (#4094).
- **Memory** (`specs/tv-perf/memory.perf.ts`, ENC-TVP-009, T-04-AT-12): three fixture songs back to back on one page
  (`theo`, `jo`, then `theo` again, each through the fixture door, with `reactions=30` throughout), throttled. After
  each song the JS heap after a full collection (`performance.memory`, precise) is under `memory.heapMb`, and song 3's
  is no more than `heapGrowthMb` over song 1's. Song 3 is song 1's moment, so its lyric rows, running animations and
  listeners may not exceed song 1's, and its live DOM nodes (CDP `Memory.getDOMCounters`) only by a chip in flight.
  After all three, `performance.measureUserAgentSpecificMemory()` is under `pageMb`. The spec serves `/tv` with COOP
  and COEP (`openTvRoom({ isolated: true })`) so the page is `crossOriginIsolated`. A failure attaches a heap snapshot.
- **T-04 load** (`specs/tv-perf/t04.perf.ts`, T-04-AT-11): over the 30 s trace with a notice and a cheer wave, init
  scripts count `JSON.parse` of payloads over 8 KB (0), `measureText` (at most one per line, none while a wipe runs),
  feed-driven DOM updates outside the lyric stack and the clock boxes (at most 4 in any second), and the call sites of
  `requestAnimationFrame` (one: `frame.ts`).
- **Latency** (`specs/tv-perf/latency.perf.ts`, ENC-TVP-010): a warm `/tv` reload at 6× CPU paints its first lyric row
  under `latency.firstLyricMs` from navigation. On T-07, the only screen with a control (`focus.ts`), every arrow
  press reaches the frame that paints the `:focus-visible` control in under `dpadFocusMs`, at both rates.

Each of the two has a seeded regression in its own spec: an array that keeps every lyric row fails the flat-heap
rule, and a keydown handler that blocks for 100 ms fails the D-pad rule.

The screens themselves are listed in `world/tv-screens.ts`. Each T- screen task adds its states there, and the
screen specs run every state over `tvRuns(screen)`: with and without a host, plus every crowd moment for a state that names
none.

### The budgets file and the tv-perf job

Every TV budget is one row of `core/tv-budgets.json` (ENC-TVP-012): each 04 §8 row, grouped by the leg that proves it,
and the §8.1 table under `screens`. The legs read it: `world/tv-budgets.ts` for the Playwright helpers and screen rows
(`TV_BUDGETS` and `screenBudget('T-04')`; `world/tv.ts`'s `TV_BUDGET` is its `perf` group), and `scripts/tv-bundle.mjs` for the bundle sizes and the glow atlas. A row
whose leg isn't built yet carries `pending` with its issue. `tests/unit/scripts/tv-budgets.test.ts` fails if a leg
carries its own copy of a number. A TV extra's allowance is its catalogue entry (`TV_EXTRA_DEFS`), not this file.
`.github/CODEOWNERS` names the owner for the file.

Which legs block a PR:

- **In `core-gate`** (deterministic): `tv-bundle` (sizes, atlas, phone-only denylist, and the atlas as the one
  decorative image the `/tv` CSS names, an extra's included, in `url()` or `image-set()`; the sizes count the root error page, which the client loads on every route,
  and the chunks `/tv` imports lazily, all but a TV extra's; leg 10 of `bun run gates`). Its run summary carries the
  size table and each verdict line; the sizes are recorded, not failed, until `ENCORE_BUDGETS=1` (#3143), while the
  denylist and the one-image rule always fail. Beside it is the TV denylist's result, and
  `css-baseline --css111`
  (Chrome 111, and the TV denylist over the new TV's CSS: 04 §9's list, plus TV-75's text stroke with a text shadow and
  TV-76's `transition: all`; linear or conic gradients print only). The `tv` project (each T- screen's `tvQuality`
  over the matrix, ENC-TVP-005) runs in `core-tv` (3 shards), on PRs that touch client or UI code (the `ui` filter),
  the fixture door (`lib/server/dev`, which `core-component` and `core-parity` also read), the TV specs or what tv-perf
  watches. Any other server-only PR skips it, and `core-component`, and is caught on the main push and by Probes;
  `core-gate` counts a skipped `core-tv` as passed.
- **Also in `core-gate`**: `tv-perf` (`bun run tv:perf`, the `tv-perf` project on the `ENCORE_FIXTURES=1` build). It
  runs on PRs that touch the TV, on every push to main and nightly, and keeps `tv-perf.json` (the Playwright JSON
  report) as an artifact. Like every screen budget it is skipped, and so passes, while `ENCORE_BUDGETS` is off (#3143).
- **Nightly only, never a PR**: `tv-perf-record` (`bun run tv:perf:record`, ENC-TVP-002). `per-screen.perf.ts` holds
  every T- state (T-01 to T-16) at its own fixture moment for 10 s at 6× and 4× CPU and writes its numbers: the trace
  (fps, frame gaps, long tasks, layout in rAF, forced reflows), its §8.1 row (DOM, layers, animations and frame.ts
  users from its `enc:frame-users` mark) and overdraw (`tvOverdraw`). It runs with the budgets off (the owner's ruling,
  #2148), so an over-budget number is recorded, not failed; only a real bug fails it (a state that doesn't show its
  screen, an animation of anything but transform and opacity). `memory.perf.ts` and `latency.perf.ts` run there too
  (#4229), so the heap per song, the page's memory, the first lyric and every D-pad press are written each night as
  `leg: 'memory'` and `leg: 'latency'` traces; a page that isn't `crossOriginIsolated`, a stale selector that reads 0
  rows, a lyric that never paints, or a seeded regression the gate misses still fails. The five extras' legs
  (`extras/*.perf.ts`, ENC-TVX-101 to 105) run there too: each writes a `leg: 'extra'` trace (the JS heap the extra
  adds, beside its frame timing) through `world/tv-extra-leg.ts`, and records its heap, frame and §8.1 lines instead of
  failing on them, as it records the TV's frame guard turning the extra off (D-48: 3 frames over 50 ms at 6× are
  enough; the numbers after it are base). The harness's own long frames (the heap's forced collection, tvBudget's
  layer-tree sampling) are kept out of the guard's reach (#4315). A fixture load that fails, an extra that never shows, or an animation of anything but transform and
  opacity still fails. `tv-perf-record.json` and its HTML report are kept. A second step runs `t04.perf.ts -g 'AT-19'`
  (its paint boxes assert without budgets, #4516) into `tv-perf-at19.json`, kept beside them.
- **Release branches and runs by hand, never a PR**: `core-tv-lean` (#3785), the `tv` project on
  `ENCORE_FIXTURES=1 ENCORE_TV_FIXTURES=0`. That build keeps the server's fixture door (D-32) and leaves out the TV
  client's own fixture branches (`__ENCORE_TV_FIXTURES__`: TvApp's `?state=T-07` hold and `?drift=`, stageAudio's
  `encStageAudio`), so its checks run on the TV bundle a TV loads. Run the tests with `ENCORE_TV_FIXTURES=0` too: a
  check that needs a left-out branch skips, naming it (`world/tv-branches.ts`), and `resumeStageAudio` resumes the
  context `soundOn` saw made. `core-tv-release` (05 §4.9) runs `tv-perf-record` and the full `tv-perf` project on the
  same build, so the release traces time that bundle too; T-07's legs and the `?drift=` row ("Copy out of sync") skip
  there.

After the traces, `scripts/tv-perf-report.mjs` gives the verdict. It prints each over-budget line as
`tv-perf: FAIL leg <leg> · <metric>: …` and exits 1, or 2 when there is no report. A seeded regression proves each leg
bites:

- the timing, damage and pending legs in `tests/unit/scripts/tv-perf-report.test.ts` (one helper failure line per
  metric);
- the bundle legs in `tv-bundle.test.ts` (a copy of the file with one number tightened);
- the denylist in `css-baseline.test.ts`;
- the timing helpers against their failing fixture pages in `specs/tv-perf/harness.perf.ts`;
- on a real screen, `specs/tv-perf/seeded.perf.ts`: a 60 ms busy loop every 5 s on T-04 fails `tvPerf` naming the
  long task and the screen; seeded layers fail `tvOverdraw` (TV-71, and TV-73 read one frame after each finish, so a
  layer let go late fails too) while an opaque gradient and a box an opaque child covers pass; and a per-word class
  change on the sung line and a `transition` on the progress fill each fail `tvDamage` naming the element, all at both
  rates. The report leaves both self-tests out of its numbers.

### The perf report and the PR comment

`tvPerf` and `tvDamage` leave a `tv-perf metrics` annotation on each test, pass or fail: fps, frame gaps, long tasks
and a frame-time histogram, and the five largest damage frames by layer (ENC-TVP-013). From those the report writes:

- **`tv-perf-report.html`**: self-contained, no network. Failures come first, in words. Then every trace against its
  budget with its delta, the frame-time chart, T-04's damage per frame (largest first, by layer) and the `/tv` bundle
  table, each screen's peak overdraw (`tvOverdraw`), the heap per song with song 1 → song 3's counts, and the latency
  rows. A failing memory test also attaches a heap snapshot.
- **`tv-perf-comment.md`**: a one-line summary, the failures, the memory and latency rows with their change when the
  run has them, and the fps table. The same body is the job's run summary, so the nightly record's page shows the heap,
  page memory, first lyric and slowest D-pad press without opening the artifact.

The delta is against the last nightly run on main whose `tv-perf` job passed: its kept `tv-perf.json`, read through
the Actions API. The nightly `tv-perf-record` report (`--base-artifact tv-perf-record`, #4251) takes the last night
whose `tv-perf-record` job passed and its `tv-perf-record.json`, so the record shows each number's change night to
night: the traces, song 3's heap and the page's memory, the first lyric and the slowest D-pad press. A step the wrong
way is marked **worse** and fails nothing (#2148). A PR's run can't write to the PR, so `.github/workflows/tv-perf-comment.yml` runs after CI from the
base repository. It checks out nothing and runs none of the PR's code. It finds the open PR whose head is the run's
commit, then edits its one marked comment in place, or posts it.

### The TV performance playbook

04 §11's rules, each with the test that holds it. "Not held yet" means no test fails on a violation; it is the
playbook's open work (#3510).

| Rule                | What                                                    | Held by                                                                                |
| ------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| TV-51               | the §8.1 per-screen rows                                | `tvBudget` with `screenBudget()` in every screen spec; `tv-budgets.test.ts`            |
| TV-29               | one rAF scheduler, `src/lib/tv/frame.ts`                | the ESLint rule (`surface-lint.test.ts`), `frame.test.ts`, probe `tv-one-loop.spec.ts` |
| TV-53               | no Svelte transitions on the TV                         | ESLint `encore-tv/no-transitions` and `no-restricted-imports` (`surface-lint.test.ts`) |
| TV-54, TV-72        | one glow atlas, ≤ `bundle.atlasBytes`, the one image    | `tv-bundle.mjs` (`tv-bundle.test.ts`), `glow-atlas.test.ts`, `behind.test.ts`          |
| TV-55               | `contain: layout paint` on every band                   | `specs/tv/contain.spec.ts`                                                             |
| TV-56               | no per-frame custom-property writes                     | `specs/tv-perf/no-prop-writes.perf.ts`                                                 |
| TV-57               | `content-visibility: auto` off-screen                   | `content-visibility.spec.ts` (every TV pair state; none renders a part off-screen)     |
| TV-58               | measure once, cached                                    | `specs/tv-perf/fit-cache.perf.ts`                                                      |
| TV-59               | lyrics built one line ahead, ≤ 4 rows                   | `specs/tv/t04-rules.spec.ts` (each sung row was next first, none built at its swap)    |
| TV-60               | ≤ `live.updatesPerSec` applies a second                 | `coalesce.test.ts` (unit); `specs/tv-perf/ws-burst.perf.ts`                            |
| TV-61               | deltas only                                             | `specs/tv-perf/deltas-only.perf.ts` (60 s live: no snapshot parsed, < 64 KB)           |
| TV-62               | images: the atlas is the one decorative image           | `glow-atlas.test.ts`                                                                   |
| TV-63               | subset fonts, `optional`, all three preloaded (header)  | `fonts.test.ts` (DS-19, DL-BLD-41), `font-preload-header.test.ts`                      |
| TV-21, TV-68, TV-70 | one line animation, no work per word, no blur on lyrics | `c11-engine.spec.ts`, `tv-parts.spec.ts` (component)                                   |
| TV-73               | no lingering layer                                      | `c11-engine.spec.ts`, `tvOverdraw`                                                     |
| TV-74               | no damage between lines                                 | `tvDamage`                                                                             |
| TV-71               | ≤ 2 screens of layers, large layers opaque              | `tvOverdraw` (every T- state in `per-screen.perf.ts`; `seeded.perf.ts` bites)          |
| TV-69               | progress: one animation per segment                     | `specs/tv/t04-rules.spec.ts` (a re-make per resume or seek; paused, one still scaleX)  |
| TV-72               | static backdrop: no layer, no repaint mid-song          | `specs/tv-perf/backdrop.perf.ts`; its one image and no gradient are `tv-bundle.mjs`'s  |

### Profiling a trace locally

To read a CI trace in Chrome DevTools:

1. Build and start a fixture core: `cd core && ENCORE_FIXTURES=1 bun run build`, then
   `ENCORE_FIXTURES=1 bun run start`.
2. Open `/tv?ui=next&at=theo` in Chrome. In DevTools' device toolbar set 960 × 540 and DPR 2. In Performance, set
   CPU to 6× slowdown (then 4×, the other rate).
3. Record 30 s mid-song. Read frames in the Frames track (median and the gaps over 50 ms) and long tasks in Main
   (red-cornered tasks). Read layers in the Layers panel (no more than the screen's row) and memory with Memory →
   Heap snapshot, one per song.
4. To open CI's own trace, load the failing test's `trace-<state>-<rate>x.json` from the `tv-perf` artifact into the
   Performance panel.

Check your median fps against the report's `T-04 theo` row at the same rate.

### TV extras: their traces and graduation

Every extra with a render path in `src/lib/tv/extras-load.ts` has its own trace, `specs/tv-perf/extras/<key>.perf.ts`
(ENC-TVX-004, TV-67, QA-21). It opens the TV with `extras=<key>`, runs at both `TV_RATES`, and runs on every screen
04 §8.1 lists the extra for (`extrasOn` in `tv-budgets.json`), against the screen's row plus the extra's
`TvExtraDef.budget`. `tests/unit/playwright/tv-extras-perf.test.ts` fails on a missing one and names it. It also
checks that no trace can relax a base budget: the helpers' options only add an extra's allowance, and the base trace
(`t04.perf.ts`) stays. A listed extra with no render path is exempt by name in that test until the PR that adds its
render path, which must add its trace too.

An extra **graduates** (on by default) in a PR that adds `{ default: true }` to its row in `server/tv-extras.ts` and
changes nothing else. The `extras-graduation` job, in `core-gate` on PRs that touch the catalogue, runs
`scripts/extras-graduation.mjs`. It refuses the PR unless the extra's trace passed at 6× and 4× on each of the last 3
nightly runs on main that kept a `tv-perf` artifact, and names the run, the rate and the failing metric when one
didn't. It loads the PR's catalogue, and fails when the extras that are on aren't exactly the rows that say
`default: true` (a default turned on in the shared row helper, say). It fails closed when it can't load the catalogue
or read the runs. `tests/unit/scripts/extras-graduation.test.ts` seeds each failure.

On a busy shared host the timing helpers can catch someone else's load. If a long task shows up on the idle fixture,
check `uptime` before reading it as a regression.

## Fuzzing the room

`specs/flow/fuzz.spec.ts` is a seeded-PRNG loop, not a scenario: it re-evaluates six invariants after
EVERY input, because the real defects lived in the ADJACENCY of inputs no curated sequence covers. One
long test per seed, deliberately — a `test()` per input would reboot a core per input and destroy that adjacency.

Which seeds run: `FUZZ_SEED` replays that one seed, input for input. Without it, the run replays every seed in
`specs/flow/fuzz-seeds.ts` (seeds that once broke an invariant; `open: true` rows are known bugs held by
`test.fail` for the named invariant only), so a CI run is the same run every time. `FUZZ_RANDOM=1` draws a fresh
seed, which is what the nightly job does. The seed is printed at the start, in the summary and in every
violation, as a replay line to paste into `fuzz-seeds.ts`. `FUZZ_INPUTS` sets the length. The catalogue is
sorted by id before anything picks from it, because `/api/library` ordering varies and two runs of one seed
otherwise diverge on which song.

### The fuzz invariants

|     | Holds that                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------- |
| I1  | `currentTime` is monotonic within a song; it may fall only across a seek, restart or entry change    |
| I2  | exactly one queue entry is `playing` — not zero while the TV renders a song, not two                 |
| I3  | the TV's RENDERED now-playing equals the SERVER's `currentEntryId`, read off the server's own socket |
| I4  | the lyrics active index is consistent with `currentTime` — the active line's window contains it      |
| I5  | no entry is both `playing` and waiting, and the phones' rendered rotation agrees with the server     |
| I6  | decoded bytes CLIMB whenever the UI claims to be playing                                             |

I2/I3/I5 are cross-surface and therefore asynchronous by design, so they are retried against FRESH
snapshots until they hold or the budget expires; I1/I4/I6 are single-surface and read once. Do not make
them all polls (that hides real violations) or all single reads (that manufactures false ones).

I6 cannot be dropped or weakened, and a run that never evaluated it FAILS rather than passing quietly.

### Known gaps in the driver

- The fuzz driver clamps `key` to ±9 where the server clamps to ±7 (`MAX_KEY_SHIFT`).
- `guide` inputs are a server-side no-op unless `guideMixRef` exists, and the default fake worker publishes no
  guide mix — so they never reach the enabled arm. `guideMix: true` is the lever.

### Count rotation rows on /line

Discover (`/`) and Search render no line rows; the rotation is G-20's `/line`. A phone left on Discover or in search
reads ZERO rows while the server's waiting set grows, which manufactures a false I5 or a presence check that
can never pass. The fuzz driver returns each phone to `/line` after an add (`restOnLine`) for this reason. The
line's Everyone view hides a phone's own later-round turns, so I5 holds the rows to at most the server's waiting
count, and never zero while something waits.

## Load sensitivity

The audio specs are the load-sensitive ones: `p3-key-shift` can fail when run after `p2-guiding-track` in the same
browser or at `--workers=3`, with `analyser tap: {"ok":false, "why":"no-gain"}` — the pitch graph not finishing
its build. Run the audio partition at `--workers=1`, and treat a `no-gain` failure as unattributed rather than as
a product claim until that is understood.

The demo songs last 8 s. A spec that checks a lot while one song is current pauses the room first, or on a slow
runner the song ends by itself and the next step acts on the wrong song. A spec that skips on a phone whose strip
just changed waits out `SETTLE_MS` (`$lib/transport-target`) first, because the phone drops that tap on purpose
(one skip per tap).

Concurrent runs must not share `outputDir` (`tests/playwright/.artifacts`): Playwright WIPES it at startup, so
two runs corrupt each other's traces. Pass `--output=` when running alongside something else.

## The demo library

`world/seed.ts` owns the demo fixture: four filenames, their tone, and the writer that puts them under
`MEDIA_DIR/library` as real 8-second WAV tones (by way of `world/audio.ts`). The `world` fixture calls it
before core boots, because indexing the library is a boot pass and a file written afterwards is not in it. Core
reads a duration with ffmpeg before indexing a library file and **skips** any file it cannot measure, because a
track indexed at `durationSec: 0` is one the wait estimate reports as instant.

**FOUR is a ceiling on what this suite can observe, not just a count.** Artist and tag facets sit outside it
and are proved in the unit suite instead: `trackNameFromFile` reads an artist only off the `Artist - Title.ext`
form, and every fixture filename is kebab-case, so there is no artist and no tag to find.

The filename is the only metadata a library track has — `trackNameFromFile` splits `Artist - Title.ext`
on a spaced hyphen and treats anything else as all-title. The fixture keeps kebab-case names so specs can
match a stable substring (`sourceRef.includes('sweet-caroline')`) — but pass `awaitDemoTrack` a bare
token, not a hyphenated one, for the FTS5 reason above.

`/harness` and `/harness/phone` are opt-in, behind `ENCORE_DEV_HARNESS=1` (`src/lib/server/dev-harness.ts`):
they are unauthenticated pages that mint queue commands, so they are a tool you ask for rather than a surface
that is simply there.

### Fixture moments (D-32)

`POST /api/dev/fixture { at, state?, overrides? }` and `?at=<moment>&state=<names>&<override>=<value>` on any page load
a party.js moment from `tests/fixtures/party/` into an in-memory room and send its snapshot to every socket. The
names it accepts are in `src/lib/server/dev/fixture-registry.ts`; anything else is `400 bad_request`. It needs three
things: a build made with `ENCORE_FIXTURES=1 bun run build` (or `vite dev`), `ENCORE_FIXTURES=1` when the server
runs, and a loopback caller using a loopback host name (`localhost`, `127.x`, `[::1]`). Otherwise the endpoint
answers 404, or 403 from another address or host name. The default build doesn't contain it, and CI fails if
`build/` holds `/api/dev/` or `handleFixture`.

`POST /api/dev/hold-end {}` (#5184), behind the same three, holds the night's end back from the calling phone's
session: its sockets get no `room.ended` and no `ended` in a snapshot or replay until that session's next API write
(any method but GET or HEAD), which then reaches its route as usual. That's how `you.spec.ts` taps Leave on a phone
that missed the close, so the route answers 410 `room_ended` (#5014). The probe sets `coreEnv: { ENCORE_FIXTURES: '1' }`.

While a room is served, its joined phone's library reads are the prototype's (#3020, `dev/fixture-library.ts`): G-05's
shelves (`/api/room/shelves`, the route's own order with the room's crate leading), G-07's See all
(`/api/room/shelves/<id>`), G-06's search and G-11's surprise answer from `tests/fixtures/party/library.json`
(every party.js song with its state at each moment, made by the same script) and client/app.js's online hits and
client/data.js's lists. Its room has the prototype's screens: the living room TV in sync and the kitchen tablet 0.8 s
behind on the Up next board.

Each socket hears the moment as its channel reads it: a phone the `RoomSnapshot`, a TV the `TvSnapshot` the hub builds
from it (`app.outbox.publishFixture`, `ws/room.ts`). `/tv?at=...` paints that `TvSnapshot` first, with the fixture's
epoch and rev. The real room's next delta makes every socket resync, and each is sent the loaded fixture again,
so a phone and a T- screen stay on it. Only a socket in the served room is; a build without the door sends the real room. T-01's states are `T-01/joined` (Theo comes in, the newest here;
where he is here already, the moment's newest, and each repeat a guest), `T-01/waiting` (the box still starting,
scene `waiting`), `T-01/expired` (a new code, REED17, with the prototype's FERN17 as the expired `previousCode`) and
`T-01/full` (the room at its cap). Joined and expired are changes the TV sees while T-01 is up, so a spec loads `T-01`
first; `people=7` is theo's room the moment before Sam, its newest, came in.
T-11's is `T-11`: the night so far was just asked for between songs (started, nothing on stage), so the scene is
`so-far` for the server's 10 s over the moment's own recap (at `doors`, nothing sung yet).
T-15's is the `screen=removed|too-many` override: this screen shut out, whatever the scene; removed by the host, else
Sam; or too many, over the prototype's cap of 3 whatever `ENCORE_MAX_SCREENS` is. A too-many screen closes its socket
once told, so a spec that needs another state after it opens a new page.
TV extras take `extras=<key,key>|all|none` (D-48), the map the fixture's TV gets, never the box's switches. A fixture
room keeps its own settings, so `behind=beat|one|viz` sets its Behind the lyrics (D-44): with
`extras=beat-visualizer&behind=viz`, T-04's band is the live canvas (`specs/tv/beat-visualizer.spec.ts`, and its
traces in `specs/tv-perf/extras/beat-visualizer.perf.ts`, base + the extra's `TvExtraDef.budget`). Both overrides are
read by the fixture door only (`ENCORE_FIXTURES=1`, loopback).
T-08's is `T-08`: a test sound waiting for its answer, nothing on stage, so the scene is `test`.
T-06's are `T-06/skipped` and `T-06/failed`: T-02 just after a skip by someone here, or a song that couldn't play
(party.js's failing turn, as T-05's, which keeps its place in the line as `picking`, D-11), with that band's notice
sent to the TV for its 5 s from the load. The skip and
the TV's paused frames (`T-04/paused`, `T-06/paused`) name tv.js `actor('sam')`: Sam when he is here, else the newest
person here who isn't on stage or next; the phone's `paused` keeps Alex. At a moment with nobody on stage (`late`),
those paused frames borrow Theo's Mr Brightside, as tv.js does.
T-09's are `T-09/warmup`, `T-09/peak` and `T-09/late`: the room just changed to that phase between songs (started,
nothing on stage), so the scene is `phase` for the server's 8 s from the load.
T-10's are `T-10` and `T-10/long`: a crate was just featured between songs (Belters, or a 24-character name), with
party.js's first 3 Belters songs at every moment and picked by Alex when Alex is here, so the scene is `featured` for
the server's 10 s.
T-12's are `T-12` (the night ended at the load, so the reel starts then), `T-12/end` (ten minutes ago, on its last card)
and `T-12/private` (at `finale`, Priya opted out of being named). The override `card=k` (1 to 6) ends the night
k − 1 cards and half a second before the load, so the reel shows card k.
T-03's are `T-03`, `T-03/duet`, `T-03/room` and `T-03/last`: a turn on stage in its intro, whose countdown ends 5 s
from the load (FRONTEND.md "T-03 Singer intro" names whose turn each one is).
While any room is served, a joined phone's `GET /api/me/playlists`, `/api/me/playlists/{id}`, `/api/room/crates` and
`/api/room/crates/{id}` answer the prototype's three playlists and the host's four crates (`dev/fixture-lists.ts`,
#3021), each song in its state at that moment and the crate whose phase is the room's featured, from a loopback caller
only; an unknown id is 404, and a room that holds loads leaves them to the routes' hold. Every write goes to the real
routes. The songs and crates are `tests/fixtures/party/lists/catalogue.json`, which `scripts/fixtures-from-party.mjs` writes.
The `savefail=1` override (C-02 §2) makes every `PUT /api/room/settings` a retryable `500 internal` while that room is
served, so a Room settings page shows Couldn't save; loading another room ends it.
While any room is served, a joined phone's `GET /api/me/nights` and `/api/me/nights/{id}` answer the prototype's three
kept nights (`dev/fixture-nights.ts`, G-33 and G-34; an unknown id is 404), and `/api/me/nights/tonight` the served
room's own recap and `me`'s songs, oldest first, from a loopback caller only; a room that holds loads leaves them to
the route's hold. `keep` and every write go to the real routes.
C-10's Only you is `people-empty` (this phone alone in the room). G-20's Mine is `mine-seed` with `/line?view=mine`:
after this phone's first pick (Valerie, when it has none, as at `arrive`) come Total Eclipse of the Heart and
Superstition in later rounds, with no place and the server's minutes (D-25), and Zombie (couldn't be got ready), as
the prototype's `#now/songs` seeds them. Their parity pairs use them (#2840). Three states open UI on
load in a fixture build and leave the room as it is: `take-host` (C-22's Take host? over the page; with `host=alex`,
someone else is host), `join-colour` (G-01's colour view, named Sam) and `confirm-endsong` (G-24's End song confirm,
with `singing`).
While a room is served, `GET /api/join/{its code}` answers that room's preview (`dev/fixture-join.ts`, G-01): its
name, who is here and who is singing, not counting the prototype's own phone (Sam), for a loopback caller only.
`join-full` (S-11) makes that preview say full and `POST /api/join` a `409 room_full` with the cap. The parity pairs
open `/join…` routes with no joined phone, since AR-31 sends a joined one home.

Never run a fixtures build behind a reverse proxy or with `ADDRESS_HEADER` set: there every caller can look like
loopback, so anyone on the network could load a fixture.
