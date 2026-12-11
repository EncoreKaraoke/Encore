# UI tenets

The owner's brief for Encore's UI: **fun to use, easy to understand, and most of all fast.** The seven tenets below
turn that into rules a UI change can be held to. They are in priority order: when two conflict, the higher one wins.

Each tenet has a rule, what it means on the phone and on the TV, the tradeoff it makes ("we choose X over Y"),
and the checks a reviewer runs. The checks that a PR answers line by line are in
[`UI-CHECKLIST.md`](UI-CHECKLIST.md); the visual rules (contrast, spacing, type) are in
[`UI-DESIGN.md`](UI-DESIGN.md).

**Where they apply.** Every screen is on the redesign: the phone's `(client)` and `(moment)` route groups, `/admin`
and `/tv` ([`FRONTEND.md`](FRONTEND.md#the-new-ui-at-a-glance)). Sizes, colours and timings are tokens from
`core/design/tokens/tokens.json` (`bun run tokens` builds `src/lib/design/`). The checks below run in `bun run gates`
(`gate:measured` holds the speed and layout CLAIMs) and in CI's `core-parity` and `core-component` jobs
([`E2E.md`](E2E.md#gates)).

**About the numbers.** Every "today" figure was measured on `main` at `91865dfe` in headless Chromium on
localhost. Read them as floors, not as what a phone does on Wi-Fi. A target marked **unmeasured** has no number yet,
and a target marked **calibrate** must be measured on `main` before anything fails on it.

## 1. A tap answers in the next frame

**Rule.** Whatever you tap changes on screen at once, before the server has replied.

- **Phone:** the + turns into "queued", the tab lights, the key steps. The server confirms afterwards; if it
  refuses, the change rolls back with one line saying why ([`FRONTEND.md`](FRONTEND.md): an optimistic value may
  not move on a drop).
- **TV:** there is nothing to tap. A phone's tap shows up on the TV in under 100 ms (an add appears as "Up next"
  in 46 ms today).
- **We choose** showing it now and rolling back on the rare refusal **over** waiting for the server to agree.
- **Checks:**
  - Tap to first visible change is at most **100 ms**, at CPU 1× and 4×. Today + to "queued" is 40 ms (31–82),
    33 ms at 4×; a tab switch is 68–71 ms.
  - No control looks live while doing nothing. A tap that can't act says so in place, never a dead tap.

## 2. The room never waits on the software

**Rule.** Every moment on the night has a time budget ([the table below](#speed-budget)). The only waits allowed
are the ones that carry the room, and each of those is ruled: a deliberate, named pause.

- **Phone:** opening the app, joining, searching and adding a song all fit their budgets on a mid-range phone. A
  wait that usually ends in under 300 ms shows **nothing**: no spinner, no skeleton. A longer one shows a
  placeholder shaped like what is coming. A wait past 3 s says in words what is happening (3 s before S-01's
  "Reconnecting…" banner).
- **TV:** audio starts under the "Now singing" card within 300 ms, so there is no dead air. The lyrics reel holds
  60 fps during a song on the TV the room actually uses.
- **We choose** fewer bytes and fewer round trips **over** richer payloads (`queue:sync` went from 810 KB to 28 KB
  for this). We also choose a deliberate moment (the next turn's Now singing intro) **over** a faster cut that leaves the room
  unsure whose turn it is.
- **Checks:**
  - Each moment the PR touches stays inside its row of the speed budget. A regression is the branch's median
    above `main`'s maximum, the rule of [checklist item 9](UI-CHECKLIST.md#motion-checks).
  - **No indicator flashes:** a spinner or skeleton is either never painted or stays on screen for at least
    300 ms. The pattern already exists: `LOOKING_GRACE_MS = 300` in `core/src/lib/client/search/Search.svelte`.
  - Every deliberate timer on a budget moment is listed in the [deliberate waits](#deliberate-waits) with its
    reason. A new one needs the owner's ruling.

## 3. Nothing moves that you didn't move

**Rule.** The screen holds still under your thumb and your eyes. Motion only explains a change, and it never
delays the content.

- **Phone:** the Now bar stays one height. The line holds still when your song starts. A card arriving from another
  phone settles in and never shoves the row you were about to tap.
- **TV:** the lyrics never jump. The "Now singing" card fades in and out over the stage. Nothing new draws over a
  word.
- **We choose** a short, plain fade or settle **over** a showy transition, and a cut **over** any motion that adds
  a wait.
- **Checks:**
  - **CLS 0** on every state change, at 390×844 and 320×568 (checklist items 5 and 9, `gate:measured` CLAIM 11, and the
    `room-areas-cls` and `slider-cls` probes).
    A layout-shift waiver is judged by its cause, not its count.
  - Durations are tokens only (checklist item 3): the `--enc-motion-duration-*` set in
    `core/design/tokens/tokens.json` (`tap` 180, `ui` 320 and `sheet` 420 ms on a control's path; `bloom`, `cheer`,
    `flicker` and `hum` are the room's moments, never between a tap and its answer). The old UI's 120 / 250 / 400 ms
    ladder went with it. Its 400 ms cap stays as CLAIM 14 (`MOTION_MAX_MS` in
    `core/tests/playwright/specs/gate/speed-measure.ts`): an animation past it on a phone moment the gate drives
    fails, bar loops and the two named exceptions (DS-21). **No content is held invisible for longer than
    `--enc-motion-duration-ui` (320 ms),** with one exception: the Room list (#3518, `RoomAreas`) holds its groups'
    place from the first paint and keeps them hidden until the first room update arrives, so nothing seen moves.
    The next turn's intro is the one ruled wait on a control's path.
  - Only `transform` and `opacity` animate, and reduced motion cuts (checklist items 4 to 6).

## 4. One glance, one next step

**Rule.** Each screen has one obvious thing to do next, in guest words, readable in one glance on the smallest
phone.

- **Phone:** at 320×568 the next action (Sing, your On deck controls, Try again) sits above the fold and above the
  Now bar without scrolling, or the page brings it to you. There is one accent-filled primary action per screen
  ([`UI-DESIGN.md`](UI-DESIGN.md) §4). No menus a guest doesn't need, no jargon, no explainer paragraphs.
- **TV:** it is always obvious whose turn it is and what is next. During a song the TV shows only the singer, the
  song, who is next and how to join.
- **We choose** removing a step **over** explaining it, and automatic **over** configurable.
- **Checks:**
  - At 320×568 the primary action's box lies between the header and the Now bar's top edge. There is no horizontal
    overflow (`scrollWidth ≤ clientWidth`). Ruled copy is never ellipsised: it wraps to two lines at most, with
    no orphaned last word.
  - At most **25 words** above the fold on any guest screen, not counting song titles and names (**calibrate**).
    Labels follow [`UI-DESIGN.md`](UI-DESIGN.md) §5.

## 5. Every screen tells the same truth

**Rule.** The TV and every phone say the same true thing, and every bad moment offers the next move.

- **Phone:** a status says only what has really happened ("Making karaoke" once making has started). A failure
  has Try again or Pick another, never a dead end. A lost link says it is reconnecting and doesn't throw you out.
- **TV:** it doesn't announce a turn nobody can hear. A second TV says "The TV is reconnecting...". When a song
  fails, the TV says whose song it was and moves on within 8 s.
- **We choose** a plain, slightly later truth ("Taking longer than usual") **over** a confident guess that might
  be wrong.
- **Checks:**
  - A live screen equals a reloaded one.
  - Screens disagree for at most **1 s**. The phone's "You're up" and the TV's "Now singing" land within **1.5 s**
    of each other (34 ms apart today).
  - Every failure state renders a next action (the `p21-no-dead-ends` probe).

## 6. The TV is a stage you read from the couch

**Rule.** Big, plain, few. The TV is for the room, not for the software.

- **TV:** big words under a moving ball, readable from across the room. Plain ASCII only. No setup text, no source
  labels and no key names during a song. One copy of each fact on screen.
- **Phone:** this tenet doesn't apply, except that a phone opening `/tv` gets a muted copy, never a second stage.
- **We choose** fewer, bigger things **over** completeness. The host's information goes to Settings or the
  empty-room screens.
- **Checks:**
  - At the set's 960×540, no TV text is under **20 px** and no sentence under **24 px** (04 TV-06; `gate:measured`
    CLAIM 5, `measured-tv-type`, the empty room and a song). The current lyric line is 48 px.
  - Text and controls stay inside **48 px left/right and 27 px top/bottom** at 960×540 for overscan (04 TV-05;
    `gate:measured` CLAIM 15, `measured-tv-safe-area`, the empty room and a song; the `tv` project's `tvQuality`
    holds every other state).
  - The plain-ASCII guard (`core/tests/unit/lib/tv/stage-words.test.ts`) covers every string the TV can render.
  - Rule of thumb for distance: text about 1/200 of the viewing distance tall, so about 15 mm at 3 m. 27 px is
    about 13 mm on a 43" 1080p set and 17 mm on a 55". **Small TVs are at the edge**, so the floor must not go
    lower.

## 7. Fun belongs to the room, not the chrome

**Rule.** Delight lives in the moments that matter on the night: the singer's turn and the room cheering them on.
It never costs a frame, a word or a wait.

- **Phone:** one tap to cheer, and a buzz and "You're up" when it is your turn. Otherwise the phone stays quiet.
- **TV:** the "Now singing" moment, and cheers floating up behind the lyrics.
- **We choose** delight in motion that carries meaning **over** decoration, and a switch the host can turn off
  ("Reactions on TV") **over** something always on.
- **Checks:**
  - Every new animation's PR says what it tells the room. If the answer is "nothing", it is cut.
  - A fun feature never fails tenets 1 to 6. Its rows pass checklist item 11 (overlap 0, blank 0 at 6× throttle),
    and its frames never cover a lyric.

**What fun means here.** Karaoke is fun when the room is loud for the singer and the singer feels the moment is
theirs. The software is fun when it disappears into that: the TV shows the room's energy and the phone gets out of
the way. Fun is not badges, confetti or scores (scoring is a non-goal). It must never cost speed (no delight adds a
wait on a control's path; the next turn's intro is the one ruled exception), clarity (nothing covers a lyric or adds
words to a guest screen, and loud things can be switched off) or stillness (delight moves on the TV stage, never
under a guest's thumb).

## Speed budget

Each target is for **the slowest phone people bring**, which the measurement approximates as headless Chromium at
CPU 4× on localhost. Wi-Fi adds a round trip that is not measured here. "Today" is `main` at `91865dfe`, median
(min–max) in ms.

**Which rows are gated.** `gate:measured` (`core/tests/playwright/specs/gate/measured-speed-*.spec.ts`) holds the
best of 5 reps at **CPU 1×** for the rows below marked **gated**: open `/join` cold and open the QR (1000 ms, their target, but
held at 1×: the target is set at 4×, so a green CLAIM 9 does not mean the 4× target is met), a
joined phone opening `/` to the Sing door (500 ms), TV `/tv` cold (1000 ms) (CLAIM 9), and tap Add (+)
(CLAIM 10, ≤ 100 ms, with On deck's key on `/turn` and the line's Try again). The redesign moved these (ENC-QA-032,
#2046), and the Now bar holds CLAIM 3 ([E2E.md](E2E.md#speed-gate)). The **4× column is reported, never gated**:
printed in the gate output and attached to the run, and checked on a quiet machine or by the reviewer's A/B run,
because a throttled page on a shared, loaded box swings 2–3× between runs. The CSS and JS each route ships is gated too
(CLAIM 13, gzipped; `/` 23.5 + 160.8 KB on Dec 5, budgets in
`measured-speed-load.spec.ts`); a PR that shrinks a route lowers its budget in the same PR. `/tv`'s bytes are
`tv-budgets.json`'s `bundle` row instead (`scripts/tv-bundle.mjs`, which counts the root error page and the lazy chunks
`/tv` loads). The root `+error.svelte` loads on every route, so it imports neither the phone copy catalogue nor the
Button (its strings are `copy/en-error.ts`, its action `error-action.ts`). The server resolves
routes, so the client ships no manifest of every page and a new page adds nothing to the others (#1364). The toaster's code and styles load with the first toast, through `$lib/ui/toast`, which saved about
8.7 KB of JS and 2.6 KB of CSS on each phone tab. Every other row is reported by the PR that touches it, measured on `main` and on the branch.
The rows that name `/queue` or the dock were measured on the old UI, which the room switch deleted (#3096); they
stand until a PR re-measures them on `/line` and the Now bar.

| Moment                                              | Target                                    | Today (1×)       | Today (4×)    | Notes                                                                      |
| --------------------------------------------------- | ----------------------------------------- | ---------------- | ------------- | -------------------------------------------------------------------------- |
| Open the QR's URL (`/join/CODE`) → name field ready | ≤ 1000 ms at 4×                           | 205 (170–245)    | 673 (646–797) | CLS 0. **Gated** at 1× to 1000 ms; 4× reported                              |
| Open `/join` cold → code box ready                  | ≤ 1000 ms at 4×                           | 176 (160–448)    | 684 (608–708) | **Gated** at 1× to 1000 ms; 4× reported                                     |
| A joined phone opens `/` → Sing door ready          | ≤ 500 ms                                  | 127 (84–154)     | –             | **Gated**                                                                  |
| TV `/tv` cold → room code and QR                    | ≤ 1000 ms                                 | 112 (100–160)    | –             | **Gated**. LCP 784 ms is the attract phrase's ruled 600 ms fade            |
| Join: tap Start singing → Sing box ready            | ≤ 300 ms                                  | 136 (105–149)    | –             | dock at 162 ms                                                             |
| Kept phone: tap Start singing → Sing box ready      | ≤ 300 ms                                  | 263–297          | –             | `probe/keep-me`, timed from the test process at load ~70; one tap, no name |
| Search: last keystroke → first library result       | ≤ 300 ms                                  | 205 (175–259)    | 275 (214–279) | 150 ms of that is `SearchField`'s debounce                                 |
| Search: default sources (catalog and YouTube)       | ≤ 1000 ms on real Wi-Fi                   | **unmeasured**   | –             | 188 (179–277) with the resolvers stubbed; real network unmeasured          |
| Tap Add (+) → button reads "queued"                 | ≤ 100 ms                                  | 40 (31–82)       | 33            | optimistic. **Gated** at 1×; 4× reported                                   |
| Tap Sing → row on your own `/queue`                 | ≤ 300 ms                                  | 114 (109–148)    | 196           |                                                                            |
| Tap Sing → TV "Up next"                             | ≤ 250 ms                                  | 46               | 37            |                                                                            |
| Tap Sing → row on another phone's `/queue`          | ≤ 250 ms                                  | 134              | 119           | in the DOM at about 11 ms; about 120 ms is the row-hold animation          |
| Skip → next singer's strip                          | ≤ 100 ms                                  | 33               | –             |                                                                            |
| Skip → TV "Now singing" card visible                | ≤ 300 ms                                  | 137              | –             | fully opaque at 454 ms, the card's ruled 400 ms fade                       |
| TV starts the song → "You're up" on its phone       | ≤ 300 ms, and within 1.5 s of the TV card | 43 (26–82)       | –             | from the TV's start since #1078: timed from the skip, the phone ran ahead  |
| Skip → new song's audio running                     | ≤ 300 ms                                  | 43 (26–83)       | –             | `<audio>` element state only; WebAudio audibility is not proven            |
| Skip → lyrics back                                  | the next turn's intro (#5260)             | **unmeasured**   | –             | the 2.5 s hold went with #5305; ceremony, not lag                          |
| Natural song end → next card                        | ≤ 300 ms after the last line              | **unmeasured**   |               | only skips were measured                                                   |
| Link lost → S-01's "Reconnecting…"                  | 3 s (ruled)                               | **unmeasured**   |               | `SHOW_AFTER_MS` in `core/src/lib/party/connection-banner.svelte.ts`        |
| Lyrics reel frame rate on a real TV                 | 60 fps, 0 dropped in a 10 s window        | **unmeasured**   |               | headless with no GPU drops 0–81 frames per 2.6 s, so it cannot answer this |
| Any row, on a real phone on Wi-Fi                   | the same targets                          | **unmeasured**   |               |                                                                            |

### Deliberate waits

The timers that sit on a budget moment today. Adding one, or lengthening one, needs the owner's ruling and a line
here. Paths are under `core/src/`. The new TV's attract (T-01) and Now singing intro (T-03) draw without a fade, so
the old TV's two fade rows went with it (ENC-TVC-090).

| Wait                                    | Length                 | Where                                                           | Status                                                   |
| --------------------------------------- | ---------------------- | --------------------------------------------------------------- | -------------------------------------------------------- |
| Handoff: skip → lyrics back             | none (#5260)           | the next turn's intro, `beginIntro` in `server/realtime/player` | ruled: the setting went; the intro tells the room        |
| Try again acknowledgement               | 1.5 s hold             | `RETRY_ACK_MS` in `lib/components/enc/line-row/LineRow.svelte`  | ruled: Try again answers at once with "Trying again…"    |
| Link lost → S-01's "Reconnecting…"      | 3 s                    | `SHOW_AFTER_MS` in `lib/party/connection-banner.svelte.ts`      | ruled                                                    |
| Pending indicator grace                 | 300 ms                 | `LOOKING_GRACE_MS` in `lib/client/search/Search.svelte`         | the pattern tenet 2 asks every indicator to follow       |
| Search field debounce after a keystroke | 150 ms                 | `DEBOUNCE_MS` in `lib/components/enc/search/SearchField.svelte` | **not yet ruled**: about 75% of keystroke → result today |
