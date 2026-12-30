# Frontend constraints

The rules a change to the phone or television UI has to respect, and what breaks when it does not.
Kept here so the components stay readable; each rule names the files it governs and the guard that
enforces it.

## The new UI at a glance

Every phone, admin and TV screen now runs on the redesign (the Spotlight design system), live for everyone; the
preview gate went in #3508, one step of ENC-CLN-001 (#2177).

- **Routes.** `src/routes/(client)/` is the joined phone (Discover at `/`, `/search`, `/browse`, `/crates`,
  `/line`, `/now`, `/song`, `/playlists`, `/you`, `/room` and the rest); `src/routes/(moment)/` is the full-screen
  moments (`/join`, `/turn`, `/ended`, `/removed`); `src/routes/admin/` is the host's admin; `src/routes/tv/` is the
  TV. Their code lives in `src/lib/client/`, `src/lib/admin/`, `src/lib/tv/`, with shared parts in
  `src/lib/components/enc/` and the party client in `src/lib/party/`. See Route groups below.
- **Tokens.** `core/design/tokens/tokens.json` is the one source. `bun run tokens` (`design/tokens/build.mjs`)
  writes `src/lib/design/tokens.css` (the `--enc-*` properties), `theme.css` (the Tailwind `@theme` names and
  the shadcn aliases on `:root`) and `tokens.ts`; `design/tokens/check.mjs` checks they agree. Never edit the outputs.
  `core/design/tokens/README.md` is the how-to.
- **Copy.** Every word a user reads comes from `src/lib/copy/` (`en.ts`, `en-admin.ts`, `en-tv.ts`). The
  `encore/no-literal-ui-strings` lint rule (AR-36, `config/eslint-surfaces.mjs`) fails a literal in a client,
  admin, TV or `components/enc` `.svelte` file; `TvIcon.svelte` alone is exempt.
- **Gates.** `bun run check:fast`, `bun run typecheck:tests`, `bun run deadcode` and the unit suite before every
  push; `bun run gates` is the full 11-leg run (unit, worker tests, worker lint and types, typecheck, lint, format,
  deadcode, build, the Chrome 111 CSS report, the `/tv` bundle budgets, `gate:measured`). Lint also holds the surface import rule (AR-06), the button set (C8) and the TV's one
  frame clock (TV-29). CI runs `core-gate`, `worker-gate`, `core-parity` (prototype parity) and `core-component`
  (the `/components/enc` gallery under axe) on every PR; docs/E2E.md has the projects.

## Styling and the design system

`src/app.css` is the Tailwind v4 entry. It imports the design system's `src/lib/design/*.css` (the `--enc-*`
tokens, the `@theme` names, base, motion, fonts, skeleton), declares the breakpoints as the `tablet`, `wide` and
`admin` variants, and otherwise carries Preflight (in `base`), `box-sizing`, the error page's
`.app-shell` column and the `.vh` visually-hidden idiom. The old `:root` token layer, its `@theme` bridge,
`src/tokens.css` and the Spotlight tokens went with ENC-CLN-002 (#3559). Nothing but the generated
`src/lib/design/tokens.css` declares a token.

### Tailwind v4, with Preflight

Tailwind is imported in PARTS (theme, `preflight.css` in `base`, utilities), never as the one-line
`@import 'tailwindcss'`, so utilities keep `source(none)`. Preflight has been on since ENC-CLN-004 (#2179): no old
screen is left for its reset to restyle, so the copies of it `app.css` and `base.css` carried are gone. Utilities are imported with `source(none)` plus one `@source` per folder
(`lib/components/ui`, `lib/components/enc`, `lib/admin`, `lib/client`, `routes`): auto-detection mints a utility from any bare token anywhere in the
project, and the lyrics `ball` setting's values became real utilities on the television that way.

Two consequences a change has to respect:

- **A utility written outside those folders' `.svelte` files is scanned by nothing and emitted nowhere.** A class
  built in a `.ts` file, or in a folder with no `@source` line, has to be a component variant or scoped CSS. (`routes`
  joined the list in #4120; `app.css`'s `.vh` dates from before.)
- **Preflight is the floor, in `@layer base`, so every utility outranks it.** It zeroes margins, padding and
  borders, gives form controls `font: inherit`, `color: inherit` and a transparent background, and strips list
  and link styling, so a component styles what it draws rather than undoing the UA's.

`theme.css` resets Tailwind's default colours, spacing, radii, type, shadows, easings and breakpoints, then
mints the design system's names (`p-md`, `rounded-sm`, `leading-snug`) and shadcn's `--color-*` names
(ENC-CLN-002, #3602). A default such as `p-4`, `bg-red-500` or `sm:` no longer generates.

### Tokens

A component reads `var(--enc-…)`, or a utility `theme.css` mints from one, and never a literal.
`core/design/tokens/README.md` is the how-to (the two kinds of token, the night phases, glow colour, what the
check does), and `docs/UI-DESIGN.md` holds the rules on the shared `ui/` primitives. The old layer's rules went
with its tokens: contrast, the space and type ladders and the label register are retired as `app.css` rules
(UI-DESIGN.md §1–3 and §5), and the design system's measured pairs and `tests/unit/design/tokens.test.ts` (DS-16,
DS-17) hold the new scale. A field whose edge is its only cue takes `--enc-color-border-control`, the border
token that reaches SC 1.4.11's 3:1 (#3596).

Three rules carry over:

- **Type is rem on every phone surface**, because `body` declares `font-size: 100%`: an absolute base makes text
  written without its own size unscalable (SC 1.4.4). Form controls take a 16px floor of their own, because iOS
  zooms a focused sub-16px field and never zooms back.
- **A tap target spells `--enc-size-tap` or `--enc-size-tap-min`**, never 44.
- **A breakpoint is one of the design's three** (DS-01). A class uses the `tablet`, `wide` or `admin` variant
  `app.css` declares; component CSS writes the same `37.5em` / `64em` / `60em` in a plain `@media`, because a media
  query is evaluated before the cascade and cannot read a custom property.

Dimming is a SURFACE or INK change, never an opacity on a subtree: an ancestor alpha flattens text and the
surface behind it into one buffer, so a token-level contrast check keeps passing while the guest sees
worse. A leaf that carries no text may use opacity.

### Specificity and reach traps

- **`:focus-visible` is a plain selector list, never `:where()`.** At specificity 0,0,0 the ring loses to any
  single class rule carrying `outline: none`. A control with a non-rectangular shape must raise its own
  specificity rather than hope for stylesheet order — the old colour ring (deleted) named its role attribute
  alongside its class, because the global rule also sets a small radius and would draw a rounded square around a
  circular control.
- **Scoped CSS cannot reach an element a child component renders.** A plain class rule compiles to a hash that
  lands on nothing, ships in the bundle, and matches nothing — a dead `min-height` shipped on
  `src/lib/components/ui/slider/slider.svelte` that way while the tap-target guard read the rule and passed.
  The sanctioned form is `:global()` on the primitive's own `data-slot`, and
  Reach is the thing to check. A `:global()` that keys on a shared
  attribute must be ANCHORED under a scoped class, or it matches every such element in the app.
- **A component that measures itself on mount moves on hydration.** Bits' slider defaults to `contain`, which keeps
  the thumb inside the rail by measuring both, so the server drew the thumb on a 0-100 scale and it jumped 10-13px
  after hydration (#1404). `src/lib/components/ui/slider/slider.svelte` sets `thumbPositioning="exact"` and draws
  contain's geometry in CSS from `--p`, the value's fraction, so the server and the client paint the same box;
  `probe/slider-cls.spec.ts` holds a cold `/admin/profile` load (A-09's quality slider) to no thumb-sourced shift.
- **A class handed to a component is stripped at the caller.** State that a component cannot carry on a variant
  travels as a `data-*` attribute the component forwards (the old `SongRow`, deleted, did this for its three row
  states).
- **A check's own reach is part of the trap.** A tap-target check that reads CSS RULES means a
  tap floor written as a utility in a class attribute is invisible to it; its control scan reads only
  `class="…"`, so a `class:` directive removes a control from the population. A vendored component renders no
  bare `button` tag for that scan at all, so a vendored control carries its own floor and a route-level guard
  holds it.
- **One rule, two selectors, stays one rule.** Inserting anything between two selectors that share one
  declaration list silently drops the first out of the list and hands it whatever follows. The instance this was
  written against was in the now-deleted now-playing sheet; the trap is a CSS one and survives the file.
- **Source order settles equal specificity.** Single-class row states are ordered deliberately (the deleted
  `QueueRow` and `ProcessingCard` were the instance).
- **`min-width: 0` is load-bearing wherever a nowrap child sits in a flex or grid parent.** An item's automatic
  minimum is its min-content width, so without it an unbreakable title sizes the box instead of ellipsising
  inside it, and an empty flex item (the singer dot) is what gives up width first and collapses to 0px.

### Motion, in component CSS

Svelte `transition:` / `in:` / `out:` / `animate:` directives are banned tree-wide: the transition runtime writes its own inline keyframes and never
consults the media query. Tailwind's motion utility NAMES are banned for the same reason. So motion is
authored CSS, and the rules are:

- It lives inside `@media (prefers-reduced-motion: no-preference)`. Opt-in is preferred over
  declared-then-reset, because there is then no reset to lose the cascade to. `reduce` therefore survives in NO
  stylesheet in the tree at all now: the single exception was the now-playing sheet, for the inline-style reason in
  the last bullet, and it went with the sheet. So a CSS `reduce` block is a defect and not a style choice. A JS read of `reduce` (`MediaQuery`/`matchMedia` in
  the TV's code) is a different mechanism and stays: those cancel a frame
  loop or pick a still, which no declaration can express.
- Only `transform`, `opacity`, `background`, `color` and `box-shadow` may be animated. Revealing a control is a
  LAYOUT change and is not transitionable, so a reveal has to be stated in `transform` alone, with distances as
  token arithmetic — nothing may read geometry.
- A duration token (`--enc-motion-duration-*`) is NOT a reduced-motion mechanism. Nothing about it respects a
  preference, and a reduced-motion branch HALTS an animation rather than substituting a shorter one.
- A 1:1 response to a pointer needs no gate and must not have one — nothing is interpolated, so there is no
  duration to zero out. A live-sort SHIFT does have a duration and is gated (the deleted `QueueRow` held both
  cases side by side).
- A dependency that writes `transition` as an INLINE style is invisible to the motion guard and unreachable by an
  author rule, so the reduced-motion override needs `!important`. **There is no such dependency left** — the one
  instance was vaul, writing the sheet's slide inline, and the override that reached it set `transition-duration: 0s`
  rather than `transition: none` so the library's own bookkeeping still saw a transition it could complete instantly.
  Kept as the shape to recognise, because the next vendored component that animates inline will need exactly it.

### The TV safe area

`--enc-size-tv-safe-x` / `--enc-size-tv-safe-y` (48 and 27 CSS px, in `design/tokens/tokens.json`) inset every TV
screen; `TvApp.svelte` applies them. The first redesign's Spotlight tokens and `lib/tv/tokens.css` went with the old
layer (ENC-CLN-002).

### Chrome 111 CSS report

Every route has to work on Chrome 111, the Android TV WebView floor. After `bun run build`, `bun run css:baseline`
(`scripts/css-baseline.mjs`) reports `file:line` for each finding and exits 1 if there are any:

- **Not lowered.** Lightning CSS minifies each built `.css` twice for Chrome 111: once with every syntax feature
  excluded except vendor prefixes and `light-dark()`, and once in full, the same method as the
  `measured-css-baseline` gate. A piece that differs, such as `:dir()`, reached the build above Chrome 111. When the
  minifier has rewritten a value, the line is the property's first use, or `?` if it can't find one.
- **Can't be lowered.** `@starting-style`, `field-sizing`, `anchor-name`, `position-anchor`, `@scope`,
  `light-dark(`, relative colours, `@container style(`, `interpolate-size` and nesting `&`. Comments, strings,
  escaped class names and `@supports` tests are skipped.
- **TV denylist**, over the CSS that `/tv` loads (the root layout and the tv nodes, from the build manifest):
  `backdrop-filter`, `filter` (except `none`), a `box-shadow` or `--*shadow*` with a non-zero blur, and a
  transition or `@keyframes` that moves anything other than `transform`, `opacity`, `translate`, `scale` or
  `rotate`, and a `radial-`, `linear-` or `conic-gradient` (or its `repeating-` form) in any property, since TV glow
  comes from the one atlas (RoT §3.2.3, TV-54). CSS that a component injects from JS isn't seen.
- **TV code**, over the TV's source (`src/lib/tv/**` and `src/routes/tv/**`, `.ts`/`.js`/`.svelte`, comments
  blanked): any `radial-gradient(`, RoT §3.2.3's one named ban, since a gradient built in code (an inline style
  string, as #2896's first Song colours wash was) never reaches a stylesheet. It fails even with `--css111`.

`--css111` is leg 9 of `bun run gates` and the `css-baseline` job, which is part of `core-gate` (ENC-QA-030,
ENC-TVP-012). It fails on the Chrome 111 findings, the TV code scan, and the TV denylist over the new TV's CSS. It
prints, without failing, any CSS still tagged as the old `/tv`'s (its layout and page went with it, ENC-TVC-090)
and linear or conic gradients, which 04 §9 doesn't ban and #2896's review allowed. Each TV line is tagged `[FAIL]`,
`[old /tv]` or `[printed]`. An old-UI finding allowed to ship until its screen is replaced sits in the script's
`EXCEPTIONS` list, named by rule and selector with the switch PR that deletes it. It prints as `excepted`, and any
other use of the same feature still fails.

## Svelte 5 and reactivity

The app is runes-only. `bun run check` is held at **0 errors and 0 warnings**, so a Svelte warning is a
build failure here, not advice — `state_referenced_locally` is the one that comes up most and the
workaround it forces is described below.

### A dependency set is not a value

The hazard behind the only reactivity defect this tree has shipped twice: an effect's correctness can
depend on WHICH signals re-run it, and that is not something a pure function can be handed or a unit test
can check. Two rules follow.

**Writing an equal primitive into a `$state` scalar notifies nothing.** Comparison is strict `===`, so an
effect tracking only that scalar does not re-run. `play` and `pause` write `isPlaying` and never touch
`positionSec`, so a resume re-delivers the same number.

**So capture an anchor in the effect that reads every signal it depends on.** The old phone layout (deleted)
extrapolated the strip's progress rail between broadcasts from `positionSec` plus a wall clock, once a second
rather than once a frame. With the anchor in its own effect tracking `positionSec` alone, a resume did not re-run
the capture while the interval effect did, and the readout extrapolated from the clock recorded at PAUSE time —
one second after every resume it leapt forward by the whole pause and clamped full on a song still playing. Both
reads now live in ONE effect, which makes a stale anchor unrepresentable. That shape is load-bearing for any
elapsed clock (the deleted `/queue` page ran a second anchor of the same shape).

**The site that used to demonstrate the safe two-effect case is gone, so the principle is stated instead of
pointed at.** Reading `playback.positionSec` off an object a store REPLACES wholesale on every broadcast (as the old
`stores/room.ts` did, until #2177) makes the two-effect arrangement safe, because the replacement is a fresh
identity and any playback change re-runs the dependent effect. The one-effect shape is written anyway, because an
arrangement whose safety rests on a store's identity discipline breaks silently the day that store mutates in place
instead. The phone layout takes the opposite trade and mirrors NINE scalars, which is what narrows its dependency
set: a library merge or a queue reorder touches none of them, and a component that mirrors cannot borrow the route's
shape.

**A FRESH IDENTITY FOR AN UNCHANGED VALUE IS A CHANGE, which is the cost the paragraph above only states the
benefit of.** `/queue` used to anchor its elapsed clock off its mirrored `room.playback` OBJECT, and `proxy()`
has no identity cache — so `playback = room.playback` minted a new proxy on every room emit and the assignment
was always a change, even when every field was identical. The client heartbeat is 15s and the server answers
every `hello` with a `playback:state`, so an idle phone re-anchored its own clock to the same stale position four
times a minute: with no display reporting, the readout sawtoothed BACKWARDS once per heartbeat — a measured series
over an idle phone read 0:00…0:12, then 0:00 again, then climbed once more.
So the rule has a second half. **Anchor an effect on SCALARS, inside the effect.** `/queue` came to mirror
`positionSec` and `isPlaying` as scalars beside the object and anchor on those; writing an equal primitive notifies
nothing, so an identical rebroadcast is silent while a real change still re-arms the ticker.

**An extrapolated position stops at the song's end.** `playheadSec` in `src/lib/playhead.ts` caps the position
at `durationSec`, so once nothing re-anchors, an elapsed readout stops at the end of the song rather than running
on while `formatRemaining` clamps its remainder at zero. An unknown length is 0, and then nothing caps it.

### Re-triggering an animation with `{#key}`

An animation reads its keyframes when it starts, and a declaration written later cannot retune one already
running. That is why the old rolling position digit (in the deleted `QueueRow` and `ProcessingCard`) wrapped the
digit in `{#key seq}`: replacing the node restarts the
CSS animation, which is how motion is re-triggered without a `transition:` directive (those are banned —
see [Motion](#motion-in-component-css)).

Its direction flag comes with three constraints, and all three are load-bearing:

- **`$effect.pre`, not `$effect`** — the direction must be on the element BEFORE the keyed block swaps the
  digit.
- **the previous value is a plain `let`, never `$state`** — it records what was rendered rather than being
  a dependency, and as state it would put the effect in a loop with itself.
- **it is seeded INSIDE the effect as `T | undefined`**, because `let prev = value` at the declaration is a
  `state_referenced_locally` warning and this repo treats that as a failure. The seeded form also means the
  first run writes no state, so the mount rung sees no extra pass.

### Mounting a component under `bun test`

There is no layout engine and geometry reads throw, which puts real rules on any component that binds a
size. See [The mount rung](#the-mount-rung-and-the-rule-it-puts-on-size-bindings) for what those are, and
[`docs/TESTS.md`](TESTS.md) for the two rungs the suite is split into.

## Shared components

`src/lib/components/ui/` is the VENDORED tree — `shadcn-svelte add` writes there and may overwrite it, so every
edit in it is a diff to re-apply and each one is pinned by a guard. `src/lib/ui/` and `src/lib/components/*.svelte`
are authored. The rules below are the ones an innocent edit breaks.

A kit part under `components/enc` or `components/ui` takes its words as props and imports no `$lib/copy`
(#5852); `tests/unit/lib/kit-copy.test.ts` keeps it that way, and the lint's parts layer exempts no file.
Kit parts get words from props, or from `KitWords` (`enc/kit-words.ts`) where a prop would leak into composite rows
(a sheet, a confirm, a button inside SettingsRow, SettingsRow itself). SettingsRow's switch, stepper, segmented bar,
picker sheet and save state are their own files beside it (`enc/settings/`). EncShell, AdminShell and the gallery layout set it with
`setKitWords(KIT_WORDS)`; a part under no provider throws rather than showing a made-up line.

### The now-playing strip, and the sheet before it

**Both are gone.** The old dock (`NowPlayingStrip.svelte`, its Queue sheet and `/queue`) went after the room
switch (#2821, #3096), with what only they used: the keyboard-up progress line (`keyboard.ts`), the swipe, the
cheer tray, the On deck cue and the card-to-you scroll. What is playing is the Now bar's (G-18,
`src/lib/client/nowbar/`), the transport is the drawer song card's (H-05), the cheers are its reactions (G-27) and the
line is G-20's at `/line`. The rest of this section is the account of the sheet the strip itself replaced, kept for
the shapes it records.

**What was deleted, and why the account is kept.** `NowPlayingDrawer.svelte` (618 lines), `NowPlayingBand.svelte`
(398) and `sheet-snap.ts` (57) are gone, with `src/lib/components/ui/drawer/` (263 lines across 13 files) and the
`vaul-svelte` dependency. The thesis is a product fact rather than a simplification: Encore's now-playing surface
is the TELEVISION, and the phone is a remote and a queue — a multi-snap sheet gave the phone a now-playing view
it never needed. The owner reported the sheet expanding on its own and covering the page, and that class of
defect was structural to the arrangement. The costs it imposed, recorded because each one is a shape to
recognise rather than a line count:

- **The snap array could only be replaced while nothing pointed into it.** vaul looked the active snap point up
  by STRICT EQUALITY on its value, so replacing the array under a live pointer yielded index −1, no snap and a
  dead handle; and the seating watch wrote a transform with no null guard, so seating before the content had
  bound its ref landed the write on `null`, permanently. Both failed silently. Snap 0 therefore had to be a
  CONSTANT reaching the stylesheet as a custom property, snap 1 a derived value written `null` → tick → value, and a
  resize had to re-lay the sheet out by hand because nothing in vaul did.
- **Drag exclusion had to be an exclusion, not an allowlist.** `handleOnly` was all-or-nothing, so with it off the
  body's sliders became drag surfaces and the guiding-track thumb and the dismiss were one gesture with the
  drawer winning as ancestor. So the body carried `data-vaul-no-drag`, the transport group carried its own
  (vaul set pointer CAPTURE on press, so a drag begun on the disc retargeted its `pointerup` to the button and
  fired a click), and the metadata block had to record where a press started and disarm its own toggle past
  vaul's swipe threshold.
- **Three "optional" props were necessities.** `modal={false}`, because a permanently-mounted sheet whose
  collapsed height is the docked band cannot put a scrim and a focus trap over the page in use;
  `trapFocus={false}`, because the trap installs a document-level `focusin` capture listener for as long as it is
  enabled and enabled was `open`, permanently true; and a hand-composed grab bar, because the vendored position
  was the top of the content box rather than the row a thumb pulls.

None of that applied to the strip, and one of its rules carries over to any one-line now-line: the TITLE is what
gives up width rather than the singer's name — a truncated name reads as the wrong person where a truncated title
still reads as the right song.

### The mount rung, and the rule it puts on size bindings

happy-dom has no layout engine, so the mount harness replaces every geometry read with a THROW rather than
letting a fabricated zero pass. A zero is not a measurement, and the
two natural guard shapes around one are a permanent red nobody trusts or a permanent silent green.

The consequence is a rule about markup, not about tests. A `bind:clientHeight` re-runs its size binding on ANY
reactive update in that part of the template — and on this rung that throws. So:

> **A size binding must never be driven by a reactive prop or a `class:` directive.** State that needs to reach a
> measured subtree arrives as an ATTRIBUTE, because an attribute write re-renders nothing and cannot change the
> measured height. The deleted sheet had two such boxes (`.band-slot` and `.np-fit`) and passed every piece of
> sheet state as a callback or a getter to satisfy this. The old dock (`.dock`, deleted with `/queue`) had one whose
> own CONTENT was conditional, so its binding genuinely re-ran and no unit test could mount the phone layout; a
> measured box whose content changes needs a layout engine, and that is the constraint to honour rather than to work
> around.

The same rung is why the deleted `GuidingTrack` did not use the vendored Slider (the primitive
reads `offsetWidth` to place its thumb, so it cannot be mounted at all), why the deleted `LyricsReselect.svelte`
hand-rolled its disclosure (the vendored Collapsible reads geometry in a watcher that fires the moment its element
gets a ref, and the deferred read then fails whatever mounted it), and why the deleted `QueueRow.svelte`'s digit roll was a keyed block plus a keyframe rather than a class-toggle
restarted by an `offsetWidth` read.

Two smaller rung-adjacent rules. A `$effect.pre` that records a previous value seeds it INSIDE the effect
rather than from the prop at its declaration: `let prev = value` is a `state_referenced_locally` warning, and
`bun run check` is held at 0 errors and 0 warnings. And pointer-event properties are not geometry — `pageY` is
a property of the event, so delta arithmetic such as `ev.clientY - startY` is safe on this rung where a press-time
`getBoundingClientRect` read is not.

### The list rows

The old rows, `SongRow`, `QueueRow` and `ProcessingCard`, went with the old screens, and `.list-row` left `src/app.css`
with ENC-CLN-001 (#2177). Their contracts are kept because a new row meets the same traps:

- **The root's `class` attribute stays STATIC.** Any contrast check derives a row's classes by
  splitting that attribute on whitespace, so an interpolation hands it a token it then applies as a regex and
  reports a nonsense defect about an unrelated rule.
- **A processing mark is a SIBLING of the title, never a child.** The title is a clamp with `overflow: hidden`,
  which makes it a scroll container: a mark inside is clipped off-box exactly when the title is long enough to
  need the ellipsis, which is the state the mark exists to announce. The title's `flex-grow` must stay 0, or the
  clamp box fills the line and pushes the mark to the column's far edge.
- **A row announces the stage it CHANGED INTO, never the stage it was BORN in.** The deleted `SongRow`
  and `ProcessingCard` captured `bornStage` once with `untrack` and gated their `role="status"` region on a
  difference from it; a new row that announces does the same. Without it a list mounts one polite region per row, all reading one sentence: measured on /library at 63
  `role=status` insertions against 3 removals, and the same wall was latent on /queue for every stranded turn the
  moment a card kind stopped requiring a live status. Driven with the guard in place, a /queue arrival rendering 99
  stalled cards inserts 3 regions and removes 3, leaving the route's own announcer. What it gives up deliberately
  is a card that mounts already settled (failed or stalled) announcing nothing; the visible line still says so, and
  a retry that moves a card to "Making karaoke…" is a real transition and does speak.
- **Two row kinds in ONE list dragged by one gesture must be byte-identical** on the drag transform, the digit roll
  and the dimmed treatment (the deleted `ProcessingCard` and `QueueRow` were), or a difference reads as one of them
  being broken.
- **A dragged row is transparent to hit-testing.** It is translated to sit under the finger, so as the topmost
  element at the pointer it is what `elementFromPoint` returns instead of the drop slot beneath, and a release
  on a legal target commits nothing.
- **A song row offers ONE primary action** (the deleted `SongRow` did). A turn with no process is held and skipped by the rotation forever; a
  process with no turn gives the singer nothing. The deleted `process-and-queue.ts` ran both: the process first,
  then the add, and the add only if the process started. The POST marks the song `queued` before it answers, so
  every other phone reads the new turn as "Making karaoke…" from its first frame. The job's priority comes from
  the hub's `onEntryAdded` reprioritise when the add lands.
- **C3 `SongCard`'s row never shrinks its text below its longest word**: Add drops under it instead (DL-BLD-79).
  See [See all (G-07)](#see-all-g-07). Its tags stay one line, cut with "…", and add nothing to the text's width.
  In a row under 17em (320) "✓ Added" is the ✓ circle, so it keeps Add's side slot.

### The dev gallery on `vite dev`

The component galleries (`/components/enc`, `/components/primitives`, dev-only) run on `vite dev`, started by
`tests/playwright/world/gallery.ts`. Six things keep it steady, each found as a flake:

- **No file watching.** The gallery sets `ENCORE_VITE_NO_WATCH`, and `vite.config.ts` then ignores every path
  (`server.watch.ignored: ['**/*']`; `watch: null` does not survive config resolution and left the watcher on). A
  watcher per instance ran the box out of file handles (`EMFILE`), and a trace written under `.artifacts` reloaded
  open pages.
- **One server per file.** A spec file shares one `vite dev`.
- **A cache per instance.** Each instance gets its own cache dir (`ENCORE_VITE_CACHE_DIR`, unset in normal use), so
  two cold optimisers never collide (`ENOTEMPTY`).
- **SvelteKit output per instance.** Each instance also gets its own SvelteKit output (`ENCORE_KIT_OUT_DIR`, unset
  in normal use), so two optimisers never hang on one `.svelte-kit` (#4052).
- **The artifacts are ignored.** `vite.config.ts` ignores `tests/playwright/.artifacts/`, where a trace `.html`
  reloaded every open page.
- **Every route is scanned at startup** (`optimizeDeps.entries`), so no late re-bundle breaks an open page.

The old Spotlight card, its Guide segments and their `/components/spotlight` story went with the old UI; G-24's
You're up and G-26's Guide sheet replace them.

### Charts, fields and the rest

The old `Trend` and `Bars` charts (deleted with `/stats`; A-23's columns are `src/lib/admin/parts/TrendColumns.svelte`) were marks made of real focusable, labelled
elements rather than plotted paths, which is why the vendored chart container (deleted in #3508, a step of ENC-CLN-001) was used
for its CONFIG CONTRACT alone: adopting the library's marks would have deleted the charts' keyboard and
screen-reader surface. A series colour is read as `var(--color-<series>, <token>)`, and the fallback is
deliberate — the custom property is emitted at RUNTIME, so no static scan can see it. Each Trend column claims a
full tap target, so a long window overflows and scrolls rather than shrinking days below a tappable size, and
its readout is revealed on `:focus` as well as `:focus-visible`, because the latter is keyboard-driven and does
not match a touch tap. A `title` attribute is desktop-only and can never be the sole carrier of a value. The Trend
is ONE tab stop, on today until a day is focused, and the arrow keys, Home and End move between its days, so a
keyboard user does not tab through a month of columns (#1651).

`src/lib/components/ui/input/input.svelte` and its sibling select share the `.encore-field` look and three hard
floors: a `min-height` from the size tokens (`--enc-size-tap-min`), a 16px font-size on every variant, and a
`--enc-color-border-control` border for the boundary that identifies the control (3:1, #3596).
Two composed fields carry that boundary without the class:
the deleted `FindField`'s `.findbox`, where the WRAPPER was the boundary because the inner input is
`border: 0`, and the deleted `CodeEntry`'s `.segment`, which had to override the `.card` it also
composed. That last file also
makes the boxes the source of truth and derives `value` from them, and its completion callback CARRIES the code
— the binding reaches a parent an effect later, so a parent reading its own binding sees the code one character
short and returns silently, which is how the last keystroke and a whole-code paste both do nothing.

The deleted `ColourRing` was one `role="slider"` on the whole disc: a single tab stop with
`aria-valuetext` over the stop's NAME, arrow steps that WRAP because hue is cyclical, and a diameter derived
from the tap size — a percentage height resolves against an auto-height parent and computes to zero. Its `taken`
pips were information, never a block, because two singers sharing a colour is legal.

The two label REGISTERS (a field label against a section label) and the possessive field-label wording went with
the old field labels (UI-DESIGN.md §5, ENC-CLN-002): no screen draws a `<Field.Label>` or `.control-label`, and the
new screens' C13 rows spell every label from the copy catalogue.

`src/lib/ui/icons.ts` ships path data and no codepoints: several transport codepoints default to colour emoji,
the text-presentation selector is honoured unreliably on exactly those, and an emoji is a different drawing on
every platform. An icon-only control's name lives on the BUTTON, and so does the tap target — shrinking the hit
area to the glyph is how a control ends up present and unhittable.

**The TV has its own icon set (#1677).** `icons.ts` is the whole phone map, so anything under `lib/tv` draws
through `src/lib/tv/TvIcon.svelte` and `src/lib/ui/tv-icons.ts` instead: only the marks the TV draws (play, flame,
gift, mic, hash, volume), copied from their phone twins rather than shared, because a shared module became its own chunk that every
phone route paid for. `tests/unit/lib/tv/tv-icons.test.ts` fails if a TV file imports the phone set or a copy drifts
from its twin. A new TV mark goes in `tv-icons.ts` (and in `icons.ts` if the phone draws it too).

**The redesign's icons (DS-20)** are one component per sprite symbol in `src/lib/components/enc/icons/` (`Mic.svelte`,
…), 24 px in `currentColor`, `aria-hidden` unless given an `aria-label`. There is no `<Icon name>` switch or index, so
a route carries only the icons it imports. `tests/unit/lib/enc-icons.test.ts` fails if one drifts from the style
guide's sprite or the set stops matching it. The `@lucide/svelte` barrel fails lint everywhere; a Lucide icon comes in
by `@lucide/svelte/icons/<name>`. The old screens keep the sets above until their switch PRs.

**A "·" line that may wrap (DL-BLD-79, #3865)** draws through `src/lib/components/enc/DotLine.svelte`: each item is
its own box with the dot before it, and the line's start is pulled back a dot's width and clipped, so a wrapped line
never ends or starts with a lone "·". The phone's status plate, sheet subtitles and toasts use it; admin keeps NBSP.

### Next-gen song row and swipe to add (ENC-NGF-005)

`src/lib/components/enc/song-row/SongRow.svelte` is the flat song row of the next-gen lists (rules.md NG-059, NG-060),
on the gallery only (`NG-F-row`) until Search and the lists use it. A tap opens the song. A swipe right, with any
pointer, uncovers the cyan Add (`accent.add`, the tile ＋'s colour) and, released past 40 % of the row, adds it
(`addRelease` in `gesture.ts`, beside Remove's `swipeRelease`). The same classifier as Remove's decides swipe or scroll
first, so a vertical scroll never moves a row. The click a drag ends with is swallowed in the capture phase, so a drag
never opens the song. The row doesn't hold the added state: the caller passes `status="inline"` back, and the row
shows In the line and stops swiping. A banned row, a row already in the line, and every row while `offline` don't
swipe and have no Add.

Screen readers and keyboards get Add as a real button, hidden until it has focus, then drawn over the row. It adds in
place, and focus moves to the song's own button, since the Add button goes once the song is in the line. The list's
first row (`peek`) slides 56 px out and back once per page per visit (sessionStorage, keyed by path), never under
reduced motion. The 40 % and the 56 px are local numbers until GAP-11's `gesture.swipe` tokens land (#5893). The ⋯
is the caller's: `onmore` gets the button, the anchor for the song menu's popover.

### The phone header

The old phone pages and their `PageHeader` are gone (the last, `/settings/server`, with #2177). The error page keeps
the old header's back arrow and title in its own static markup (below); the new screens draw C3's top bar.

### Next-gen popover, alert, rail, hero and switch (ENC-NGF-004, ENC-NGF-006)

These parts are on the gallery only (`NG-F-popover`, `NG-F-rail`) until the next-gen tabs that use them land.
`tests/component/ng-popover.spec.ts` and `ng-rail.spec.ts` cover their acceptance tests, with a screenshot per part
at 390 and 360.

- **`EncPopover`** (`components/enc/popover/`) is the ⋯ menu anchored to its ⋯, and it wraps `RowMenu` for the items
  and keys. It sits in the top layer (`popover="manual"`), so no scroller clips it and the mini-player can't cover it.
  The layer is its clear scrim, and a tap on it closes the menu. `place.ts` opens the menu below the ⋯, or above when
  it would reach `--dock-h`. On close it hides the popover first, then focuses the ⋯. Removing a popover that is still
  showing would hand focus back to its own first item, which is gone by then.
- **The destructive alert** is `Confirm` with `alert`: `ResponsiveSheet` takes its centred dialog on a phone too
  (`data-alert`), and the action is filled tomato (`.btn.d`). The wide dialog is unchanged.
- **`EncRail`** (`components/enc/rail/`) sets `--enc-size-tile-rail` from its own container's width: three gaps and
  3.5 tiles fill the column plus its right bleed, so the half tile sits on the screen's edge at any width. A column
  from 34rem shows 4.5 and from 46rem 5.5. On the wide canvas it has no bleed: the half tile is cut at the centre
  column's edge, and Discover's shelves and their skeletons are EncRail rows there (ENC-NGW-006, AT-W-20). A
  SongCard's Add becomes the 28 px corner ＋. The button stays the 44 px tap target: a clear 8 px border is the margin,
  the fill stops at `padding-box`, and each kind's ring is an inset shadow. Its press dims rather than shrinks. A
  shrink would pull the tap area out from under a finger near its edge, and the tap would add nothing. The quality
  check lets `ul[data-rail]` scroll sideways, as it does a shelf's.
- **`EncHero`** (`components/enc/hero/`) is the tab's top, edge to edge, on the phase's room glow. The glow is a
  pseudo-element sized to the prototype's ellipse, so its gradient needs no raw stops; the last 18 % fades into the
  page. `tint` takes a singer slot. GAP-10's dim singer tokens aren't in yet (ENC-NGF-002), so `opacity.dim` stands in.
- **`EncSwitch`** (`components/enc/switch/`) is a `role="switch"` button drawn by C13's `SettingsSwitch`. A tap or
  Space flips it, and the change applies at once.
- **`SettingsSplit`** (`components/enc/settings/`, ENC-NGSET-013, style guide §15) is list and detail for Room
  settings and Profile on the wide canvas. The list (`nav`, `minmax(17rem, 21rem)`, sticky) keeps its place, and the
  open row's page fills the right (a `region` named by that row). The right is blank until a row is picked. The open
  row passes `current` to its navigate control, which lights it and sets `aria-current="page"`. A deeper page gets one
  small back row. Under 64em one pane shows at a time with one back row (to the list, or the parent page), and Esc goes
  back. ↑ ↓ move through the list's rows and controls; opening moves focus to the right side, back returns it to the
  row. Gallery only until ENC-NGSET-014 puts Room settings in it.

## Routes and screens

### Phones versus the television

The phone's screens live in the `(client)` and `(moment)` route groups; `/tv`, `/admin` and `/components` sit outside
them. Only `EncShell` opens a `role=phone` socket, so none of that reaches the television: a `role=phone` socket on
`/tv` would register the television as a singer present in the room. The toaster (`EncToaster`, mounted by `EncShell`
and `AdminShell`) loads only when a toast is wanted: import `toast` from the enc toast API, never from `svelte-sonner`,
or that toast waits for another one to load the toaster (`toast-lazy.test.ts`). Sonner holds every toast pushed before
the toaster mounts. Its chunk (`ui/sonner/index.ts`, URL from `config/chunk-url-plugin.ts`) holds sonner's code
itself, so when it fails to load the next toast fetches it again under `?retry=N`: a browser keeps a failed `import()`
of one URL failed for the page's life. A second after it mounts it fetches the chunk too, without mounting it: a lazy
sheet can share one of the toaster's chunks, and with the toaster already in the page, that sheet's "Couldn't load
this" still shows when the shared chunk fails (#2644).

The root layout holds only the head and imports no stylesheet. The phone layouts import `phone.css` (`app.css`
plus the phone glows) as one sheet; `/tv` imports `lib/tv/next.css` (the design tokens
and faces and `lib/tv/glow-tv.css`, never the phone glows or `app.css`, DS-23); every other surface's own `+layout.svelte` imports
`screens.css` (#1309). A shared `app.css` chunk would split the phone's sheet in two and cost about 480 B gzip;
`tests/unit/routes/route-styles.test.ts` checks every page has exactly its surface's one.

The root `+error.svelte` can import no stylesheet: the client loads that page on every route, so its CSS would load
everywhere. Instead `hooks.server.ts` inlines `error-page.css` (which imports `screens.css`) as a `<style>` into any
page that carries `data-error-page`, so a server-rendered error is styled on first paint and with JavaScript off
(#1361); the page's own lazy import covers an error rendered on the client. `error-page-first-paint.spec.ts` checks it
with JavaScript off. An error page has no dock, so it links back to the room itself: `/tv` from the TV, `/` from
anywhere else. Under `/tv` and `/admin` its top bar (#1466) is `PageHeader`'s back arrow and title drawn in the page's own markup,
styled from `error-page.css`: `PageHeader` and its Button put ~17 KB gz of JS on `/tv`. The title says what
happened ("Not found", "Something broke"), so the status code and the server's default message are not repeated.
Every other route draws S-03 "That doesn't exist" or S-02 "Something broke" in `MomentShell`.

The router resolves routes on the server (`router.resolution: 'server'` in `vite.config.ts`, #1364). With the
default, every route's entry JS carried a manifest of every page, about 47 B gzip per page, so each new page grew `/`,
`/queue` and `/tv`. Server resolution dropped about 3.0 KB from each, and a new page now adds nothing to them. The cost
is one small request the first time a client-side navigation reaches a route this tab has not resolved yet. In
CLAIM 10, the first dock tap of a run took 80–105 ms against 59–81 ms on `main`, while the medians stayed level.

### The old dock and `/queue`, deleted

After the room switch (#3096), the old dock, its Queue sheet, `/queue` and what only they used were deleted together.
Its `/line` redirect went too (#3276), so an old `/queue` link is now a 404. Where each
part went:

| The old part                                                   | Now                                                                                                                                  |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `.dock` and `NowPlayingStrip`: the now-line and its idle Play  | G-18's Now bar (`src/lib/client/nowbar/`, `now-bar.spec.ts`); the idle Play is the drawer song card's (`now-card-idle-play.spec.ts`) |
| The Queue sheet's transport, its seek bar, Who can skip        | H-05, the drawer song card's Playback group (`room-controls.spec.ts`)                                                                |
| The Cheer key, tray and sheet (`ReactionRow`, `ReactionSheet`) | G-27, the drawer card's reactions (`cheer.spec.ts`)                                                                                  |
| `/queue`'s list and its reorder                                | G-20's line at `/line` (`line.spec.ts`, `room-controls-line.spec.ts`)                                                                |
| `OnDeckCard`, the stalled and failed cards and their Retry     | `/turn` (G-22 to G-26) and the line's own rows                                                                                       |
| `PhoneHeader`, `GuideMore`, `keyboard.ts`, `swipe.ts`          | nothing: only the dock and `/queue` used them                                                                                        |

`/queue` is a plain 404 now (`route-groups.spec.ts`), like the old settings pages. `--dock-h` stays: the admin shell and
the phone's NowBar publish it, and `base.css`, the toasts (`place.ts`) and the phone's docked pages read it. One rule from the dock's progress hairline
carries over to any clock that extrapolates between broadcasts: capture its anchor inside the effect that also reads
`isPlaying`, because a resume re-delivers an equal `positionSec`, and an equal primitive written into a `$state`
scalar notifies nothing.

### Offline, and which taps survive it

**THE REMOTE MAKES TWO DIFFERENT PROMISES AND NO SURFACE MAY BLUR THEM.** A QUEUE op — add, move, remove — is
kept with the socket down and replayed on reconnect. A PLAYER command — play, pause, skip, restart, ±key, the guiding
track — has no pending ledger behind it: **dropped means lost.** An offline cue that covers both may only say
"Reconnecting…", the one sentence true of both, in `--enc-color-status-warn-fg` rather than `--enc-color-status-error-fg`, because a dropped socket
self-heals on the next backoff tick. The old dock's cue, its `RoomPending` rows for a tab loaded offline (#1637) and
the old store's `RoomLink.command` went with it. (The
one deliberate silent drop in the tree is the TV's `tv:telemetry`; the TV socket section says why.)

A control can owe one of two things, and which one depends on whether it holds an optimistic value:

- **An optimistic value may not move on a drop.** Hold a "no local opinion" draft — cleared when the room answers and
  on a song change, set only by a command that reached the wire.
  **A DRAFT IS ONLY HALF OF IT WHERE THE CONTROL IS A THIRD-PARTY WIDGET**, and the old slider (`GuidingTrack`, which
  the old Queue tab drove until redesign step 5b) shipped on that half
  alone for a revision. bits-ui keeps its own copy of a slider's `value` and reads the thumb position, the filled
  range and `aria-valuenow` out of it, so holding the draft back left all three advancing on a refused command:
  measured offline against a room at 0%, `aria-valuenow` reached 95 and the thumb 92% of the track while the
  readout still said "Off", and it survived the reconnect. The phantom then ARMED THE NEXT INPUT, because the
  keyboard path steps from that same copy: one arrow key sent a step off 95 rather than off the room's 0. The
  repaired control was driven on the same scenario — offline drag to the far rail moved nothing, and one
  ArrowRight after the reconnect put a single step off the room's own level on the wire.
  The fix is a CONTROLLED value — `GuidingTrack` passes `bind:value={getter, setter}` where the getter
  is the room's level, so a move is a request and there is no second copy to diverge. A `bind:` cannot travel
  through a spread, which is why `FieldSlider` has to declare `value` instead of letting it ride `...rest`. Not
  `{#key}` on a refusal: re-creating the control drops focus, so a keyboard guest would be thrown out of it on
  every dropped keypress.
- **A say is owed where failure is indistinguishable from success.** Restart, play/pause and skip hold no optimistic
  value, so there is nothing to roll back — but on SUCCESS they change nothing locally either, since the next
  broadcast is what redraws them. Silence therefore cannot be read at all, and the guest's only remaining move is to
  tap again. So a drop answers with ONE toast carrying a fixed `id`: sonner keys toasts by id, so a mash updates the
  single notice and resets its timer instead of stacking a tower of them (the old dock's was
  `'transport-dropped'`; H-05's are `room-controls.spec.ts`'s).

**THE BAR IS NOT A SUBSTITUTE FOR THE NOTICE.** It answers "is the link up?", is up for the whole outage, and
deliberately declines to say which taps survive; the notice answers "did the command I just issued land?". Nor is
the bar reliably up when a send fails — `store.connection` changes only in `PartyClient`'s `#dropped`, while a send
reports `false` the moment `readyState` leaves OPEN, so a tap in the window before `close` is dispatched is lost
under a bar that is not showing yet.

**THE LIMIT NEITHER CUE COVERS, recorded because it is real:** a FROZEN socket still reads OPEN, so the send
returns `true` and the command is lost with no signal anywhere. Nothing at a call site can see that. What bounds
it is `PartyClient`'s heartbeat watchdog and its `offline` listener (`lib/party/client.ts`): a socket that answers
no `hb` is dropped within `HEARTBEAT_MS` + `LIVENESS_MS`, 15 s + 10 s.

### You're up: `/turn`

The old flood (`$lib/youre-up`) and `/queue`'s On deck card are gone. The moment is G-24 You're up on `/turn`, with
its key and guide (G-26) and its motion, opened by the new phone's socket from wherever it is (`session.ts`), and the
TV's card tells the room.

### Everyone's up: the moment

Proposal 41, PR 2 (#1419). When the room's song comes up, T-03's intro signs it **Everyone's up!** (`roomSign`,
`en-tv.ts`; see [T-03 Singer intro](#t-03-singer-intro-enc-tvs-603)). The phone's word is `turn-phrasing`'s, with its
curly apostrophe. shortcut: the old TV's all-gold room reel went with it at the switch (ENC-TVC-090); the T-04 stage
draws a room song as any other.

- **The phones.** The old flood that said it on every phone went with ENC-TURN-090, so the TV tells the room. On stage
  the phone keeps the line row's tag (#2982): People after the title on the Now bar's line 1 and the drawer's song card,
  "Everyone sings" in both names (`Now.forRoom`, `pill().forRoom`). Icon only: less text than a second sign.
  Probe: `line-for-room.spec.ts`.

### Surprise song

#1463. The server does the hiding (docs/SERVER.md, Surprise song). The phone's parts are three controls and one look.

- **Surprise song / Not a surprise** on your own row's ⋯ in the line (`turn.surprise`, see G-21). The gift key on
  Sing went with G-05's switch.
- **The Surprise chip on your own waiting row** went with `/queue`'s rows; the new phone's surprise is
  `src/lib/client/surprise/`.
- **Someone else's surprise** is their stub: the row's title is "Surprise song" after a gift mark, in the accent ink,
  with the singer's name and no song link or retry. Every other surface that names a song (the TV's Up next, the Up
  next board, the handoff card, the announcer) reads the stub's title with no code of its own.
- **The TV** draws the gift mark before "Surprise song" in Up next, and its hidden slot warms nothing for a stub
  (`isSurpriseStub`), since the stub has no files.
- **Probe:** `surprise-song.spec.ts` (`SURPRISE_OUT` writes the 390 and 320 phone frames, the 1920 and 1280 TV frames,
  and the reveal's frames).

### The join screen

Since ENC-JOIN-090 (#2000) the join is the new one, live without preview: G-02's code boxes at `/join` and G-01, G-03
and G-04 at the QR's `/join/{code}` (sections below; D-33). The old `JoinLanding` and `CodeEntry`, which drew the join
as the unjoined state of `/` and `/queue`, are deleted, and so is the old `/?room=CODE` link: no redirect, so it is `/`,
which sends a phone not in the room on to `/join` with the code dropped (01 §2.5).

- **The TV's QR** opens `/join/{code}` (`routes/tv/+page.server.ts`, `tv-snapshot.ts`); the address printed beside it
  is still the bare host, which opens `/join` (`joinAddressLabel`).
- **The old tabs, not in the room:** `/` sends the phone to `/join` from its server load; Songs and the Queue do it
  from the phone's own answer too, in the entry's place, and so does a session lost on any old tab (AR-30, AR-31).
- **Back where you asked (#2947, conductor ruling):** a visitor bounced to join keeps where they were going as
  `?next=` (the room guard's URL, or the settings gate's `/?next=`), through `/join` and `/join/{code}`, and the
  join's success replaces the entry with it. `joinNext` (`src/lib/join-next.ts`, unit-tested) checks it at each hop:
  a same-origin path only (`safeNextPath`), dot segments resolved, never a door, `/api`, `/tv` or `/admin`; anything
  else is `/`.
- **Home after I'm in** is Discover at `/`. The join page's socket closes first, and home dials its own as the singer
  just joined.
- **Every tab of the phone (#996):** a join says so on the session channel (`src/lib/session-channel.ts`, the old
  store's too), and a tab on the join screen goes home as that singer, as it does when it comes to the front.
- **The old join's "Use a reset code"** lives on in G-04's sheet (below), so the host's code still works on a new
  phone.

### Settings

The old Settings pages are all gone (#2177): the party's settings are Room settings (`/room`, C-01 to C-14,
ENC-ROOM-090), the singer's own are `/you` (G-29, ENC-YOU-090), and the box's are the admin's. What the last old page,
This machine (`/settings/server`), held now lives on:

- **A-09 Model profile:** the stem model, the audio source, Lyric timing, the Whisper reader and Make a better copy
  later. The upgrade model has no picker of its own: A-09's toggle names it, as the prototype draws it.
- **A-14 Network and joining:** the join address, as a radio over the offered addresses. An address the box can't
  offer is set with `ENCORE_PUBLIC_ORIGIN`.
- **A-16 Song-making rules:** Songs per singer being made at once.
- **A-23 Processing metrics:** the old page's Processing stats door; Server admin is the admin itself.

### Account sheet

Proposal 30 v2, PR 3 (#1109), on the server routes in [SERVER.md#saved-accounts](SERVER.md#saved-accounts). The old
`AccountSheet` is deleted (ENC-YOU-090); its parts live on the new phone:

- **Log in** on the join is G-04 (ENC-JOIN-090), with its **Use a reset code** step.
- **Keep, a login and its password** are G-31 Account and G-32's sheet, at `/you/account`; Log out and Leave are
  G-29's rows, behind G-37's confirms.
- **Unlock Server with this login** has no phone switch any more (owner's ruling): the admin sets it on any account,
  their own included, from A-18 Admin → Accounts → the person (#2096, #2902, #3873; `PUT /api/admin/accounts/{personId}/admin`, D-46).
- **Reset code** (PR 5): on `/admin`'s Accounts, a kept person with a login gets **Reset password** beside Reset
  phones; it shows the one-time code in a dialog, big and spaced to read out, with "Works once, for 15 minutes".

### Your night

Proposal 29, PR 3. The phone's half of [Your night](SERVER.md#your-night), and only ever the caller's own, is G-33
Your nights and G-34 Your night (sections below; Save picture through `$lib/night-picture.ts`). The old You scope's
nights card, its story page (`/settings/you/nights/:id`) and `$lib/night-story.ts` are deleted (ENC-YOU-090).

### Admin

`/admin` ("Server admin") is the host's admin, live on every box since ENC-ADMA-090; the old `/host` and `/metrics`
pages are gone, with no redirect.

**A-06 Admin home (#2081).** `/admin` is Admin home (`src/lib/admin/AdminHome.svelte`). It reads only the admin store. Needs you is the
server's list, put into A-06's order and words by `src/lib/admin/home.ts`; a seen ask leaves the list, and a TV
extra's row names the extra from its `label` copy key, never the key. **Hide on phones tonight**, **Show on phones
again** and **Mark as seen** show at once over the store until the channel's next delta, and their Undo is D-46's:
Show's Undo sends the server-signed `restore`, so the hider's name and time come back. Each Undo toast lasts 5 s
inside the server's 10 s window (ADM-SH-23), so a late tap still lands. A failed song's row ends ", picked {song}"
when the waiting turn swapped to another song (`failedSwaps`, kept in memory, so a restart forgets it). On a fixture box (`?at=` /
`?state=`) those writes stay on the page, because the real core never saw the fixture's warnings. The box's two
metrics numbers come from `GET /api/admin/metrics?days=7`, fetched on load and every 60 s
while the page is visible. As the prototype draws it: section labels condensed and secondary, the fixes and Copy
the `mini` 44 px buttons (its `.btn-sm`), paragraphs held to the reading measure, and All metrics in the add accent.
The fixture box's storage and open reports are the prototype's (22.8 of 150 GB free, three reports). The reports
row's **Open reports** goes to A-11's Reports. At a glance's Workers, Being made and Failed today say their status as
the row's helper line (SettingsRow `helperLine`), a StatusChip under the name, as the prototype's do, not as an end tag.
Less text (#3548): an item says only what its title doesn't (no line for No worker connected, the reports or
Everything is ready), Hidden on phones shows only when something is hidden (R5-97), and a running job has no
Running chip, as the section title already says so (R5-98). The making row's art takes `JobBrief.signColour`, the
song's own colour (#3964). First run shows until two steps are done and no song has been made (`showsFirstRun`, the
snapshot's `box.songsMade`); step 1's command goes once a worker is connected, step 3 is To do with a link to that
worker's Test this worker, and step 4 names the join address or says there is none yet (#5196). Step 4 stays To do:
the snapshot carries no join check until D-45 (#5287). First run ends on its note, "TV, sound and a test song: Room settings › Ready for tonight,
on any phone." The sub waits for the store (the server seed, see Admin store), so it never reads "0 workers" (#4893); the seed comes on a client navigation too, so signing in lands on a ready
home. The box's Room for songs is the snapshot's `freeGb`, "–" until the space check is read (#4991). The times
in Needs you tick every 60 s, and a hide from an admin with no phone names the box's admin (#4992).

**The admin route group (ENC-ADMA-001).** Everything under `src/routes/admin/` is one SvelteKit layout, so it ships
in its own chunks and nothing in the phone or TV groups imports it (the route-group walk and `tv-bundle` already
deny `src/lib/admin/**` and `en-admin`; `config/eslint-surfaces.mjs` holds `src/routes/admin/**` to ADM-SH-01).
`+layout.server.ts` is the session gate (`adminGate`) on every box: signed out, only `/admin/sign-in` and
`/admin/key` render, and every other URL, a not-yet-built one included (`[...rest]`), is a 303 to
`/admin/sign-in?next=…`; `requireHost` sends there too. `+layout.svelte` takes the
log link's `#k=` off the URL at component init (ADM-SH-14) and hands it to the sign-in page once through context.
A lost session's unsaved form goes through `src/lib/admin/draft.ts` ([The host key](SERVER.md#the-host-key)). Specs: `tests/unit/routes/admin/gate.test.ts`,
`tests/unit/lib/admin/sign-in-sequence.test.ts`, `probe/admin-shell.spec.ts`.

**A-04 Admin sign-in (`/admin/sign-in`, ENC-ADMA-504).** One card under the admin top bar (AdminShell `door`: no
nav, no dock, no "Signed in until", no socket), centred on a laptop and full width from the top on a phone.

- **The key form:** the field (password, Show/Hide), Sign in and the help link to `/admin/key`, with the expired
  banner ("Your session ran out", a title only) over it for `?expired=1`.
  - An empty submit only focuses the field. A paste past 512 characters is the wrong-key message with no request.
  - The form is `method="post"` and the key field has no `name`, so a submit before the page hydrates sends nothing
    (a 405) and never puts the key in a URL. Giving the field a `name` (for password managers, say) would send the
    key in that refused POST body instead.
  - A refusal is the one wrong-key line, the field `aria-invalid`, focused with its text selected. A 429 is
    `errors.rate_limited`, and anything else is "Couldn't reach the box · Try again", the key kept.
- **Success:** the toast "Signed in until {date}" at every width (the shell hosts the admin's toaster), and `next`
  replaces sign-in in history.
- **The log link** shows "Signing you in…" while its key is tried.
- **The guest panel (`?guest`)** shows first, signed in or not; the server lets it through signed in. It names the
  admin and nothing else about the box. I have the admin key drops `?guest` in place; signed in it is Open Admin.
- shortcut: no "This browser didn't keep the sign-in" line (A-04 §11's blocked-cookie case), and no parity run
  against the prototype (AT-10); `probe/a04-sign-in.spec.ts` runs `quality(page)` at the 7 sizes instead.

**A-05 Where's my admin key? (`/admin/key`, ENC-ADMA-505).** Static help in three step cards: read the link from
the log, restart for a new key, or set a fixed key. Signed out it is a door (back to "Admin sign-in"); signed in it
is a page of the shell under More (back to "Admin access"). It never has a key: its server load says whether the key
is fixed (`hostKey.mintedKey() === null`, signed in only), which adds "This box uses a fixed key, so a restart keeps
the same one." to step 2. The browser asks no admin API, because `GET /api/admin/link` hands back a minted key.

- **CommandBlock** (`src/lib/admin/parts/CommandBlock.svelte`, 00-shell §6): a mono command that wraps anywhere, with
  Copy at the end of its row (ADM-SH-22). On a secure page it writes the clipboard and reads "Copied"; with no
  clipboard (plain http, or a refused write) it selects the text and still reads "Copied". Either lasts 2 s. The sample
  log line has no Copy.
- shortcut: the sample shows the placeholder host, not the box's own join URL (§7's MAY), and there is no parity run
  against the prototype (AT-06); `probe/a05-key-help.spec.ts` runs `quality(page)` at the 7 sizes, signed in and out.

**A-11 Library (`/admin/library` and `/admin/library/reports`, #2089).** Every song the box has made, 50 a page from
`GET /api/admin/library` (D-46), with the phone's Library · Processing switch and Banned songs › in the head.

- **Songs:** the view chips (Songs, Lyrics reports with the admin channel's `openReports`), **Find a song** (server
  search, 150 ms debounce) beside **Look for new files** (`rescan`, "Looking…", then its toast), and the filter chips
  All, Needs a fix, Being made, Kept. `?q=` and `?show=` follow with `replaceState`, so a reload or a sign-in keeps
  them. Each row is the song's art, then its words (to A-12): the title, "{artist} · {length} · {size} MB" and tags
  only for exceptions (its state when not Ready, Kept, its open reports); then **Log** (A-24). What made a song is on
  A-12's head and its Log. The sub's "{n} songs" is the answer's `all`, the whole library whatever the filter. Show
  more reads the next page, and its Try again reads that page again. A failed new search or filter drops the old rows;
  a failed re-read keeps them under its error line (DL-BLD-305). The list re-reads every page shown when the tab shows
  again (`visibilitychange`, ADM-SH-19) and on `LIBRARY_CHANGED`
  (`$lib/admin/library`), which A-12's delete Undo sends, so a song deleted or put back on A-12 is right (§11). It
  also re-reads when a song joins or leaves the admin queue (§7), so Being made rows flip as their jobs move.
- **Lyrics reports:** the guests' open reports, newest first: "{title} · {what}" in the phone's report words, the note,
  who sent it and when, then **Fix the lyrics** (A-12) and **Not a problem** (`close`, a toast with Undo: `reopen`).
- Look for new files and Not a problem are off with the reason while the admin channel is offline.
- Rename, keep, delete and Make it again live on A-12; the seed's bulk bar, storage bar and Same song? are gone (their
  routes stay). Admin only, gated as A-12. Specs: `probe/a11-library.spec.ts`; the routes under the old rows'
  actions keep their own: `probe/library-manage.spec.ts`, `probe/remake-bulk.spec.ts`.

- shortcut: no Same song? screen (A-11's spec has none); its routes wait for one.

**A-12 Song fix (`/admin/library/[mediaId]`, #2090).** The head is the song's title with its state tag (A-11 §5's
words) and "{artist} · {length} · {made with}", from `GET /api/admin/library/{id}`; each open lyrics report is a
warn banner, "{name} reported: {what}" in the phone's report words, then `At "{line}".` when the guest reported from
`/turn` (the card's line as they tapped, #3632), their note and when. The prototype's two columns on a laptop:

- **Left, one draft (`LyricsFix`):** **Which lyrics** (radio rows, the sources the song has), **Timing** (a stepper
  in tenths, ±3 s: the server's `clampLyricsOffsetMs`, not the spec's ±5 s, #4864) and **Fix the words** (a field per line, the first 50 then Show all, which reads `?lines=all`).
  A song with no lyrics says why in one line (`lyrics.note`: offline, couldn't make out the words, or none found)
  and gives a **Paste the lyrics** box instead of the fields; Save sends its non-blank lines (#3544). The rows are `SettingsRow draft`: no Saving… or Saved per tap. **Save the lyrics** sends only what changed, in one
  `PUT /api/admin/library/{id}/lyrics { source?, offsetMs?, lines?, rev }` (`lyricsEdit`), then a toast with Undo;
  **Discard changes** puts the saved lyrics back. A refusal shows under the Save row (a `409 stale` is "Someone else
  changed these lyrics." with **Reload**, which reads theirs over the draft), which sticks to the bottom while
  a line field has focus; a re-time holds the draft while its job is in the admin queue. A save re-reads the detail,
  so the reports it closed (D-29) leave with their banners; a Timing save alone closes them too (#4994).
- **Make it again:** **Using** is a native select of the server's options (the profile, Best available, each online
  worker's own settings); Re-make the sound or the lyrics posts `…/remake`, and the toast says when it's held. With no
  worker online both rows say why they wait.
- **Loading:** six field skeletons until the song and its detail are in (§5). The report banners' times tick.
- **This song:** Rename (the title under it; a sheet, 1–120 characters, its Save waiting with `loading` and taking
  one tap, Undo restores the old title), Keep (a switch),
  Song making log (A-24) and Delete from the library (a confirm, then A-11 with a 5 s Undo; the server's window is
  10 s). A refused delete says why: a kept song, or one in tonight's line (#4994).
- **Unknown song:** S-03 in the pane: "Not in the library", with no button of its own: the page's ‹ Library is the
  way back (DL-BLD-91, #3394). Also when the admin detail is a 404 (a song in its delete window, or hidden) though the catalog read still has it. Any other failed
  detail read says "This song didn't load." with Try again.
- **Undo failures (ADM-SH-23):** every refused Undo, the lyrics' included, is the toast `admin.common.undoFailed`.
- **Offline (ADM-SH-21):** every write (Re-make, Rename and its Save, Keep, Delete, Save the lyrics) is off with
  `adminStore.offReason`; the draft and the log link stay.
- Admin only: the layout gate, then `requireHost`. Specs: `probe/a12-seed.spec.ts`, `probe/a12-song-fix.spec.ts`,
  `unit/lib/admin/lyrics.test.ts`.
- **Draft safety:** leaving with unsaved changes asks first (§5 Dirty), and a draft is stashed when the session
  goes, then comes back after sign-in (§6, `lib/admin/draft.ts`).

**A-17 Accounts (`/admin/accounts`, #2096).** Every saved account from `GET /api/admin/accounts`, last seen newest
first, 50 a page with Show more: the Singer chip (HOST when they're tonight's host), ADMIN when their login has admin
power, phones, password and nights kept, and last seen. The row links to its A-18, which holds admin power (§6: no
mutation here, #3873). Admin only: the layout gate, then `requireHost`. It reads its list again on `ACCOUNTS_CHANGED`
(`$lib/admin/accounts`), which A-18's merge and delete Undo send. Spec: `probe/a17-accounts.spec.ts`.

**A-18 Account (`/admin/accounts/[personId]`, #2097).** One saved account under its Singer chip, from
`GET /api/admin/accounts/{personId}` (D-46), in three groups. **Sign-in:** Sign out phones (confirm, no Undo; off at
no phones) and Reset password, whose one-time code (`POST …/reset-code`) shows once in a sheet, lives in the page's
state alone and is gone at Done. **Admin power:** the switch; on asks first and lists what it grants (R4B-01, the
toggle's `confirmOn`, which keeps its sheet open until the server says yes, for A-20 too), off asks only for your
own login, both Undo for 5 s, except off for your own login (it was confirmed, #4901 ruling) or from a login session
(power back needs the key); from a login session it can't turn on and
says the key is needed; tonight's host has the note that hosting gives no admin power. **Tidy up:** Merge (`?merge`
opens the picker over the page, so Back closes it, then a confirm; an admin account's needs the key, as the server's
#4529 gate does, and the confirm says whether its admin power is dropped or moves, by whether the other account has
a login) and Delete; each lands on A-17 with a 5 s Undo
(the server keeps it 10 s). Nothing is optimistic: each confirm waits on the server, a pending merge or delete says
so and reads the account again, and an unknown id says it was deleted. A fixture build falls back to
`accountsFixture` for the parity pairs. Admin only: the layout gate, then
`requireHost`. Spec: `probe/a18-account.spec.ts`.

- shortcut: the merge picker lists A-17's first 50 accounts; the head shows skeletons while it loads rather than
  A-17's row. Reset password is off, with its reason, for a person with no password: `POST …/reset-code` answers 409
  there, so a code to set a first password (§5) waits on a server change (ruled safer for now).

**A-19 Rooms (`/admin/rooms`, #2142, a P2 stub).** The open room from the admin store's `room`: its code as the group
title, people here, and the host with their locks (`lockLine` in `src/lib/admin/rooms.ts`, in `ROOM_CONTROLS` order).
With a host, **Release host** asks first and calls `POST /api/admin/rooms/{roomId}/release-host` (D-02); the room's
phones and TV hear `notice.release`, and the row reads No host on the channel's next patch. Its nav row is under
People. Admin only: the layout gate, then `requireHost`.
Spec: `probe/a19-rooms.spec.ts`. No spec file, so the admin INDEX row is the spec, with these calls: no Undo (the
release is final on the server, and the host takes host again from their phone), no "Later" banner and no Tonight
line (less text), no phase (the admin snapshot has none), and the note names no one.

**A-20 Admin access (`/admin/access`, #2098, D-30).** Admin only (the layout gate, then
`requireHost`); nothing on it is optimistic (ADM-SH-20). Four groups:

- **This browser.** A key session shows Signed in until… and **Sign out** (`DELETE /api/admin/session`, this browser
  only, to A-04 with "Signed out", replacing the entry so Back doesn't return). A login session (`adminVia` is
  `login`) shows that instead, with a link to You to log the phone out, since there is no admin session to end. With
  a login, **Use my login** (`PUT /api/admin/session/login`) asks with the power grants before on (`confirmOn`, a
  new SettingsRow toggle option beside `confirmOff`) and before off, and offers Undo. Turning it on needs the key.
- **Every admin phone and laptop.** The open count (`GET /api/admin/sessions/count`, a skeleton until it lands) and **Sign out
  everywhere**, which asks with that count and this device's name, then sends you to A-04 too.
- **The key.** `AdminLinkRow` (`src/lib/admin/parts/`) shows the link masked from the page load. **Show** and
  **Copy** ask `GET /api/admin/link` (admin only, `no-store`) each time; the full link lives only in the row's own
  state, dropped on Hide, after 30 s, when the tab is hidden and on leaving the page, and never goes to a store,
  storage or the URL. Copy copies while it stays masked; with no clipboard it shows the link selected. **Make a new
  admin key** always asks (C-SET-06), then the row resets to masked and the count refreshes. With
  `ENCORE_ADMIN_TOKEN` set there is no link and the button is off with its reason; the API answers 409.
- **Help** opens `/admin/key`, whose Back now returns here.

SettingsRow gains an `action` kind (one tap, busy until the server answers, no confirm) for Sign out. The device
name in the confirm is read with `matchMedia` on mount, never during SSR. Spec: `probe/a20-access.spec.ts`.

- shortcut: AT-08's parity is A-20's existing pair in the parity project, not this spec.

Dimmed copy on this page uses `--enc-color-text-dim`; `--muted` is the shadcn SURFACE alias (`--enc-color-surface-sunken`), never text.

**A-21 About this box (`/admin/about`, #2143, a P2 stub).** Read only: the version (package.json's) and the settings
only the server's environment sets, each value naming its env var: HOST and PORT, ENCORE_PUBLIC_ORIGIN, DATA_DIR,
MEDIA_DIR, whether ENCORE_ADMIN_TOKEN is set (never its value) and ENCORE_MEDIA_MAX_GB. The server load builds them
(`aboutOf` in `src/lib/server/admin/about.ts`). Its nav row is under Later; its More row under The box. Admin only:
the layout gate, then `requireHost`. Spec: `probe/a21-about.spec.ts`. Calls: no "Later" banner (it repeated the
sub), and no worker token row (core makes one when it is unset, so "Not set" would be wrong).

**A-22 Tag songs (`/admin/tags`, #3160).** Read-only, as the prototype's Later group has it: each READY song with
tags (`MediaRepository.allTags()`, one read), by title, its chips mood, then genre, then tag, and at most 50 songs
with "And N more" (`taggedSongs`, `src/lib/server/admin/tags.ts`). The head carries a Later tag and nothing else
(less text). No decades: Media has no year. Rows in the nav's Later group and on the More hub. Spec:
`probe/a22-tags.spec.ts`; the admin-dock 404 check now uses a made-up path, so no screen's build breaks it.

#### Admin store

**AdminStore and the admin channel (ENC-ADMA-002, 00-shell §4).** `src/lib/admin/store.svelte.ts` holds the
`AdminSnapshot` (workers keyed in a `SvelteMap` with `workerOrder` for the server's order; queue, Needs you, hidden
warnings, storage, room, TV extras, live test steps). Only `applySnapshot` and `applyDeltas` write it; components
read it and never copy it. `src/lib/admin/channel.ts` `openAdmin()` feeds it from `/ws?role=admin` through the same
`PartyClient` as the phone (`role: 'admin'`: hello with epoch and rev, resync on a gap or a new epoch, AR-25 backoff)
and the party coalescer with admin keys (`src/lib/admin/coalesce.ts`, 250 ms: at most 4 applies a second, the last
value per worker wins, patches merge). Two differences from the phone: a close **4401** is terminal
(`connection = 'expired'`, `onExpired` runs once, ADM-SH-13), and there is no `hb` liveness watchdog, because the
admin channel answers no `hb` (API-092).

- **Offline (ADM-SH-07, ADM-SH-21).** The store runs S-01's timer itself (`$lib/party/connection-banner`, shared
  with the phone): `banner` is `offline` 3 s after the socket goes, then `back` ("Connected again") for 2 s. While it is
  `offline`, `offReason` is `admin.conn.disabled` and every mutating control takes it through one call:
  `<Button {...adminStore.mutating()}>`, or `mutating({ disabled, disabledReason })` for a control with its own
  reason (offline wins); a settings row takes `disabledReason={adminStore.offReason}`. Reads stay on screen and
  nothing is queued. `src/lib/admin/parts/ConnectionBanner.svelte` is the plate, at the top of the page column.
  The banner already says "Reconnecting…", so the admin layout registers `offReason` with `setSaidElsewhere`
  (`src/lib/components/enc/said-elsewhere.ts`): a `Button` or `SettingsRow` whose reason is that one keeps it as a
  hidden `aria-describedby` only, and a row keeps its own helper (#4897).
- **Server seed (00-shell §1, §7).** `routes/admin/+layout.server.ts` returns `admin.seed`, the `AdminSnapshot`, on
  a signed-in page load (not a client navigation, whose store is already read); `openAdmin({ seed })` applies it
  before dialling, so the pages draw the box before the socket's hello and keep it if the socket never comes (#4893).
  shortcut: the store is a module singleton, so it is applied in the browser after hydration, not during SSR (that
  would share one store across requests); upgrade with a per-request store in context.
- **Fixtures (00-shell §7, GAP-A10).** In dev and `ENCORE_FIXTURES=1` builds an admin `?state=` (`first`, `offline`,
  `missing`, `testfail`, `storagelow`, `plainhttp`, `hidden`, `asked`, `expired`, `nolog`, comma-separated) makes
  `openAdmin` load `adminFixture()` (`src/lib/admin/fixtures.ts`, the prototype's admin-data) and dial nothing;
  other builds drop the module. `fixture-registry.ts` accepts the same names, so `?at=theo&state=first` is not
  refused. `nolog` changes no snapshot field (A-24's fetched log reads it). Spec: `tests/unit/lib/admin/store.test.ts`.
- **Signed in only.** The admin layout opens the channel and mounts the banner on a signed-in page only;
  a refused upgrade on sign-in would read as offline.

#### Admin shell

**The two shells on one URL set (ENC-ADMA-003, 00-shell §2 and §5).** `src/lib/admin/shell/AdminShell.svelte`
wraps every signed-in admin page, and the doors (`/admin/sign-in`, `/admin/key`) get its top bar
alone (`door`). CSS switches the shells at 60em, so crossing it keeps the route,
the scroll and an open sheet.

- **≥ 60em:** a sticky top bar (brand, the lock whose tip says "Signed in until …", Back to the party far right), the left nav (`AdminNav`, groups
  and rows in `shell/nav.ts`, the current row or its parent marked) and the detail pane.
- **< 60em:** the top bar, the page, and the dock: `StatusPill` over `AdminTabBar` (Status · Box · Songs · More).
  The dock publishes `--dock-h` (rem, a ResizeObserver) and the page pads its end by it. While a text field or
  textarea has focus the dock slides away and `--dock-h` reads `0rem`; checkboxes, radios and ranges don't count.
- **One read of the box.** `src/lib/admin/pulse.ts` is pure: `pulse()` gives the pill's level, its two lines, its
  short line (the Status tab) and its label; `badgesOf()` gives the nav's badges, `dotsOf()` the
  tabs' dots and their spoken words, `queueLine()` one job's line. `inputOf(adminStore)` names the store's fields,
  since `$state` fields don't spread. Spec: `tests/unit/lib/admin/pulse.test.ts`.
- **The box drawer** (`BoxDrawer`) is a tall ResponsiveSheet on a shallow `{ sheet: 'box' }` entry, so Back closes
  it; a link inside replaces that entry. Sections: workers, the blocked banner, being made, failed today, Admin key.
  Each worker row carries A-07's status word, Working and Idle too; the blocked banner is its title alone, "No worker
  online can download, split or time songs". A running job with no progress yet reads "{worker} · started {ago}" over
  a moving bar, here and on A-06, rather than a 0 % (#5202).
- **More** (`/admin/more`, `MoreHub`) is headed "Settings" with no sub: C13 navigate rows with the nav's badges. A row
  carries a helper line only when it is data (lean): Storage "{free} GB left", Rooms "{host} is host" or "No host".
- **Errors** render in the shell (`routes/admin/+error.svelte`), so a tab whose screen isn't built still shows the
  dock. Spec: `tests/playwright/specs/probe/admin-dock.spec.ts`.
- shortcut: the drawer has no Guests asked section (an `ask` item carries no name yet), no failed-today rows
  (`failedToday.newest` is untyped until D-46 fills it), and the More hub's Accounts row has no count line. Each lands
  with its source. The drawer's Admin key section links to A-20 instead of holding an AdminLinkRow, which needs the
  page load's masked link and `fetchLink`, not the store. Page heads and back links (ADM-SH-07, -09) are AdminPage's.

#### Admin metrics parts

**The parts A-23 and A-24 build on (ENC-ADMA-004, 00-shell §6),** in `src/lib/admin/parts/`, hand-built from tokens
as the prototype draws them. The `/components/enc` gallery shows them in its AdminCharts section.

- **`StackBar`:** one song's time split, against a shared `scale` so bars compare. It is one `role="img"` named with
  every part. A part's own words show inside it only while they fit (measured).
- **`SparkRow`:** a phone chart row, one button with a decorative sparkline. Its name is the title, the now line,
  the series in words (`words`, which the screen sets for its units), then "Open the chart".
- **`TrendColumns`:** songs per day, made solid and not made striped, with a legend word for each. One `role="img"`
  names every day.
- **`MetricsTable`:** a table on a laptop. At 44em and under each row is label and value pairs (`data-l`, the header
  kept for screen readers), and at 30em and under two pairs to a row.
- `dur()` (`src/lib/admin/format.ts`) writes a duration as `admin.common.dur` says.

#### Admin parts

00-shell §6's shared parts live in `src/lib/admin/parts/` and render in every state on the gallery's **Admin parts**
section (`AdminParts.gallery.svelte`; spec `tests/component/admin-parts.spec.ts`, quality and axe at 390, 1280 and
320). Copy is the admin catalogue's (`admin.parts`, `admin.workers`, `admin.common`).

- **`AdminPage`** is the page column (at most 897 px; `wide` for tables and charts) and its head: the h1 in the sign
  face takes focus on every route change with no scroll, the window goes to the top, and the document title is
  "{title} · Server admin · Encore" (ADM-SH-09). An optional sub line, back link and trailing chips. `songsSwitch` is
  the phone's Library · Processing switcher (A-11), hidden at ≥ 60em, where the nav has both.
- **`StatusChip`** is C15's `Tag` with its state's icon: `ok` tick, `warn` and `no` alert, `info` info (or the spinner),
  and `off`, the one state C15 has no variant for, the neutral Tag with a clock.
- **`NeedsYouRow`** is C12's row with the admin's states: the chip says "Ready", "Check", "Not ready" or "New".
- **`WorkerRow`** (A-07) is one link per worker: `DeviceBadge` (GPU or CPU, hidden from screen readers), name and
  id, status (Working, Idle, "Offline · last seen {ago}", Model missing, or Has a problem), the Now line, a chip per
  job (off, or "· when it's back" while offline), and the "{n} changed from default" badge (or "Needs an update" for an outdated worker). The machine facts are the
  worker page's Machine card (R5-99). The badge and chevron sit centred at the row's end, and wrap to their own line
  when the text needs the width (the phone). `compact` (the drawer's) drops the Now line and the job chips.
- **`ErrorLine`** is a worker's error in mono, clamped to two lines; "Show the whole error" shows only when the clamp
  cut it (R4B-05).
- **`FilterBar`** is a list's filter card (A-23 §3): title and count (`{id}-n`, for a field's `aria-describedby`),
  the `primary` filter always shown, then `more` inline on a laptop or in "More filters" on the phone. The fields are
  the screen's own snippets. A-23's Filter card is built on it.
- Empty and first-run blocks are C16's `EmptyCard`. 00-shell §7's region error ("Couldn't load this · Try again") is
  built with the first screen that fetches a region.
- **No secrets.** `tests/unit/lib/admin/no-secrets.test.ts` fails on anything key-shaped (32+ base64url characters
  mixing cases and digits, as a minted admin key is) in the admin code, its catalogue or its fixtures.
- shortcut: the parts one screen owns (`JobCards`, `QualitySlider`, `ModelPicker`, `AdminStepper`, `TvExtraRow`,
  `CommandBlock`, `AdminLinkRow`) land with that screen.

#### A-07 Workers

`/admin/workers` (#2082) lists every worker from the admin store, one `WorkerRow` each, in one list card with a
hairline between rows. An offline row is dimmed.

- **Order:** online GPU, online CPU, then offline by last seen, newest first (`src/lib/admin/workers.ts`).
- **Sub line:** the summary, the same as A-06's.
- **WorkerRow, as this screen asks:** the job chips carry their icons (tick, × when off, clock "· when it's back"),
  and the Now line says what the job does ("Splitting the voice").
- **Blocked banner:** its title alone, shown when the workers there are don't cover a job. With no worker at all, the
  pill says it, and the page has no sub.
- **No workers:** the copyable `./dev.sh compose --stems up -d` (the Quickstart's, run from the repo root) and the address and token a worker elsewhere needs.
- **The token, masked:** shown only as `---- {last 4}`. The admin snapshot carries `box.workerTokenTail`, read by
  `workerTokenTail()` the way the gate reads the token, so the full token never reaches the page, its HTML or the
  snapshot, and only an admin gets the snapshot. Copy copies the command, never the token.
- **Fixtures:** in a fixture build, an `?at=` with no admin `?state=` loads the default admin box, the prototype's
  `?at=theo`. A job turned off isn't a model override, so Old mini differs in none.
- **Kept against the prototype:** the machine line has no OS hostname (DL-OWN-09), and the Now line's title isn't
  italic, since the app ships no italic face and turns off synthesised styles (`base.css`).

#### A-09 Model profile

`/admin/profile` (#2085) is what every worker does unless its own page changes it. The page load reads
`profileView` (no skeleton), and each row saves on change with `PUT /api/admin/profile`, rolling back on a refusal.

- **The job cards:** A-08's rows without the worker-only ones (no On/Off, no steppers, no Device). The Stem card adds
  **Make a better copy later** (`stems.autoUpgrade`). The model rows are A-08's `ModelPicker`.
- **Usage words:** each line's last line, in the info colour, "{k} of {n} · {c} set their own", " workers use this" read
  only by screen readers, and only when the workers differ (R5-105, `usageDiffers` and `usageParts`,
  `src/lib/admin/profile.ts`). The server counts them, and the page re-reads them when a worker's `differs` changes
  (AR-12). On a fixture box they are counted from the fixture's workers (`profileUsageFixture`), as A-15's sources are.
- **No online worker has the default:** `noneHave` checks the online workers' catalogues. When one reported the list
  and none has the model, the line says so instead, and the picker sits on the amber `missing` plate (#4868).
- **The sliders:** Quality vs speed over the stems steps and Lyrics reader quality over `ASR_STEPS`, as A-08's.
- **Rooms:** a radio group for `maxQualityRank`: No limit, then the ranks of Demucs fine-tuned and Demucs.
- **Which worker gets a job:** GPU first (a toggle), and the CPU fallback in minutes, 1 to 10 (`cpuFallbackAfterSec`).
- shortcut: the room's Quality row moves here in the A-09 switch PR.

#### A-13 Storage

`/admin/storage` (#2091) is how much room is left for new songs, what is using it, and one action, Clear space.

- **The sub, the meter and the low banner:** they read the snapshot's `storage`, the same numbers the phones' "Room for
  new songs" check uses (`subText`, `meterPct`, `src/lib/admin/storage.ts`). With no cap the sub drops the cap and
  there's no meter; a disk that fills before the cap says so. The snapshot's free space is the space check's, and
  the list's `GET` fills in the rest; the low banner follows the live snapshot (#4991), so it shows when that `GET` fails too (#5283). The low banner names who hid it from the phones.
- **What's using space:** `GET /api/admin/storage`'s parts, with four skeleton rows until it answers. A part to keep
  carries the Back up tag (data loss); the others have no tag, and Lyrics and song facts no helper (R5-110, one
  helper per row).
- **Clear space:** C13's destructive row, plain (`plain`), and its danger confirm, with the server's own figures; the
  row is off until those figures are read.
  A `409 stale` closes the confirm (Confirm's rule), so the page reopens it with the fresh figures. A partial clear
  says some couldn't be cleared.

#### A-14 Network and joining

`/admin/network` (#2092) is the address on the TV's QR and whether phones can reach it.

- **The checks:** on open and on Check again, the page runs the box's own check (`POST /api/admin/network/check`) and
  this browser's, a `no-cors` `HEAD /api/ping` on the join address with a 5 s timeout (`browserReaches`,
  `src/lib/admin/network.ts`). With no join address there is no check and no QR: the row says "Phones can't join
  yet" and names `ENCORE_PUBLIC_ORIGIN` (#5197). Only this browser's answer gets the "this browser" lines; when the box reached itself
  and this browser couldn't, the line says so. The https check names who hid it from the phones. Opened offline, the
  reach row is Off (Check again's reason says why), not "Checking…", and the check runs once the box is back (#4899).
- **Join address:** a radio per offered address, shown only when there's more than one; a pick is a `PUT` with Undo
  (a second `PUT`, D-46). With one address, the QR card carries it. A proxy address stays a radio once another is
  picked (#4899); Forget the proxy address under the radios, behind a confirm, then takes it off (`DELETE`).
- **How guests join:** the room's code and its QR (C14, the TV's join link), and Make a new one on a danger row
  behind its confirm. With no room open, only that row says so.
- **No preview gate:** it ships after the admin switch.

#### A-23 Processing metrics

`/admin/metrics` (#2099) is how fast songs get made, where the time goes, which worker and model did what, the queue
right now, what failed, and the trend. It reads `GET /api/admin/metrics` and `…/metrics/failures` with the filter, every
60 s while the page is visible and never while a request is out; the queue is the admin store's.

- **The filter:** Date range (Today, 7 days, 30 days), Worker, Model and Job type, kept in the page's query with
  `replaceState` (`readQuery`, `pageQuery`, `apiQuery`, `src/lib/admin/metrics.ts`). A change keeps the old numbers
  dimmed until the new ones land. Download CSV fetches `metrics.csv` with the same filter and saves it as
  `encore-attempts-{days}d[-worker][-model][-type].csv` (`csvName`).
- **Laptop (60em and up):** Filter (the range on a row of its own below 70em, from 70em the rest after it in its
  row, the range's column at least its own min-width, #4730; kept against the prototype, whose range runs under
  Worker, so at 1280 the attempts count fits beside Download CSV), Overview, Where the time goes (`TimeGoes`), By worker and by model (`WhoTables`), Queue right now, the newest
  12 failures and Trends.
- **Phone:** About folded, Overview first, then the range with More filters and CSV folded, four sparkline rows that
  each open their chart in a sheet (`?chart=`, a shallow entry, so Back closes it), the queue and the newest 5
  failures. The sparklines read at least a week, so Today fetches a second, 7-day answer for them.
- **Every width (#4333):** the date range is a pill bar whose parts share its field equally, so it spans its own row
  below 70em; the Overview is the prototype's `.facts` grid (1 across at 390, 3 at 768 and 1024, 5 at 1280); the
  folds' summaries (About these numbers, More filters) read as links. Inside each step keeps #3879's Details row.
- **Failures** (`FailureList`): each failed or retried attempt with its error line and Re-make
  (`POST …/library/{id}/remake`, `what: 'auto'`). Re-make only applies to a song that was made once; for a first make
  that failed, the toast says to pick it on a phone. Show all opens every failure in a sheet, 50 at a time. A song
  that gave up has `failLine` (the same words as A-06 and A-24) under its last try, from the row's `failure`.
- **Titles and bars** link to the song's log (A-24).

#### A-25 TV extras

`/admin/tv-extras` (#2144) is one switch per listed TV extra (D-48), every one off until the admin turns it on.

- **Rows:** `extraRows` (`src/lib/admin/tv-extras.ts`) turns the catalogue and state into one C13 toggle row per
  listed def, in catalogue order, with its budget as the group's footnote (a zero part left out); "On since" is cut
  (DL-BLD-312), though the box still sends `onSince`. Only an auto-off
  row has a chip: the switch already says on or off. An unlisted key (`music-video-bg`) draws nothing. Copy comes from each def's label key.
- **On and off:** on asks first with C13's `confirmOn` and waits for the box (ADM-SH-20); off saves at once. Each
  toast's Undo writes the other way without asking, for 5 s (DL-BLD-301). The skeleton waits 300 ms (S-04).
- **Auto-off:** the row's switch reads off and its chip says "Turned off automatically"; a warn plate says only where
  and when (the screen by the name it reported with, its id only when neither is known) with **Turn it back on**,
  whose confirm adds the same. A reload of the screen it names puts the row back to On, or passes it to a screen that
  still has it off; an admin's own Off stays (#4904 ruling). The state is live on the admin channel; the catalogue is
  read once from `GET /api/admin/tv-extras`.
- **Less text:** the sub says once what an extra is and that the TV may turn one off, so §8's intro paragraph, the
  plate's title and the confirm's stutter sentence are not drawn.
- **No TV:** an info plate, with every switch still working (the flags are the box's).

#### A-15 Sources

`/admin/sources` (#2093) is where songs and lyrics come from, and whether they work now, as the workers report it. It
reads `GET /api/admin/sources` on load and again when the tab shows again (ADM-SH-19), and changes nothing.

- **Audio:** one ticked radio row, YouTube (yt-dlp), the only source today.
- **The two checks:** `NeedsYouRow`s. YouTube names the workers that checked at start (up to 3, then "and {n} more")
  and the last 429 refusal; a worker's warning makes it the `no` row with an ErrorLine. Lyrics turns `warn` when no
  provider answers. "Checking…" with a spinner until the answer; with no worker, one `off` row.
- **Set on each worker:** MusicBrainz, offline mode and the lyrics provider URLs, with their env names in mono
  (`envRows`, `src/lib/admin/sources.ts`). Workers that agree show one value; when they don't, "Differs" and one line
  per worker. A value no worker has reported reads "–".
- **A fixture box:** the real core never saw its workers, so `sourcesFixture` answers for them, as A-08's settings do.

#### A-24 Song making log

`/admin/metrics/[mediaId]` (#2100) is one song's history of being made. It reads `GET /api/admin/metrics/songs/{id}`
once on open and again when a queue job for the song leaves the admin store's queue.

- **Runs** (`runsOf`, `src/lib/admin/song-log.ts`): attempts grouped by `processingId`, newest run first, each oldest
  attempt first. A run is ready when the last try of each step it has is ready (`reached`). A run with a queue job
  reads Being made; a queue job after a finished run is a new Being made run. The 10 newest runs show, then Show older
  runs. The log holds finished attempts only; the Now banner says what is running.
- **Layout:** under 44em each attempt is a card (the step and result chip on one row, Worker and Model full rows,
  Waited and Took side by side, the error full width). From 44em it is a table per run. A model id breaks only at `_`.
- **Worker cell:** the worker, device and threads, then a muted line (`settingsLine`) of the boot settings that step
  used, from the attempt's stamped hello profile (`AttemptRow.settings`: jobs at once on every step, demucs's on
  stems, whisper's and voice detection's on lyrics), one group per engine ("whisper int8, 4 threads, batch 4 by
  hand"). A value in `handSet` says "by hand" where it stands, and an unmarked one was picked. Jobs at once shows only
  above 1, the warm-up only as "no warm-up" when it did not run (that step paid its model loads), and a hand-set
  device, backend or threads gets a short tail. A download at one job, or an attempt from a
  worker too old to say, has no second line.
- **Couldn't be made:** `failLine` (`src/lib/admin/fail.ts`), "{Job} on {worker}: {reason} · {singer} kept their
  spot", the same line as A-06's Needs you item; the lean pass (#4107) cut the longer sentence. The server
  names that run's first failure, not the hung retries after it.
- **Re-make** POSTs `…/library/{id}/remake` (`what: 'auto'`), as A-23. It is disabled offline. **Fix this song** opens
  A-12.
- **Unknown id:** S-03 with Back to Processing metrics. A fixture build's `?state=nolog` shows the made-before-the-log
  card (`fixtureNoLog`, inside `__ENCORE_FIXTURES__`).

#### A-08 Worker detail

`/admin/workers/[workerId]` (#2083) is one worker. Its head (name, id, status, machine) and the offline banner come
from the admin store; its job types, overrides and last 10 jobs come from `GET …/workers/{id}/settings` and `…/jobs`.

- **A job type on or off** is the card header's switch (R5-100, `src/lib/admin/parts/HeadSwitch.svelte`, named "Let
  this worker …"), and saves on change with an Undo toast. When this is the last online worker that
  does the type (`lastOnlineFor`, `src/lib/admin/worker.ts`), turning it off asks first (R4B-02), and the box reads
  blocked: `blockedTypes()` leaves out a worker the type is turned off for, as routing does.
- **Rename** (a sheet, 1-24 characters), **Reset {n} to default** (each override's `DELETE`, Undo puts them back),
  and **Forget this worker** (offline only, a confirm, then A-07 with a 10 s Undo, D-46).
- **Test this worker** is disabled offline, with no note of its own: the offline banner's line is its description. An
  open sheet stays open when the worker drops, and reopening after a finished test starts fresh (#4993). It links to `?test`, which
  is **A-10's sheet** over this page (#2086, `src/lib/admin/parts/TestSheet.svelte`):
  - **The run:** Start POSTs `…/test`, then the steps are read back from `…/test/{testId}` each second until core
    runs none (shortcut: polled until the admin socket carries `admin.test`).
  - **What each step shows:** what core recorded for it (`testRows`, `src/lib/admin/test.ts`). Every step reads the
    sample itself, so a step after a failure still runs. The result names the first failed step.
  - **Closing never stops a test:** its id stays in `testing`, so reopening carries on.
  - **Done** goes back to the Test button, and **Change the model** goes to the Stem model row. × and Done are
    `history.back()` when Test opened the sheet; a cold load at `?test` replaces its entry instead.
  - A running step reads "Running… {t}" from its 10th second, counted from when the page saw it start.
- **The job cards' rows** save on change and roll back on a refusal (C-SET-01):
  - Download: the audio source and Downloads at once.
  - Stems: the Faster ↔ Better `QualitySlider`, the Stem model picker, Songs split at once and the device.
  - Lyrics: Lyric timing, and the aligner and Whisper pickers.
  - A row the worker sets for itself says "Changed from default · Reset" as its last line, under the helper with no
    divider (the prototype's `.setr .tx`); the normal case has no line (R5-103). A pick equal to the main settings'
    still reads so: it is the worker's own until Reset (#3703). Reset is one `DELETE`, and its Undo puts the
    override back.
  - A job turned off dims its card's rows after the first (the prototype's `.setcard.off`, SettingsGroup `dimmed`).
    Audio source's helper is the link **Change on Sources** (A-15).
- **Last 10 jobs:** today's rows sit under one "Today" header, each with its clock; Ready is the bare tick with no plate, its
  word for screen readers (R5-104, StatusChip `iconOnly`), and Failed and Retried keep theirs.
- **Pickers:** C13's select row opens a sheet of choices. A model whose weights aren't on the worker is listed but
  disabled, "Not on this worker" (`stemOptions`; a select option can be `disabled`).
- **Stems pairs:** only the profile's built-in, live-selectable ones. A refused save (`422 model_missing`) rolls the
  row back and says "{worker} couldn't load {model}"; the worker's own error line, when it sent one, is an
  `ErrorLine` under the card until its next save. A worker gone before it was asked (`503 offline_worker`) says
  "{worker} went offline". A slider step on a model the worker lacks isn't sent: it rolls back with "{model} isn't
  on this worker" (#4993).
- **The slider:** its readout between Faster and Better and its thumb's `aria-valuetext` say the same ("Balanced ·
  HT-Demucs FT", or "Custom · …"). A model on no step puts the thumb on the last step ranked at or below it
  (`nearestStep`), as the prototype's.
- **Off for the worker's job, the toast's tail** "its current song finishes first" shows only when the job it runs
  now is that type.
- **Dimmed controls** say why on a tap, Reset's included (`tapReason`). The offline line's "{ago}" ticks.
- **Status:** the model-missing problem is "Model missing"; a problem with words of its own shows them (`missingModel`).
- **`ModelPicker`:** under 60em C13's select row, whose sheet has "Reset to the default" once overridden; from 60em
  a native select. Each width's control is `display: none` at the other, so only one is in the a11y tree.
- **The Whisper reader** has its own five-step slider (`ASR_STEPS`).
- **Warnings:**
  - A model needing more GPU memory than the worker has asks first ("Needs about {need} GiB; this GPU has {have} GiB",
    `tooBigFor`); cancel keeps the old model.
  - A CPU worker's Whisper medium or large-v3, or Roformer, is tagged `warn` "Slow on CPU" (`slowOnCpu`).
  - A worker with the model-missing problem gets its Stem model row on the warn plate with the helper "Not on this
    worker. Pick one it has." and no badge (less text).
- **Changed from default · Reset** sits under a picker's helper from 60em, and under the row on a phone
  (`ModelPicker`'s `children`).
- **Device:** its helper names `ENCORE_DEVICE` only when the worker says the variable picked it (`device.fromEnv`);
  else "Picked by the worker".
- **Machine:** Device, GPU memory, CPU, Memory, Worker version and Runs in. Runs in is Docker, Podman
  or Directly: the worker
  checks for Docker's or Podman's marker file and sends `host.container` in its hello, and core keeps it with the
  saved hello. An older worker sends none, so the row says "none".
- **The head's sub:** the platform string alone. The prototype leads with the OS hostname, which is never sent or
  stored (DL-OWN-09), so the parity pairs mask the sub.
- **Last 10 jobs:** each row says "{job name} · {model} · Whisper {reader} · {when}", newest finished first (D-46).
  Its time is the shared `dur()` (A-23 §8), and the row opens the song's log (A-24).
- **Fixtures:** in a fixture build, a fixture worker's settings (which the real core never saw) are
  `workerSettingsFixture`. The admin store's `fixture` flag says when. On a core with `ENCORE_FIXTURE_JOBS=1`, the
  fixture door answers a worker's `…/jobs` from the prototype's job log, as it does the metrics.

#### A-16 Song-making rules

`/admin/rules` (#2094) holds the limits that keep workers from being swamped and the party from overflowing. Each row
saves on its own through `PUT /api/admin/rules` (C-SET-01), with its toast.

- **Songs per singer being made at once:** a C13 stepper, 0 ("No limit") to 20.
- **Most phones in one party (D-18):** 0 ("No limit"), then 4 to 40. The stepper's `gap` skips 1–3, so Fewer from 4 is
  no limit and More from no limit is 4. The helper says "{here} of {cap} phones connected to {code} now" (phones connected now, not everyone who joined) from the admin
  snapshot's room, and nothing when no room is open. When `ENCORE_MAX_PHONES` sets the cap the row is `info`, with the env line as its
  helper (C-SET-04 cuts a value past 20 characters); the core refuses a write with 403.
- **Better copies:** the toggle is the model profile's `stems.autoUpgrade`, the same field as A-09's "Make a better
  copy later"; "Which model" opens A-09.
- **Old songs** (titled apart from its row's "Re-make old songs", #4731): the row reads `…/remake-bulk/preview` (`bulkRow`, `src/lib/admin/rules.ts`). One old model is
  named and sent; several read "older models" and send `null`, and the confirm lists each model with its count (§4,
  #4900). A confirm with the server's count ("1 song" for one), then "{n} re-makes queued"; the POST is always what that confirm counted. Until the count is known (a preview that didn't answer) the
  row is off, and with nothing to re-make it says why; when no worker can separate now (none online, or
  none of them takes stems: `blocked`) the confirm adds "No worker can take them now."
- **A fixture box:** `remakeFixture` stands in for the prototype's 15 old songs. The rules themselves are the box's.

#### A-26 Banned songs

`/admin/banned-songs` (#2282): the songs nobody can queue on this box and the lines a refused phone shows (D-49). The
laptop nav has it under Songs; on the phone, Library's header link **Banned songs ›**. Fetched, not live: the page
reads `GET /api/admin/banned-songs` again after each of its own writes.

- **Banned on this box:** Sweet Caroline first, never removable; its one control is an **Allow** switch (#3583), off
  by default, one `PUT …/builtin { allowed }`. On, its line says "Anyone can queue it." and phones search
  and add it with no popup; a Ban on it in the sheet turns the switch back off. The admin's bans follow,
  newest first, each with **Remove**; its toast's Undo bans the same title and artist again. Under the list, while
  the admin has none, "Nothing else banned. Brave." (DL-BLD-83: it sits under the built-in row, #4896).
- **Add a song:** a sheet over the library search (D-36, `part=library`). An admin session that isn't a guest in the
  room may search the library this way (SERVER.md, Song search). Each result ends in **Ban**, **Banned** or the locked
  **Built in** (`banEnd`, `src/lib/admin/banned.ts`). Ban is one `POST { mediaId }`, with Undo.
  A Ban or an answer of `duplicate` (banned meanwhile; done, no toast) marks every result with that ban key Banned
  (`markBanned`), so a live and a studio take both say so (#4905).
- **What the phone says:** the pool, each line with **Remove** (off on the last one, with the reason), an input of at
  most 60 characters with **Add line** (trimmed; empty or a duplicate sends nothing, `withLine`), and **Back to the
  default lines** behind a confirm. Each change `PUT`s the whole list; removing and the reset have Undo.
- **Offline:** every Ban, Remove, Add line, the reset and Allow are off with the connection's reason.
- **Less text:** the built-in row drops "Built in." (its chip says it), the empty state drops its body (the button
  says it), and the pool's helper drops "Sweet Caroline keeps its own." (the built-in row says it).

### The /components gallery

`/components` renders every shared component in every state it must survive, side by side, so a state that
deliberately renders NOTHING can be judged as intentional — which is what its captions are for. It is
dev-only and absent from the build: its routes are `+page.devsvelte` shells, an extension only `vite dev` adds
to SvelteKit's route files (`vite.config.ts`), so production has no route, client node or CSS for it and
answers a 404 (#1143). The stories themselves are `src/lib/gallery/*.svelte`, so they are linted and
typechecked; `tests/unit/routes/dev-only-routes.test.ts` and CLAIM 13's build check keep them out of the build.
It is also load-bearing test infrastructure: several guards read its source as a fixture, so it is kept out
of the build rather than deleted, and a
fixture removed from it takes a guard's subject with it. Frames that exist to be compared are pinned
(`playing={false}`, an explicit position) because a running demo clock makes two frames incomparable, and
colour props in it are fixture DATA — a person's chosen accent — never theme tokens.

### Route groups

The redesigned phone screens live in two route groups (01 §3, ENC-SHELL-001); the old `(phone)` group is gone (#2177).
`(client)` holds the joined phone's pages and `(moment)` the full-screen moments: join, the turn, ended, removed. Both
layouts mount `src/lib/client/shell/EncShell.svelte`: the page's root, the phone
faces and glows, the night's phase, the S-01 banner's slot, and the Toaster (S-05, below). `connectParty()` opens the
page's one `PartyClient` over the `party` store (`src/lib/party/store.svelte.ts`). Both groups call it, and the second
call gets the first client, so moving between them never redials (AR-09). A page loads each sheet with
`lazySheet(name, () => import(…))` (`lazy-sheet.svelte.ts`), so the sheet's chunk is fetched when its shallow entry
opens and not with the page (AR-08). A chunk that fails to load shows the fail toast "Couldn't load this". Its Try
again reloads the page, because a browser keeps a failed `import()` failed for the page's life. The groups' route files
follow the client import rule (AR-06): nothing they reach is admin or TV code. EncShell sets each screen's `<title>`
from `shell/screen-title.ts` (SC 2.4.2, #4686), which the route announcer reads on every move. A new page adds its route
id there, and a unit test fails until it does. A sheet or the drawer keeps the title of the page under it, so G-10
opened from a search row reads "Search" and then its own title as the dialog takes focus (kept, #5254).

**Every phone screen has switched (DL-BLD-58, PH-01).** Both groups are live for everyone: CLN-001 (#2177) deleted the
preview gate (`lib/server/preview-ui.ts`, its `SWITCHED` list and `ENCORE_PREVIEW_UI`) once its list held every
path. The old `/settings` room pages are gone (an old URL is a 404, 01 §2.5).

**History (01 §6, ENC-SHELL-002).** Screens move through `src/lib/client/shell/history.svelte.ts` and never call
`pushState` or `goto` for an overlay themselves:

- `finishMoment(url)`: a finished moment (join done, the song ended, left, removed, the night over) replaces its entry,
  so Back never reaches it (AR-30).
- `openSheet` pushes a sheet's shallow entry, and `swapSheet` replaces the open one (AR-32).
- `openDrawer(at)` pushes `/now` or `/line` (AR-33). `closeOverlay()` takes the entry back.
- A confirm or event sheet is no entry at all. It holds Back itself while it shows (`holdBack`, `Confirm` does), and
  the shell's sheet host (`useSheetHost`, in `EncShell`) cancels that Back and closes the newest one, so the URL stays
  (AR-34). Screens register nothing. Only a Back within the app can be held: on a page opened cold, Back leaves as the
  browser does.

`lazySheet` loads a sheet's module with `load()` (a confirm) or `open(path)` (a sheet with an entry).

Both groups' loads run `guardLoad` (`src/lib/server/route-guard.ts`), which reads the URL, so it runs on every move, Back
and Forward included. Its pure `guardRoute` sends a finished moment's URL where it belongs (AR-31): `/join` while joined
goes to `/`; `/turn` with no turn of yours goes to `/`; a room route (AR-31a) after you left goes to `/join`, and after
the night ended to `/ended`; `/removed` in the room and `/ended` with the night on go to
`/`. The `/you/*` routes are yours, so they stay reachable. shortcut: the night never ends until D-39.
`guardLoad` decodes the path as the router does before it asks, so `/%6Cine` is guarded as `/line` (#3890).

SvelteKit writes no history for a Back or Forward, even when the guard redirects it, so the entry would keep the
finished moment's URL (Discover at `/join`). Both group layouts call `useLandedUrl()` (`shell/history.svelte.ts`),
which replaces that entry's URL with the one the page landed on. A shallow entry (Search's `?q=`, `/now`) pops to its
page's own URL, so only a move that landed somewhere else is rewritten.

A Back or Forward onto another document's entry runs no load at all: the browser serves that page from its cache, as
the guard answered before. The (moment) pages are `no-store`, so the browser asks again. The (client) pages stay
cacheable so the service worker can keep them for offline, so their layout calls `invalidateAll()` on such a return
(`cameBack` in `shell/back.ts`, on `afterNavigate` and on a `pageshow` from the back/forward cache), while online.
Without it a phone removed since saw the room again (QA-11).

### The /components/enc gallery (A-03)

The redesign's gallery (DS-25), beside the old one and dev-only the same way. Each component has one section
file, `<Name>.gallery.svelte`, next to the component anywhere under `src/lib/`; it exports a module `meta`
(`id`, `title`, `surfaces`) and renders the component's states. `Frame.svelte` finds the files with
`import.meta.glob`, so adding one adds its section with no other edit. `src/lib/gallery/enc/registry.ts` lists
the parts due at GATE-2 (DL-BLD-05); one with no file yet shows as Pending. `/components/enc/frame` renders the
sections for one frame (`?frame=phone|wide|tv&phase=…&motion=reduce&section=<id>`): app parts at
390 / 1280, TV parts only at 960 × 540 (DL-BLD-08), admin parts (`surfaces: ['admin']`: AdminParts, AdminCharts)
only when asked for by id, so a guest frame carries no admin copy. `/components/enc` puts that page in an iframe of
the frame's size, with toggles; its Section picker lists every section file's id (`sectionIds`), not only the
GATE-2 ones. A section's fixtures are drawn as its screens draw them: the screen's props and its catalogue copy.

### Toast with Undo (S-05)

C9's `toast` (`src/lib/components/enc/toast/`) on the new screens. There is no swipe to dismiss (§6): a toast goes by
its timer, its action or a newer one. It leaves in place by opacity (`ui`, `easing.in`, §9). A mouse over it holds it
as focus does, and leaving starts its whole time again (§5, #4990).

- **Where it sits** (`place.ts`): in `(client)` just above the dock (`--dock-h` + `space.xs`), or above the drawer's
  top edge while it's open (one too tall for that gap starts `space.3xs` under the screen's top and covers the
  drawer's top: `place.ts` gives the room, `EncToast` drops by what it lacks, R2-26); in `(moment)` at the top, under the moment's top row (`space.xs × 2 + size.action`, `place.ts`),
  clear of Start and I'm in, and lower by a moment's own
  `--enc-toast-drop` (G-02's code boxes, so "You left the room" never covers them, #5194). On phone and tablet, a
  toast that shows while a sheet is still up (G-15's Saved to, G-32's Username changed) goes to the top too, so it
  never covers the sheet's footer button. A sheet is up when it's on a history entry (`page.state.sheet`) or is a
  confirm or event sheet with none (`heldSheets`, `sheet/back-hold.ts`). A toast keeps the place it was shown in until
  it goes (`liveToast` in `toast.ts`), so a sheet closing under it doesn't move it. Both `offset` and
  `mobileOffset` are passed, because under 600 px sonner reads only `mobileOffset`. On a tablet it is centred and
  1.3 phone columns wide (less `space.sm` each side), however short its words. Wide (≥ 64em, ENC-WIDE-003) puts it above the strip at the page content's lead, the pages'
  own `max(space.xl, (column − content) / 2)` past `--enc-rail-w`, and 1.3 phone columns wide (at most the column
  less `space.sm` each side), as the prototype's; the column is the width less the rail and, while it is open, the
  side panel. The `(client)` layout sets the rail's width on the toaster as on the page (0 where no layout sets it).
  Not done yet: the keyboard's (visual viewport).
- **Undo** (`client/shell/undo-sender.ts`): a line Undo goes through the ops queue's `line.undo`. If the song on
  stage changed since the toast was made, it reads "Too late to undo: the song has changed." and sends nothing
  (R3-01). A playlist, crate, person or screen Undo posts its token to that thing's `…/restore`; a `410` is too late,
  and any other failure is the toast's Couldn't save. A removal's toast leads with the minus icon, and a TV line
  sits under the message, indented past the icon (`RunOptions.icon`, #4479).
- **Offline** (§6, #4931): an Undo that needs the box is disabled, described by "Changes wait until you're back.",
  and nothing is queued. A `local` Undo marked `offline: true` stays live: an op the queue holds (the ops sink's
  inverse) or this phone's own state (Hide for me, a duet No's hold).
- **Focus**: a toast never takes it. Escape, Undo or the action closes it and gives focus back to where it was
  before Tab moved in, else to the page's first heading.
- **Read out**: the toaster's two hidden regions read every toast out. They are in the page from boot and only their
  text changes, since a region mounted with its text is not announced: `data-region="toast-live"` (polite) for most
  toasts, `data-region="toast-alert"` (assertive) for a failure and for an Undo that fails in place. The toast on
  screen is no live region: our toast has no role, and sonner's list and item are quietened as they mount (#4686,
  #4704 review). A toast is no Tab stop; its Undo is.
- A sheet opening (`ResponsiveSheet`) clears the toast; the drawer doesn't. With reduced motion it appears and
  leaves at once.

### The ops queue

`src/lib/party/ops.ts` (`OpQueue`, ENC-ST-005) is how a new screen changes the line (01 §5.3). It is UI-free: the
`(client)` and `(moment)` shell builds one in `connectParty()` and hands it C9's toasts and their words
(`shell/op-words.ts`, the queue's `OpWords`), so the view imports no copy (#5852). What waits offline is kept in
localStorage by `party/op-store.ts` (`OpStore`, `QUEUE_KEY`, `forgetQueue`, `forgetRoomOps`).

- **Online** (AR-21, AR-22): `run(op, { apply, message })` applies at once, sends `{ t: 'cmd', opId, op }` and is
  done on its `ack`. An ack with an `undo` token shows the Undo toast with `message`. A `reject` rolls back and toasts
  the code in its own words: an unknown code is "Couldn't save · Try again". A `locked` reject on an op the sink can
  name (`controlOfOp`) opens C-24's sheet for that control instead; any other `locked` toasts C-24's sentence. A send
  with no open socket rolls back at once. One still waiting when its socket drops (`onDrop`, Try again's
  `reconnectNow` included) is held, still applied, and sent once more on the next open with its opId (#5204): core
  answers one it already applied with its first ack. A second drop, or no open within 10 s, rolls it back, so its
  control can be tapped again. Your own op still waiting then (an
  Add, removing your pick) is kept on the phone instead, still applied, and replays with its opId like an offline one.
  Coming back to the front always redials (#3809), but on an online socket with an op in flight the redial waits for
  that op's ack or reject (`redial-on-return.ts`), so a return does not fail what just landed (#4628).
- **Offline** (AR-23, AR-23c): only your own ops are kept: your Add, removing your own pick, and your playlist edits
  (`write(method, path, body)`, sent with `Idempotency-Key: <opId>`). They go in `localStorage` (`enc-ops`) with
  "Saved on this phone. Changes wait until you're back." Anything else returns null, since its control is disabled
  offline. Each op is kept with the night it was made on (`room.nightId`, D-20; a box keeps one room id for good),
  and ops from another night are dropped unsent, so an Add left from an earlier night never lands in the next one.
  Each also names the singer who made it (`me.singerId`), and only that singer's ops replay; a join and Leave clear
  `enc-ops` (`forgetThisPhone`), so the next singer on a handed-over phone never sends the last one's (#4601). A removal
  clears only the room's commands (`forgetRoomOps`) and the session's pages: your playlists and their waiting edits
  stay, and nothing is sent until a snapshot names someone again (S-08, DL-OWN-21, #5416).
  `adding(songId)` says an Add of that song is on its way or kept for tonight, and `AddSong` treats it like a song
  already yours, so a second tap does not book it twice (#4173).
- **Two tabs** (#4188): tabs share `enc-ops`, and a browser syncs each tab's view of it later, so a tab may write
  the list without the other tab's newest op. On the `storage` event, `storageChanged()` puts back this tab's
  queued ops that are missing from the list. An op some tab took off (it landed, was refused, or is from another
  night) is not put back: taking one off also writes its opId to `enc-ops-done`, the last 100. If that list is lost
  too, the cost is one resend, and the server re-acks it without changing anything (D-20).
  The server remembers an opId for 10 minutes (`OP_TTL_MS`), so that holds only for a resend inside that window.
- **Replay:** when the socket opens (`onOpen`: a short drop is answered with the missed deltas, not a snapshot) and
  after each snapshot (`onSnapshot`), one pass at a time, one op at a time, in order, each with its original `opId`,
  which the server dedupes; an op already sent on this socket isn't sent again, and one sent on a dropped socket is.
  A replayed command is the last thing its pass sends: its ack or reject runs the next pass, so one the flood guard
  turns away (kept and resent) never lets a later Add land before it. One with no answer in 10 s goes again (same
  `opId`); 10 s more of silence and the phone redials (`OpQueue`'s `onStuck`, wired to `reconnectNow`), whose open
  replays from the top. So a lost frame never holds the queue for good, and nothing behind it goes first. A queue
  built without `onStuck` keeps waiting after the second silence, until its socket drops.
  Your own op tapped online while the queue still holds yours goes behind them, and its answer toasts as a tap's.
  One whose send fails while the store still reads online is kept for the replay, as on a drop.
  A replayed command carries its `nightId`: the open's pass runs before the server names tonight's night, so the
  server refuses one from an ended night (`room_ended`, #4027).
  A network failure stops the pass and keeps the rest for the next. A refused replay is dropped with its own copy,
  and quietly when the turn is already gone (`not_found`, `room_ended`, `not_joined`).
- **Its toast:** `run(op, { message, inverse })`. With the ack's token the toast has Undo through `line.undo`; with
  `inverse` and no token, Undo sends that op (an Add's is `line.remove` of its turn). A `message` function is read
  `settleMs` after the ack (both delta batches, about 700 ms), so it can name what the server just said.
- **Undo** (AR-24): `undo(token)` sends `{ op: 'line.undo', undo: token }` for C9's `UndoSender`. `undo_expired`
  resolves with the reason alone ("the song has changed"; the toast adds "Too late to undo:"); any other failure
  rejects, so the toast shows its failed state. The server side of the token is ENC-API-021.
- **Others' actions on your turn** (D-38, AR-39): every room notice reaches `PartyClient`'s `onNotice` with the turns
  that were yours as it last saw them, since a notice can outrun the delta that removed its turn.
  `ownerToastOf` (`src/lib/client/notices/ownerToast.ts`) decides: someone else's remove or skip of your turn (a
  duet's partner included) is one toast without Undo, `notice.phone.removedYours` or `skippedYours`. A move, Play next,
  pause, play or restart shows none, since the pill already says it.

### The connection banner (S-01)

The `(client)` and `(moment)` shell shows one `ConnectionBanner` (`data-region="conn-banner"`) in flow above the
page, the same words everywhere (ENC-PROB-201).

- **Read aloud (#5253):** the plate is no live region, as it mounts with its words. EncShell's `StatusLine`
  (`data-region="conn-status"`, `role="status"`, visually hidden) is in the page from boot and says "Reconnecting…"
  and "Connected again" as the plate comes and goes. Admin's ADM-SH-21 banner does the same through the admin
  layout's `admin-conn-status` line, and Search's offline "Paused" note is no live region either: the line says why.

- **When:** after 3 s of `connecting`, `reconnecting` or `offline`; a shorter blip shows nothing. Back online it says
  "Connected again" for 2 s, and a new drop during those 2 s goes straight back to "Reconnecting…". `left`, `removed` and
  `full` never show it: their screen says why. The timer is one per page (`connectionBanner`), like the socket, so
  moving between the groups keeps its count; the Now bar reads the same state through `pillConnection()`.
- **What:** "Reconnecting…" and Try again, the same on Join and in the line (the lean copy, #3548: the banner says
  the state once, with no sentence after it). A disabled control's own reason stays until the tap toast replaces it.
- **Look:** the prototype's `.warnplate.conn`: the words in the body size, with Try again (`mini`) beside them on
  one row, the slot inset `xs` above and `base` at the sides.
- **Try again** calls `reconnectNow()` and is busy for one backoff step; taps meanwhile do nothing. If it had focus
  when the plate goes, focus moves to the page's heading.
- **`?offline=1`** (dev and fixture builds, 01 §7.1) holds the page offline from the start, banner already shown,
  while the socket still applies the fixture's snapshot; nothing queued replays. Probes use `context.setOffline`.
- shortcut: the slot sits above every page, a phone's width wide; each screen's switch PR moves it under its own
  title row and column (S-01 §3). Until then S-01's parity pairs compare the banner alone, at the phone widths.

### App navigation (G-19)

The `(client)` layout docks the Now bar at the bottom (`data-region="nowbar"`) with the tab bar under it:
Discover `/`, Playlists `/playlists`, You `/you` (`nav[aria-label="Main"]`, `data-region="nav"`). `(moment)` pages have
none (ENC-NOW-119), except `/turn`'s On deck and Waiting, which dock their own (below).

- **Which tab is lit** (`currentPlace`, `src/lib/client/nav/place.ts`): from the base page, never an overlay's URL.
  Under a shallow sheet or the drawer the URL is the overlay's (`/line`, `/song/…`), so the still-mounted route
  (`page.route.id`) names the place. `/room/*` is You's, the rest Discover's: a cold `/save/*`
  sits over Discover, so Discover is lit (DL-BLD-192).
- **A tap** goes through `goToPlace` (`history.svelte.ts`): with a sheet or the drawer open its shallow entry is
  replaced, so Back returns to the page beneath and never re-opens it; on the same path it does nothing. Focus then
  moves to the new page's heading (`focusPageHeading`, the kit's `page-heading.ts`, which S-01 shares).
- **Hidden** while an on-screen keyboard is up (NowBar's own rule, `--dock-h` 0), while you sing (the pill alone),
  and under the drawer on phone and tablet, which covers it. The page ends at `--dock-h`.
- **DOM order** (§6, #4963): wide, the rail comes first, then the page, then the Now strip. The layout renders the
  dock before the page there (it and the rail are fixed, so nothing moves on screen), and `NowBar` puts the tab bar
  before the pill, which keeps its place by `order`. Phone and tablet keep page, pill, tab bar.
- shortcut: until G-18 the bar has no pill (`NowBar`'s `pill` is optional); wide, the tab bar is the rail
  ([The wide shell](#the-wide-shell-c1)).

### The Now bar pill (G-18)

`PartyNowBar` (`src/lib/client/nowbar/`) wires the pill to the party store for the `(client)` layout; `NowBar` and
`NowPill` read no store field themselves (ENC-NOW-118). The pure parts are in `from-party.ts` and `derive.ts`:

- **`myStatusOf`** (`derive.ts`): singing (lead or partner, with time left) beats next beats in line beats out (every
  turn stepped out) beats browsing. Next is the turn every screen names next (`nextUpOf`'s rule), so a `picking` turn
  in 1st place, whose song failed tonight, doesn't make its singer next: their bar says "Can't make your song", and
  the turn behind it is next (#4789). Place and eta are the server's (D-25); a later round's turn,
  which has no place, uses its index. Over Waiting
  (`/turn`'s own bar) and On deck (the drawer's `/now/deck`), both `room.onTurn`, which say your place themselves,
  line 2 is empty and "You're next" isn't
  loud (R5-26); offline it's "Reconnecting" without the place. "Nobody's singing" has no line 2: the page's Add
  buttons say what to do (#5195).
- **The mini-player rule** (NG-037, #5899, `pill.ts`): line 1 is the song playing now, line 2 its singer, then
  your status ("Priya · You're next · Purple Rain", "Maya · You're 3rd · in 2 songs", "Lee · Nice one · Jolene is
  6th"). The singer may be cut with "…"; the status never is, and wraps at 320 if it must (NG-056). Your own song
  takes the bar over only while it plays ("You're singing · 2:14 left", Pause) or in the gap between songs ("You're
  up · starts in 8" in its intro, or "Couldn't play · spot kept" once it failed on stage), and only then is the pill
  highlighted (`.mine`). A next song that can't be made never played, so it reads as its line row and the TV do:
  "Maya · Can't make your song" (D-11). The name ends "Open Now". shortcut: the failed-over row (another song plays
  after yours failed on stage) has no client signal yet, so it reads as the line does.
  `mySongOf` names your next song; `afterMineOf` remembers the song after yours for "Nice one". shortcut: that is
  this phone's memory only, so a reload during the next song forgets it; and "You're up after this" (`upAfter`)
  waits for a server field, since a turn starts only once the song before it ends.
- **The rest:** `nowViewOf` resolves the song on stage, `toFixOf` counts setup checks to fix, `playheadSec`
  (`src/lib/playhead.ts`) runs the progress from `positionAt` (frozen while paused), and the connection is S-01's banner state (`pillConnection`), so
  the pill and the banner change together.
- **TV sound is off (#4513).** While the main screen's row says `soundOff` (its browser blocks sound, T-07) and the
  party has started, the host's and the next singer's pill is that one row: the dimmed speaker, "TV sound is off" and
  "Press OK on the TV remote", with no Clap or Get ready (`soundOffFor`, `pill.ts`). Offline and TV reconnecting
  still win; other phones see no change. No muted-speaker icon is signed off, so the bubble is the dimmed `Sound`.
- **The handle's dot** (`dotOf`): someone else's locks ("Alex locked 1 room control"), else setup checks to fix when
  nobody else hosts; none while you sing or once a host's away time opened the controls. Opening Now or the side
  panel marks it seen for the session (`sessionStorage` `enc-dot-seen`).
- **Actions:** on a phone, tapping the pill, the handle or ↑ on the handle pushes Now (`/now`); on the canvas it opens
  the side panel at `opensAt` (the host at the song card; in the line at the line, whose heading `#ds-line` takes
  focus). Clap is one `react` op through the ops queue; Get ready goes to `/turn`.
- **A one-line cut** (#5806): line 1 and line 2's singer are cut where they run out ("Mr Bright…"), by
  `text-overflow`, not a line clamp, whose "…" fell at the last space that fit ("Mr…") and left the rest of the
  line empty.
- **No pull-up** (ENC-NGBE-090, #5936): the phone has no drawer, so the pill has nothing to drag up; a tap pushes Now.
- **A duet's names** lead line 2: you sing with someone, so it reads "You + Priya" for the lead and "You + Theo" for
  the partner (`meId`, #4962).
- **The side panel** is the canvas's now, at `/now` or `/line` (shallow, AR-33). A cold load of either opens the
  panel on that same entry (`ColdDrawer`, `openDrawerCold`), and its close replaces the page with home, so Back gets
  no extra entry (AT-04). On a phone there is no drawer (ENC-NGBE-090): `/now` and `/line` are the Now page (below),
  and `/now/deck` is the On deck page while your turn is next, else Now; there, `ColdDrawer page` only opens
  `?room=1`'s sheet.
- **Now** (ENC-NGNOW-001, #5903): on a phone the pill's row pushes `/now`, the Now page (`now/NowPage.svelte`,
  `pushTo`), not the drawer. ⌄ top-left goes back (home if Now was the first entry). It has no dock or bar. The song
  is `NowCard page`: no card around it, 5.5 rem art beside an `h2` title, a pink progress bar with the time left
  (elapsed only while paused), round icon transport, then Key and Guide (`NowSound`, ENC-NGNOW-002), and cheers.
  The whole line follows (ENC-NGNOW-003, below), then the Room row. The handle opens Now too (ENC-NGBE-090); wide is
  unchanged. The Room sheet over Now has no drawer under it (`onNowPage`), so its ‹ is Close.
- **The line on Now** (ENC-NGNOW-003 #5905): `PartyLine now`, the same flat rows as the canvas's Line pane. The head
  is "Line" in caps over a full-width "Everyone · n / Mine · n". The song on stage sits under "Now singing" with the
  pink edge. Under fair and least-recently-sung order the rows are grouped under "This round" and "Round k" headings
  (`nowLabelsOf`, from `roundMarkersOf`). Past round 5 one "Later" heading takes the rest. Your own rows are filled
  (`--enc-color-surface-mine`), tagged You, and say how far off they are ("next", "in 7 songs", "in ~9 songs" once a
  round marker is passed, `awayOf`). Mine's rows read "This round · in 7 songs". With the line locked, the grips on
  your own rows still work, but only among your own places: a drop sends `line.move-mine` (`moveOwn`), never
  `line.move`. Every ⋯ menu and Add another song are unchanged.
- **Key and Guide on Now** (#5904, #5674): open to anyone the room's `sound` capability lets, the singer included.
  On someone else's song a change toasts who it was for ("Key +1 for Maya") with Undo, which puts back the level
  from before the run of changes (`extendRun`). Locked, the row names the host's controls and opens Locked. ⋯ opens
  the exact guide level in the row. Tapping the pressed quick choice snaps an in-between level to it.
- **Range on Now** (ENC-NGBE-010 #5935, NEW-02): `NowRange` under Key and Guide, for a song with a measured range
  (`song.range`); none, no row. Collapsed it is the word, the mini bar (`RangeMeter`) and "G#3–C5" (5th–95th); open,
  the C2–C6 bar with the band the song sits in at its own range, the extremes as a hairline, the block, and the span
  ("1.3 oct"). All of it moves with the room's key (`rangeMeter`). It shows when Key and Guide are locked too: it is
  a fact about the song, not a control. The canvas band's Range (ENC-NGW-012) is the same meter. `NowRange` takes the
  range and key as props, so the Song page (ENC-NGSR-003) has the same row at key 0.
- **Your song** (ENC-NGNOW-005 #5907): on a phone, your own row's words in Now's line are one
  `data-push` link, a tap high, to `/you/song/[turnId]` (`now/YourSongPage.svelte` on `EncPushPage`). The head says when, in
  Mine's words (`mineSubOf`). Then the song with its You tag, Key and Guide for the queued turn (`turn.prefs` through
  `TurnPrefs`, which On deck shares; the ack toasts "Saved for when your song plays"), its Range (`NowRange` at the
  turn's key), and the actions: Sing it with someone (G-28's Who with on this turn: `duet.invite` or `duet.open`),
  Let others go first, Swap, Save to a playlist, and Remove from the line (Undo on the ack, then Back). Only the
  singer's own rows link; a URL for someone else's turn, or one that's gone, shows a one-line note, but only once the
  room is in (a cold load says nothing until then). Offline, every action row is disabled. Mine's ⋯ is unchanged.
  On the canvas (ENC-NGW-008, AT-W-24) the Line pane's own row pushes it as a centre page, with Leave the line ("Your
  songs are kept.") over Remove; both ask in place (`ConfirmPair`), and the ask closes once the server answers.
  The page's body is `now/YourSong.svelte`, which Now's turn card shares.
- **Your turn on Now** (ENC-NGNOW-004 #5906): `now/now-turn.ts` takes the band's shape (`bandShapeOf`, from
  `/turn`'s `resolveTurnScreen`) and the server's `me.upAfter` (#6237). Next, getting ready, up after this, You're up
  and Couldn't play lead Now with `NowTurn`: another song on stage as one row (`NowCard page slim`), then
  `WideTurn on="now"` (the turn's line as the page's `h2` in the sign's pink, then its action, the first full
  width), then `YourSong` (`brief` drops Sing it with someone and Save on up after this; You're up shows the song on
  stage with the room's own Key and Guide and no rows). Couldn't play has no song block. Not yet is the band's alone:
  Now's rows have Let others go first. The server tells the next turn for the whole song before it, and NG-037 splits
  "you're next" from "your turn is starting after it", so up after this is that song's last `UP_AFTER_SEC` (30 s),
  on Now and on the mini-player ("0:12 left · You're up after this"). The fixture state `up-after` puts it there.
  After your song (now-b-after) is the band's "Nice one" with Find a song and Save to a playlist, then the song that
  plays now, whole; the song after your own is `justSangOf`, which Now and the mini-player share. While you sing,
  Now is your song's own card: it has no lyrics yet, so the mini-player's row and the banner keep the Singing sheet
  then (#6264). Every other tap on either opens Now (NG-037 rule 6). A duet up with the other singer away
  (now-up-partner, /turn's `partner` screen) is "You're up", the song with them, "<name> isn't ready.", then Start
  anyway (`play.resume`; the duet stays) and Move us later (`line.let-others-first`, not optimistic), with no count and
  no song block, on either singer's phone. Out of the line (now-left-line), Now keeps the song on stage whole, then
  "Out of the line · songs kept" with Get back in (`line.step-in`). Next with I'm ready said (now-next-ready) is
  /turn's "Ready. Waiting for <singer on stage>" (or the TV) with I'm not ready after all in I'm ready's place. A
  paused song on Now (now-singing-paused) names who paused it beside the time left (`now.pausedBy`).
- **Cheers on Now** (ENC-NGNOW-006 #5908, ENC-NGBE-009 #5934, NEW-01): on someone else's song, `CheersRow` in place
  of the accordion. It shows your last 4 different cheers, newest first (the server's `me.recentCheers`, `cheerRow`),
  seeded with Clap, Love, On fire and Star, then ⋯. One tap sends (`sendCheer`), a halo flashes on the pressed one,
  and the toast says "Sent: Love". As in the accordion, the room's latest reaction pulses its tile once (⋯ when it
  isn't in the row). The cooldown is the accordion's, one per page, the picker's included. ⋯ pushes `/now/cheers`,
  the Cheers picker (`CheersPicker`, no dock): the five built-ins, the twelve emoji with a search by word
  (`searchEmoji`; a typed emoji is offered too), and "Stickers · coming later". A send returns to Now, and so does
  the picker itself when you can't cheer online (your own song, the intro, cheers off); offline its buttons stay,
  disabled. The canvas side panel keeps the accordion. On the canvas (ENC-NGW-008) the picker sits in `EncPushPage`, a centre
  page with the centre pages' Back and title; Back is Now in place.
- **The first-time hint** (`hintOf`): after your first Add, on a browsing page (home, search, crates, a shelf), once
  per phone, "Pull up for the line" while you're in it, else "Pull up for what's playing" (its words still say pull up; a tap
  opens Now); again once if Now is still unopened 3 songs later. It is remembered in `device.seenHints` the moment it shows (AT-17), stays up 8 s,
  rises in (`ui`, out), and opening Now takes it down and stops the "again" one. It is the pill's line 2 for
  its 8 s (R4A-06's small-phone form, at every size), the line it stands in for kept in the name, so it takes no room
  and covers nothing (#3215). Not while offline, on "You're next" or while the TV is reconnecting, whose line 2 is the
  news: it waits, unseen, and shows once the pill calms. Wide has no pull-up and no hint.
- **While you sing** (#5495, DL-BLD-202): the tab row stays, and the pill is your song: "Valerie" (" · Paused"
  after it while paused) over "You're singing · 2:14 left", then Pause (Resume while paused, `togglePause`, #5615).
  End is the Singing sheet's (NG-037 rule 4). A tap on the row opens your song's
  sheet over the page (`openSinging`, a shallow `singing` entry, so ✕ is Back; #5515). The handle still opens
  Now, so the line and its controls stay in reach while you sing (#5615). The duet partner's
  Pause is the room's (none under a `playback` lock); offline it hides. With the TV
  reconnecting they stay (line 2 says so). The Add toast comes and goes by a short rise
  above the pill, never across it.
- **The beat ring** follows the song's tempo (`beatMsOf`, D-26's `beat.bpm`), held between 300 and 1200 ms a pulse.
- shortcut: the drawer's parts are placeholders until H-05 and G-20; the "moved up" and duet-invite dots come with
  G-20 and G-23; its "again" count reads the recap's songs, which stay 0 until D-17. The wide side
  panel is `drawer/SidePanel.svelte` (the pill is the strip: [The wide shell](#the-wide-shell-c1)).

### The wide shell (C1)

From 64em the `(client)` layout's bar is the rail and the docked strip (ENC-WIDE-001, WIDE.md). It is the same
`TabBar` and `NowPill`, restyled by media queries that apply only inside the layout's `[data-region="nowbar"]`, so
crossing a breakpoint keeps all state and a gallery's bars stay phone-sized at any window width. Tablet (601–1023 px)
keeps the pill over the tab bar, centred and 1.6 phones wide. On `nextgen/wide` the wide canvas (ENC-NGW-001)
replaces all of this from 37.5em. Client parity pairs run at phone sizes only there; the canvas's drift test is
`flow/wide-canvas.spec.ts`'s committed baselines (rest and collapsed, 1180 × 820 and 820 × 1180), checked against
wide.md's r6 shots.

- **The band at rest** (ENC-NGW-003, `wide/WideBand.svelte`): while you browse or wait in the line, the canvas's
  `NowBar` draws WideBand in the pill's place. It has the song and your status (pill()'s two lines), then Pause, Key,
  Guide and Clap as the room allows them, and ⌃. Under 64em it is two rows, and Guide is one pill that opens Now. Its
  Key and Guide are `NowSound band`.
- **The band is the turn** (ENC-NGW-004, `wide/band-shape.ts`, `wide/WideTurn.svelte`): the band takes `/turn`'s
  screen (`resolveTurnScreen`) as its shape, so the canvas never opens `/turn`. On deck lights it (I'm ready, Not yet;
  "Getting <song> ready" with Sing another while the song is made), with your next turn's Key and Guide
  (`wide/DeckSound.svelte`: On deck's own `turn.prefs`, Guide alone for a joined partner, and under 64em a Guide pill
  that opens On deck in the side panel); You're up grows it to 7rem with `/turn`'s own
  count (`countdownFor`) and Start now; Singing adds Skip, which asks "End <song>? · It still counts" in the band;
  After says "Nice one" with your cheers tonight; Couldn't play offers Try again, Sing <next> and Pick another; Out is
  the band at rest with Get back in, its status alone ("Out of the line · songs kept", r6 spot-out), with no Range
  and tighter gaps at 1180 and Get back in on the controls' row under 64em, so the song stays whole (#6349). The ops are On deck's and `/turn`'s. The you-up notice, On deck turning into
  You're up, the Singing overlay and Pick another stay on the page; a `/turn` loaded on the canvas replaces itself
  with `/` and its query, so `/turn` is a phone's only and has no rail or side panel. The server's AR-31 guard has no width, so it is unchanged.
  The Line agrees with the band: both read `myTurnScreen()` (`band-status.svelte.ts`), and while your song is on stage
  (`stageHeadOf`) the Line's head row is lit as yours and says "You're up", "You · singing" or "Couldn't play".
- **Now in place** (`wide/NowInPlace.svelte`): the band's song, ⌃ or Guide pill grows Now over the centre column.
  The band goes and the Line stays. It is a shallow entry on the page's own URL (`openNowInPlace`, `page.state.nowv`),
  so Back, ✕ and Escape close it, focus goes back to the band's song, and the route never changes to `/turn`. It is
  Now's own block (`PartyNowCard page ask`): your status under the byline in the band's words (`band-status.svelte.ts`,
  from WideBand's `pill()`), Restart asks under the transport first, then Report a problem. A sheet opened over it
  keeps `nowv`, as one over Singing keeps `singing`. A cold `/now` here is Now in place on its own entry over Discover
  (`openNowInPlaceCold`), and closing it replaces the entry with home. With the band at rest, the side panel's way in
  is a drawer entry (a cold `/line`, or a phone drawer widened).
- **Room in the centre** (ENC-NGW-009, AT-W-26, `wide/RoomView.svelte`): the top band's Room is a link to
  `/room/here`, a centre page ("Room" and Back) with the code, "<room> · N here", the join QR and Share link (the
  share sheet, else the clipboard), who's here (People merges in: each row opens the person; no People rail), then
  Room settings. The QR and join address are only for a phone in the room (`joinOrigin` from the `(client)` layout).
  The phone's Room is still its sheet; `/room/here` loaded on a phone is the same view as a pushed page.
- **Solo pages** (ENC-NGW-011): join, the night ended, removed, waking, Can't make songs, error and not found never
  draw the canvas. On it, `MomentShell`, the join columns and `CantMake` are one 32rem column centred both ways, and
  Can't make songs covers the band too. `flow/wide-solo.spec.ts` holds their baselines at both shot sizes. Log in
  stays the sheet over the join column for now.
- **"This device"** (AT-W-29, wide.md §5): from 37.5em, copy about the device in your hand says "this device", not
  "this phone": Kept on this device, Log out on this device?, and your other phones
  are your other devices. One swap (`components/enc/device-words.ts`) is read through `wide/here.ts` (`here` for a
  string, `hereAll` for a copy block), which applies it only at the canvas's width, so the phone keeps its words and
  no key is doubled. Profile's This device and Help group is r6's App there. "Every phone" in the room keeps its word.
  `probe/device-words.spec.ts` covers it. shortcut: the server paints the phone's words and the canvas swaps them on
  hydration, as other width-led parts do; the host's Room checks still say "Hidden on your phone".
- **Home shelves** (AT-W-30, F-12, `wide/HomeShelves.svelte`, `/profile/shelves`): the canvas's Discover has no crate
  ⋯, so a shelf's options are a Home shelves row in Profile, on the canvas only. Each shelf in `HOME_SHELVES` has
  Show on home ("Just on this device"), `device.hiddenShelves` in `enc-device`, which `discoverBlocks` leaves out,
  its crate or playlist tiles too. The two crate shelves also have Feature on every phone (Host), which opens Crates
  (C-12), where featuring and its lock live. The room can only feature a crate, so the built-in shelves have no
  Feature row. Under 64em the ⋯ stays and Profile has no such row. `probe/home-shelves.spec.ts` covers both.

- **The rail** is `fixed` on the left at the page's full height, as wide as `--enc-rail-w`, which the layout sets:
  `size.rail` (224 px) from 80em with "Encore" and the party's name, and `size.rail-icon` (72 px)
  from 64em to 80em, icon over label, with no brand. The page pads left by it, and the dock starts at its edge. It
  adds nothing to `--dock-h`. While you sing there is no rail and no room for one.
- **The strip** runs along the page column's bottom with the progress line on its top edge, and no handle or hint.
  Its zones are held to `size.content`: now (the pill's two lines), next ("Next: Jo", time left, and the party's name
  on the icon rail only), and actions (Clap or Get ready, and Line and controls, which opens the side panel where the
  pill would open the drawer). You're next is a pink tube along the top edge.
- **The side panel** (C1b, ENC-WIDE-002, `SidePanel.svelte`) is the drawer on wide: the same three parts, on the right,
  `size.panel` wide, with no scrim, so the page beside it stays usable. It is `layout.panelOpen`, not a history entry
  (AR-33): `openDrawer` toggles it, so Back stays the page's, and it stays open as you move between places. × or Esc
  closes it (`closePanel`), and focus goes back to what opened it. While it is open the page column and the strip
  end at its edge, and the strip keeps only the singer and the song. A drawer entry that appears on wide (a cold
  `/now`), or is up when the window widens, is taken into `layout.panelOpen`, so it too stays open across places, and
  closing it takes the entry back (taken only on that change, so the entry still there during × does not reopen it).
  Crossing the breakpoint keeps it open (WIDE decision 9): narrowing pushes the drawer's own entry unless that entry is
  already the current one, and widening shows it as the panel.
- **The keyboard rule** (C-NOW-03): wide with touch, only the strip (or the canvas's band) hides; the rail stays.
- shortcut: rooms have no name yet (`RoomView.name` is ''), so the brand line and the strip's party name are empty
  until one does.

### Cheering (G-27)

The drawer's song card is `PartyNowCard` (`src/lib/client/drawer/`), `NowCard` wired to the party store; the pill's
Clap is G-18's (ENC-NOW-127).

- **Who:** everyone but the singers gets Clap and +4 (Love, On fire, Star, Again!); the singer and a duet partner get
  the ripple instead ("1 person cheered · Jo just now", the server's count and its two newest names; just the count
  when the names haven't arrived), and nothing at all before the first cheer.
- **Cheers are unlimited** (NEW-08, ENC-NGBE-012, cheers.md §4). A tap is one cheer; a press held streams 8 a second
  (`CheerStream`, `cheer/cheer-stream.svelte.ts`). The phone sends at most one `react` op every 300 ms, each carrying
  `n` (1-8 cheers of one kind), so a held stream never starves the sender's other ops; the count is the server's
  (D-06). One stream per page (`useCheerStream`), so the pill, the band, the card and Now's row count one combo. The
  combo badge "×N" (`ComboBadge`, from ×2) sits on the button and is in its name ("Clap for Jo, 12"); the icon tilts,
  from ×10 it glows and wiggles once per cheer, stronger from ×25; reduced motion drops the tilt and wiggle. The
  combo ends 1.5 s after its last cheer. No toast per cheer and no "Nice!" rest; only the Cheers picker's one-tap send
  toasts "Sent". Each cheer buzzes 12 ms, every 10th 30 ms (`buzz.cheer`, #4980), under the device Buzz setting
  (DL-D-56). A keyboard press (Enter or Space) is one cheer; offline buttons are plain `disabled`.
- **The room's reaction** (`roomReactionOf`, `derive.ts`): the most frequent kind in the last 10 s of bursts, a tie
  to the newest; the accordion pulses it only when it changes, and never while the drawer was opened at The line.
- **Off and offline:** when the room turns reactions off (`settings.tvOnScreen.cheers`), or while the song waits in
  its intro for its singer's Start (§4, #5133; the server refuses a `react` then too), no reaction control renders,
  not even the pill's Clap; the ripple stays. Offline the card's buttons stay, disabled, under the card's offline
  note, and the pill has no Clap.
- **+4** stays open or closed for the session (`sessionStorage` `enc-drawer-rx`).
- The card's End song confirm, the locked sheet and the setup button are H-05's: see
  [Room controls on the Now bar](#room-controls-on-the-now-bar-h-05).

### Room controls on the Now bar (H-05)

The song card's playback row and the drawer's Room › row with its sheet, in `src/lib/client/drawer/`: `PartyNowCard`
(the row) and `PartyRoom` (the row and sheet), with the pure rules in `controls.ts`.

- **Who may press what** is `capOf`: offline first, then nothing to control (nothing on, or the party not started:
  the row is disabled under the card's "Party not started" heading), then the server's `canRoom` (D-02).
  Your own song's controls are always yours, and a joined partner's key and guide and intro or solo skip
  (`ownsControl`, the server's own rule in `contract/controls.ts`, #5852, #5676). Its Skip is **End song**, behind S-06's "End your song
  early?" (`play.end-mine`).
- **No optimism** for playback (AR-22's exception): the state comes from the `playback` delta, the toast on the ack.
  Pause, Resume and Restart toast with Undo as their inverse op (`play.resume`, `play.pause`, `play.seek` to where the
  song was), offered only while the same song is on stage (`inverseWhile`). Skip's Undo is `line.undo` with the ack's
  token, so when your own turn starts next there is none. Each toast carries the TV's line (`tv`, through the ops
  queue's sink).
- **"Only the singer"** (`whoCanSkip`, D-31): anyone but the host gets the rule toast with Turns, and no op is sent.
  A Skip that races the rule's change is refused `not_yours` (not H-05 §7's `forbidden`) and gets the same toast.
- **Play with nothing on stage** stays open under the Playback lock: it takes over nobody's song, and a locked room
  still has to start (#5311).
- **Against the spec on purpose (#5311):** offline the row says "Reconnecting…" (H-05 §3 has no note); a `locked`
  refusal opens C-24 with no toast (C-24 §5).
- **Locked:** a locked button reads "Skip: locked by Alex. Ask Alex" and opens a sheet titled "Skip is locked".
- **Instrumental strip (#5676, `BreakStrip`):** in a lyric gap of 8 s or more, a strip under the playback row reads
  "Instrumental" and the count to the next line (or the song's end). In a gap of 12 s or more, with more than 7 s left,
  it offers Skip intro / solo / outro (`turn/breaks.ts` over the doc the card reads, the TV's rule). The Skip rides
  the `skip` lock and Who can skip, as the row's Skip does; locked, it is dashed and opens "Skip is locked". The toast
  "You skipped the solo" has Undo: the seek back while the next line hasn't started, or Skip's own token for the
  outro. Not on the compact card, and not for the singer, whose Skip is on Singing. There is no Key and guide row yet
  (#5674's), so the strip sits right under the playback row.
- **Compact** (C-DRW-05): opened at The line on a screen under 720 px tall, the card is one row
  until ▾, which focuses the first playback button; a fresh open is compact again.
- **The Room sheet** is a shallow `/now` entry (`openRoomSheet`, `page.state.sheet === 'room'`); `/now?room=1` cold-loads
  it over the drawer on one entry (on a phone, over Now). ‹, ×, the scrim and Escape all go back to the drawer (`closeRoomSheet`), with focus
  on Room ›. Its rows leave with `leaveDrawer` (replacing the entry); End the night is H-09's confirm (see
  [End the night (H-09)](#end-the-night-h-09)), a `danger` row (red, no chevron, R4B-15) as the prototype's.
- **A toast over an open sheet** stays tappable: `BottomSheet` doesn't count a tap in the toaster as outside, and the
  toast takes pointer events under the modal.
- shortcut: buttons don't hold while an op is in flight.

### Pushed pages (ENC-NGF-003)

A link marked `data-push` pushes its page (`EncPushPage`, `shell/push/push.ts`), on `nextgen/**` only so far; the
story is `/components/push`.

- **The move:** one View Transition over the navigation. The new page slides in from the right over the old, which
  moves 30 % left, in `motion.duration.ui` (320 ms) with `motion.easing.out`. Back, by the chevron or the browser,
  slides the other way.
- **The tab bar and mini-player stay put:** while `html[data-push]` is set, PhoneShell's dock has its own
  `view-transition-name`, which doesn't animate, so only the page moves.
- **Reduce motion** cross-fades, with no slide. With no View Transition API it is a cut.
- **Scroll and focus:** the page under keeps its scroll. Focus goes to the pushed page's title, and on Back to the link
  that pushed it.
- **Deep links:** Back from a deep link, with no app entry before it, replaces the entry with `parent`. That is a cut,
  not the Back slide. After a reload, Back from a pushed page is a cut too.

### The Room settings shell (C-04 §3.1)

Every `/room/*` page renders its body inside `RoomShell` (`src/lib/client/room/`, ENC-WIDE-005), with
`{ title, back, control, screen }`:

- **Head:** Back goes one level up to the `back` the page gives: a crate's page to Crates, a person's to People,
  everything else to `/room` (`parentOf`). It calls `history.back()` when that page is the one we came from; the h1
  takes focus on arrival.
- **Body:** a locked `control` puts the C-24 plate first and the body in a disabled `<fieldset>`. Offline disables it
  too; the S-01 banner is the (client) shell's.
- **One page at a time:** on both shells the page shows alone, with Back (AT-W-27). The canvas's centre column tops
  out under 55em, so the old split view (an area list beside the page) could not show and is gone (#6090).

### Room settings (C-01)

ENC-NGSET-003 (settings.md §1 room-settings, NG-069, NG-073). `/room` is one page, `RoomSettings.svelte`, pushed from
the Room tab's ⚙ (Discover's pin; on the canvas, the band's Room sheet). Profile has no door to it (AT-SET-13). It
sits in the shell with `control: null` and waits offline itself. `room-settings.ts` holds the room group's rules,
unit-tested; `hub.ts` the host's.

- **Two flat groups, no labels** (ENC-NGSET-002's rows):
  - **The host row** when someone else hosts: "{Name} is the host", then "N locked" (or "Everything locked",
    "Nothing locked", and a quiet phone's "Locks lift in N min" on core's clock), and Take host. With no host it is
    a Take host row that takes it at once alone, else opens C-22 (#5279).
  - **Take host asked** (AT-SET-12, #6162; `take-over.ts`): `POST /api/room/host/ask { control: 'host' }` with no
    toast, then "Asked {Name}" with Cancel in the row. A kept person's phone gets the server's `takeAt` and counts
    "You can take it in 2:00" down (the server clock's offset applied); at 0:00 the row offers Cancel and Take host
    now, `POST /api/room/host { takeover: true }` (a later `takeAt` restarts the count; a refusal says Couldn't save
    and puts the row back). Anyone else's ask shows no count. Cancel `DELETE`s the ask and puts the row back once
    the server has it; a failed one says Couldn't save and keeps the row. Offline, the row's actions wait (#6363).
  - **The code row:** the room code in the sign face, and Share: the system share sheet with `/join/{code}` on this
    box's own address, else the link copied ("Link copied").
  - **Tonight**, for the host, or for anyone while no one hosts (every control is open then): Start the party while
    the party hasn't started (self-ruled: it lived on the Ready for tonight card, which is gone; D-39's one request,
    then Discover), Last call (`PUT /api/room/phase { lastCall }`), Lock everything (host only,
    `PUT /api/room/host/locks` with the single locks kept), Songs in queue (`songsPerGuest`, the NGSET-001 stepper,
    moved here from Turns), Show the night (self-ruled: kept from Tonight's moments, D-17, disabled with its reason
    mid-song, with a turn in line, or before the first song) and End the night, asked in its row (Keep going /
    End, AT-SET-10).
- **The room group** (AT-SET-08): TV and sound (today's Behind the lyrics value, to `/room/tv/behind` until
  ENC-NGSET-004), Screens (the one screen's name, a count, or "None yet" with the fix dot), Crates (the count, or
  "Pick some" with the fix dot, read by `crate-count.ts` once per `cratesRev`), Everyone ("N here, M away"), Who can
  do what (the host's only, "N locked") and Turns ("Fair rounds"). A guest's group has no Who can do what (AT-SET-11).
  The fix dot goes once the row is fixed (AT-SET-09).
- **Gone with C-01** (settings.md §9): the host card, Ready for tonight and its next step, Feature a crate's sheet
  (Discover's shelf menu still features a crate) and The box's admin row (Help keeps the admin door). The checks
  still feed the Now bar's and the drawer's "N to fix".
- **Wide, two panes** (ENC-NGSET-014, settings.md §1 Wide, NG-072): on the canvas `room/+layout.svelte` draws
  `RoomSettings` as `SettingsSplit`'s list, and the /room/* page under it opens on the right (`/room` itself leaves
  the right blank). The row whose page is open lights; a page under a row's page (a crate, a person, Behind the
  lyrics) gets the small back row to its parent. The open page's `RoomShell` finds `RoomSplitPage`'s context
  (`room-split.ts`): it drops its head, banner and admin door, keeps the C-24 plate and its fieldset, and tells the
  list its title and parent. Under 64em one pane shows at a time: the list's head goes and the right side's back row
  (named Room settings, or Esc) returns to `/room`. A page opened from low in the list starts at the column's top.
  The two panes (Profile's too) take the whole centre column inside its gutter, not the centre page's 46rem
  (shell.css, #6348). The phone under 37.5em is unchanged.
- **Tests:** `probe/enc-ngset-003.spec.ts` (AT-SET-08..13), `probe/enc-ngset-014.spec.ts` (AT-SET-32, AT-SET-33's
  host half) and `unit/lib/client/room-settings.test.ts`.

### First-run setup and Ready for tonight (H-03, H-04)

ENC-NGSET-003 removed the Ready for tonight card from `/room` (settings.md §9): Screens' and Crates' fix dots took its
place, and Start the party is Tonight's first row until the party starts. The checks themselves stay:
`client/room/checks.ts` holds the rules (unit-tested), `toFixOf` and `toFix` share `needsFix` (Not ready, Needs you,
or a hard check still checking, #5083), so the Now bar and the drawer agree on "N to fix".

- **Start the party** (`POST /api/room/start`, `check-actions.ts`): not optimistic, one request however fast the
  taps; `409 stale` (it was already started) counts as started. Then the toast and Discover. Joined only (R4B-07);
  offline it waits. A `410 room_ended` goes to S-07's `/ended`.
- **The start hold** is on only with the preview flag (docs/SERVER.md › Party lifecycle).

### C-02 Turns

`src/routes/(client)/room/turns/+page.svelte` (ENC-ROOM-402), in `RoomShell` with `control="settings"`: C13 rows
that save on change through `PUT /api/room/settings { patch }`, one field each.

- One card with no group headers (the lean pass, #3548): **Who can skip a song** (`whoCanSkip`: Anyone / Only the
  singer) and **Skip a quiet phone after**
  (`presenceGraceMinutes`: 2 / 5 / 10 min, helper "Their turn moves later"). A room still on
  another value (today's 90) shows it as a fourth option (`client/room/turns.ts`). Last, **Wait for an answer**
  (`callWaitSec`, a stepper of Off / 1-30 s, 5 s by default): how long the TV calls a singer with no Start before
  the song plays (#5161). **Songs in queue** (`songsPerGuest`, ENC-NGSET-001's stepper: 1-20 then No limit, 10 by
  default, "per person", stopping at the box's Processing at once, `processCap`, No limit only when that is uncapped, `lib/settings-limits.ts`) moved to
  Room settings' Tonight (ENC-NGSET-003), so nothing is listed twice.
- **Between songs** (#3542): **Up for grabs** (`upForGrabs`, a switch: the ready songs offered when nobody is in
  line). The Now singing card row is gone (#5260): T-03 waits on the singer's Start (D-37), not a room hold.
- Each change shows Saving…, then ✓ Saved in the helper's place for 2 s, and rolls back with Couldn't save on a
  refusal. Another phone's change moves the pressed option in place (`room.patch { settings }`). C13 keeps a saved
  value shown until the room's own value catches up (the PUT can answer before the patch lands), so a quick next tap
  starts from it; an echo of the same burst doesn't end the hold, anyone else's change does, and after 2.5 s the
  room's value shows again whatever happened (a lost patch, or one merged with a put-back of the old value)
  (`SaveHold`, `probe/settings-row-hold.spec.ts`).
- **Locked** (`capabilities.settings`, which Lock everything includes): the shell's C-24 plate on top and every option
  disabled but readable; the server refuses a forced write `403 locked`. The plate lifts in place when the host
  unlocks. A lock that lands mid-save rolls the row back with "{host} locked this", not Couldn't save (C13 reads
  the refusal's code, #5127; C-04..C-07 too). **Offline:** the shell's fieldset disables every option and nothing
  is sent.
- **Loading:** three row skeletons until the snapshot lands, as C-03's (#5127).
- **Tests:** `probe/room-turns.spec.ts` (with AT-02's quality sweep and AT-09's refused fourth Add) and
  `flow/room-turns-fixture.spec.ts` (AT-06 through the `savefail=1` fixture override). AT-04's parity pairs skip until
  the parity harness opens (client) pages as a joined phone (#2810).

### C-TV TV and sound

ENC-NGSET-004 (settings.md §1 `settings-tv`, NG-073): `/room/tv`, pushed from Room settings' TV and sound row. One
page for what were C-04, C-05, C-06, C-03 and the Cheers page.

- **Order:** the sticky preview (`TvPreview`, with `behind` and C-06's pills from `TvPills`), then Lyric size
  (Normal / Large / Huge over `tvLyrics.size`), Lines (1 / 2 / 3: the sung line and the `tvLyrics.lines` around it),
  the backdrop swatches (`tvBehind`, `room.tvSound.looks`: Picture `beat`, Colour `one`, Visualizer `viz`), Up next,
  Join code and Cheers, then the Sound group's Guide voice (`guideLevelDefault`).
- **Backdrops (#6172):** the mock's four are Song video, Picture, Colour and Night sky. Picture is the song's colours
  (drawn from its picture) and Colour the night's one colour, each with the mock's swatch (`.bg-pic`, `.bg-col`).
  Song video waits for a video the TV can play (a processed song's instrumental has none), and Night sky for TV art:
  the mock draws its glow and stars with radial gradients, which the TV may not paint (RoT §3.2.3). The Visualizer
  stays as a third swatch (RoT §3.1.6). Room settings' TV and sound row names the look the same way.
- **Switches:** `client/room/tv-sound.ts` maps them onto `tvOnScreen`: Up next is `next` (on is Near the end), Join
  code is `qr` and `code` together (on is Between songs and the code), Cheers is `cheers`.
- **Live:** each control saves one field on change (C-SET-01) and the preview shows it at once, held until the room's
  value catches up (SaveHold); the TV's backdrop and every other phone follow within a second (AT-SET-14).
- **Not here:** Key change and Volume (AT-SET-15): the key lives on the song and volume on Now (settings.md
  §Principles 1; #6171). The old C-03..C-06 pages stay reachable by URL until ENC-NGSET-090 removes them.
- **Tests:** `probe/enc-ngset-004.spec.ts`, `unit/lib/client/room-tv-sound.test.ts`.

### C-03 Sound and output

`src/routes/(client)/room/sound/+page.svelte` (ENC-ROOM-403), in `RoomShell` with `control="settings"`. The rules are
in `client/room/sound.ts`, unit-tested.

- **Test sound:** the sound check's tag, then one block (`testBlock`): Not checked yet (a one-line warn plate, primary
  Play a test sound), Playing (the chime on the {where}), Did you hear it? (Yes, I heard it / No sound, with focus on
  Yes), No sound (error plate, "Check the TV isn't muted.", Play the test sound again) or Sound works (no plate: the
  tag says Ready, and a secondary Play stays). Playing and Ask only
  follow a test from this page. The server goes from asked straight to Needs you, so the page holds Playing itself
  for the tone's 2 s (`PLAYING_MS`, #5126), then asks; another phone's answer moves the block live. This page's answer is spent once the check is Ready, the output
  changes or another phone tests (`answerSpent`, #4936). `{where}` is the output in a sentence
  (TV speakers, soundbar, box's speaker).
- **Play waits** (`playBlocked`, first reason wins): offline ("Reconnecting…": nothing is queued, #5127), locked ("The test is open on Ready for tonight.", where
  the same test stays open under any lock), the TV dropped or not paired (the TV check's line), and while a song is on
  ("The test plays between songs."; the server refuses it `429 cooldown` too).
- **Rows** (C13 segmented, saving on change through `PUT /api/room/settings { patch }`): Where sound plays
  (`audioOutput`) and Guide voice (Off / Low / Full, saved as 0 / 0.35 / 1; any stored level shows its nearest step).
  Each teaches with C13's `info`, the P1 (i) after its label, instead of a helper line. No Quality ceiling: that's the admin's (A-09).
  No Song intro row, though the prototype has one: nothing plays a short or full intro, so the row and its wire field
  `songIntro` are gone (#3564), and so is the stored setting (#5816). The C-03 pairs drop the prototype's row.
- **Locked / offline:** as C-02: the C-24 plate and the shell's fieldset turn every control off, the test included.
- **A new output:** changing Where sound plays sends the sound check back to Not checked (C-03 §11, G35; the server's
  `PUT /api/room/settings`), so the room tests the output it uses.

### C-04 TV look: lyrics

`src/routes/(client)/room/tv/lyrics/+page.svelte` (ENC-ROOM-404), in `RoomShell` with `control="settings"`. Each
control saves one field of `tvLyrics` through `PUT /api/room/settings { patch: { tvLyrics: { … } } }` (D-44), and
"Saved · on the TV now" (C-05's `room.behind.savedOnTv`) shows for 2 s after any save.

- **Preview** (`TvPreview`, sticky under the head): the TV's lyric stage drawn from the settings, never from the TV's
  code (AR-06). The singer's chip (who's singing, else you), the line being sung with its sung 55 % in their colour
  (Fill in colour), a dot at the cut (Bouncing dot) or the whole line (Whole line), and 0, 2 or 3 lines around it.
  Sizes are container units, so the words scale with the picture. `tv-lyrics.ts` holds the cut
  and the timing's words, unit-tested.
- **How the words light up:** C-05's `PicturePicker` at C-04's picture width, under its own heading. The choice shows
  at once and is held by C13's `SaveHold` until the room's value catches up, so a quick Fill → Bounce → Line never
  flashes Bounce; a refusal puts the room's back with a Couldn't save toast.
- No intro, no helpers under the pictures or rows, and no footnote under Timing (the lean pass, #3548).
- **The words:** four C13 segmented rows (Size, Letters, Letter case, Lines before and after yours). A new room starts
  at D-44's defaults, Fill in colour, Bigger, Sign, As written, One before, two after (T-04's owner decision, #2558)
  and 0.0 s, which the old `/tv` draws too (#2714).
- **Help reading** (#3542): two switches, Reading under the words (`lyricsRomanization`, proposal 46) and English
  under the words (`lyricsTranslation`, proposal 49), each its own field of the patch; T-04 draws them.
- **Timing:** C13's stepper in tenths (so ±0.1 never drifts), −1.0 to +1.0 s, its value "+0.3 s" and "Words 0.3 s
  later" under it, both from the held value. Each end's button stays focusable, off, with "Earliest" / "Latest" as
  its description (`minReason` / `maxReason`), and keeps 44 px at 320 (#5127).
- **Held preview** (#5127): every field changed here shows in the preview at once and holds until the room's value
  catches up, as C-06's does. "Saved · on the TV now" is a status region mounted empty, as C-05's.
- **Locked / offline:** as C-02. The plate names the page ("TV look: lyrics locked"), as C-03 names its own.
- C13's segmented options keep equal widths while they fit and never shrink below their label, so a long option wraps
  the bar instead of overlapping.

### C-07 Night phases

`src/routes/(client)/room/phases/+page.svelte` at `/room/phases` (ENC-ROOM-407), in RoomShell with the `phases`
control, from the hub's "Night phases" row. The time rules are in `client/room/phases.ts`, unit-tested.

- **Right now:** "Since {time}" and what's next: Peak around its time from warm-up, late night around its time from
  peak, "last one" (the card already says Late night, #4655), or, with auto off, "stays until you pick another". The
  pressed card names the phase, so "Right now" and the phase's neon word are read, not shown (`.vh`), until a pick
  waits for the song's end: then the card and the room differ, and the plate shows the phase still on (#4788).
- **Lean** (#3548): no group header or helper over Switch phases, no note under the picker, Times says "Used when auto
  is on" only with auto off, and the time rows have no "About" helper (the stepper shows the time).
- **Switch phases:** On their own / When I choose (`PUT /api/room/phase { mode }`), each with its 3 s toast ("Auto
  phases on" back to auto). With auto off, the Auto paused plate shows with Turn auto back on.
- **Pick a phase now:** `PhasePicker` (`client/room/PhasePicker.svelte`, the PicturePicker pattern): Warm-up, Peak and
  Late night as `aria-pressed` buttons, each its icon and name with no caption (#4655). A pick is
  `PUT { phase, mode: 'manual' }` (D-22), pressed at once and held until the room has it, live or waiting for the
  song's end (`phasePending.to` with auto off: under auto it is H-08's prompt, not a pick, #4937); a pick of the phase already on with auto off sends nothing. Its toast is the
  phase's voice ("The lights change: Come on in" / "Encore!" / "One more?") with the TV line and Undo, which puts the
  phase back and then auto when it was on (two PUTs: a pick is always manual). A pick the server holds for the song's
  end (`pending.to` in the PUT's answer) says "The lights change after this song: …" with no TV line (#5150).
- **Last call** (#5148, DL-BLD-104): a switch row under the picker, `PUT { lastCall }`, toast "Last call is on" / "…
  off" with Undo (the old value back); no TV line, the TV's own sign says it.
- **Times:** Peak from (19:00–02:00) and Late night from (an hour after peak to 03:00), C13 steppers in half-hours
  saving `phasePeakAt` / `phaseLateAt` (minutes after midnight, past 1440 after it). Raising peak past late night's
  hour pushes late night along in the same PUT.
- **Locked / offline:** the shell's C-24 plate and disabled fieldset, as C-02.

### C-05 Behind the lyrics

`src/routes/(client)/room/tv/behind/+page.svelte` at `/room/tv/behind` (ENC-ROOM-405), in RoomShell with the
`settings` control, from the hub's "Behind the lyrics" row.

- **The pictures:** `PicturePicker` (`src/lib/client/room/PicturePicker.svelte`, 02 §7.0, shared with C-04): stacked
  `aria-pressed` buttons, each a 16:9 picture the page draws (a snippet) beside its name (no helper, and the page has
  no intro: the lean pass, #3548); the pressed one
  has the tube border, the raised surface and a ✓ before its name. The text drops under the picture when the row
  can't fit both (320). Song colours, One colour and Visualizer save `tvBehind` (D-44) on tap: shown at once, kept
  until the room's own settings move (its `room.patch` can land after the PUT's answer), and "Saved · on the TV now"
  for 2 s. A failure puts the room's back with "Couldn't save" and Try again under the group; `403 locked` is a toast.
- **Dim at late night:** a C13 toggle row with no helper saving `tvDimLate`, rolled back with the row's own error on a refusal.
- **The pulse:** at peak, the pressed Song colours picture pulses on the beat (an opacity loop on a pseudo-element,
  DS-24), the page's one loop; never with reduced motion (the phone's or the OS's), at another phase or while hidden.
- **Locked / offline:** the shell's C-24 plate and disabled fieldset, as C-02.

### C-13 Crate editor

`src/routes/(client)/room/crates/[crateId]/` (ENC-ROOM-413), drawn by `client/room/CrateEditor.svelte` in `RoomShell`
with the `crates` control and Back to `/room/crates`. The page's server load reads the crate through its own API, as
G-08's does, so an unknown crate is the page's 404 (S-03). It asks with `?all=1`, as C-12's list does, so a guest
opens a hidden crate or one under 3 ready too, read-only while `crates` is locked (#4939). `client/room/crate.ts` holds the rows, the ready count and
the name rule, unit-tested. ENC-NGSET-006 (settings-crate) made it flat rows titled "Crate", with no sheet or alert
(NG-069).

- **Name and Featured** lead, one flat group. Name is the in-row edit (`SettingsFieldRow`: the name a pill; Save or
  Enter saves `PATCH /api/room/crates/{id}`, trimmed; empty, too long or unchanged sends nothing; Esc puts it back).
  A name the server refuses keeps the row open with what was typed and says "Couldn't save" in it (the #6220
  review); any refusal but `bad_request` toasts why too, and Esc puts the saved name back (§5). Featured is the switch
  (H-10's `featureCrate`: its toast, Undo and TV line; AT-SET-19, its shelf leads every phone's Room tab). It waits
  on a hidden crate or one under 3 ready.
- **Fewer than 3 ready** (`readyCount`, items whose song isn't `cant`): the warn plate ("Hidden from guests · 1 of
  3 ready"), and Featured waits with "Needs 3 ready songs".
- **Add songs:** the dashed ＋ row ending the songs, a link that pushes C-14's page at `/room/crates/{id}/add`;
  locked, a tap opens C-24.
- **Songs:** C6 rows (`context: 'crate'`), one per item with its song, numbered, with ≤ 1 tag (can't / prep / on hold).
  Wider than a phone they go two-up once the column fits two 0.9-phone rows, as the prototype's `.rows` (ENC-WIDE-004);
  two-up, a grip drag follows the pointer both ways and drops at the row nearest it. Move by grip, keyboard or ⋯, remove by swipe or ⋯: each shows at once (the playlist's `applyOp`), takes the server's
  order after, rolls back on a refusal, and toasts with Undo, which spends the op's token (D-42). Songs the library
  dropped have no row, and the page says how many on arrival. Wide with a mouse the grips stay shown, as the
  prototype's crate handles, where C-ROW-05 waits for hover. After a remove, focus goes to the next row's ⋯, else the
  one before, else Add songs (§6, #5124).
- **Show it:** Hide from guests and Feature automatically at (flat rows with no helpers, `PATCH { hidden }` /
  `{ phase }`), kept from before the redesign (§3.1.6).
- **Delete crate:** the in-row confirm (`SettingsConfirmRow`: "Delete this crate?", Keep first and focused; a
  `locked` answer opens C-24), then `DELETE`, and C-12 takes the page's place, so Back never
  returns to it: `history.back()` when C-12 is the entry under it, else a replace (#4939). Its toast's Undo restores
  the crate (`POST …/restore`) and the TV line names who did it; a late Undo says "Too late to undo".
- **Live:** another phone's edit refetches on `cratesRev`; an answer that lands while an op of ours is on its way is
  dropped and read again once the last op is back, so the edit isn't missed; Featured follows
  `featuredCrateId`, and a `song.upsert` re-renders its row and the ready count (the store's copy, as on G-08).
- **Locked / offline:** the C-24 plate and the shell's fieldset, and C6 drops its grips, ⋯ and swipe.

### C-06 TV look: on screen

`src/routes/(client)/room/tv/screen/+page.svelte` at `/room/tv/screen` (ENC-ROOM-406), in RoomShell with the
`settings` control, from the hub's "On screen" row.

- **The preview:** C-04's `TvPreview` (`src/lib/client/room/TvPreview.svelte`, 02 §7.0), sticky over the rows, at size
  Big with the one line (C-06 §3) and the singer's chip (you when nothing plays; `aria-hidden` with the lines, so the
  figure is read by its caption, #5127). The page draws what the rows choose
  in its `overlay` (new, `aria-hidden` like the picture): the Next pill (the next singer, else you), the cheers pill
  ("0 cheers"), the QR pill with the code, the code alone when Join QR is Off and Room code on, and the progress bar
  in the singer's colour. Pills are `rem`, so at 320 they stay inside the figure (tested).
- **The rows:** Progress bar, Who sings next (Near the end / Always / Off) and Cheers on the TV; Join QR (Between
  songs / Always / Off) and Room code. No intro, and only Room code keeps a helper (the code itself, for phones that
  can't scan; the lean pass, #3548). Each saves its one field as `PUT { patch: { tvOnScreen: { field } } }` (D-44's
  group merges shallowly). The preview follows a change at once through one `SaveHold` per field, held as its row's
  is: until the room's value catches up, anyone else changes it, or `HOLD_MS` runs out. A refusal rolls the row back
  with its own error, and the preview with it.
- **Locked / offline:** the shell's C-24 plate and disabled fieldset, as C-02.

### C-09 Add a screen

`AddScreenBody` (`src/lib/client/room/`) is a C14 tile showing the code another TV or tablet scans to join the
room's screens, then waiting for one to do so. No line over the QR: it and its "Screen code" caption are the
instruction (#4655). `AddScreenInvite` (`add-screen-invite.svelte.ts`) fetches the invite and spots the screen that
joins, for both places it shows:

- **On Screens (ENC-NGSET-005, AT-SET-17):** in Add a screen's own row, open in place (`openAddScreenRow`, on the
  entry's state, no sheet, page or entry). The old `/room/screens/add` lands on Screens with nothing open
  (ENC-NGSET-090, AT-SET-35; `screens/[old]/+server.ts`, a 308 that keeps the query).
- **From People:** Show the join code pushes Screens with Add a screen open in its row (`openAddScreen`, state
  `addScreen`), so Back returns to People. The C9 sheet (`AddScreenSheet`, `PartyAddScreen`) is gone.

The pure rules are `add-screen.ts`, unit-tested.

- **The invite** comes from D-41's `POST /api/room/screens/invite` once online. It's fetched again as it expires, and the
  old code stays up until the new one lands; a failed fetch drops it for the error and Try again (#4938). The address under the code is the invite's URL without its scheme
  (#1791). Copy link copies the URL and reads "Link copied" for 2 s. The URL is `{origin}/tv?room={code}`, not the
  spec's `{address}/{code}/tv`, until that route exists.
- **A screen joins:** any screen in `room.screens` that wasn't there when the sheet opened, whoever's code it scanned,
  turns the plate green: "Added" and "{name} is on" (or "The new screen is on"), with no what-next line under it (the
  lean pass, #3548). A removed screen never counts.
- **The box problem:** with D-13's `join` check not ready, the plate dims, and the check's sentence and Ask {admin}
  (D-14) show under it.
- **Other states:** a failed invite shows Couldn't save with Try again, and offline adds the reconnecting line.
- **Locked `screens`:** the invite doesn't show; it hands over to C-24 (C-08's row opens C-24 directly, and a lock
  landing with it open closes it for C-24).
- **Pairing by a code the TV shows** (the phone types it) needs a new endpoint and TV screen, #6185.
- shortcut: the parity project's app side skips every `(client)` pair until its harness joins a phone, so C-09-AT-04
  is compared from the probe's frames.

### C-08 Screens

`src/lib/client/room/ScreensPage.svelte` at `/room/screens` (ENC-ROOM-408), in RoomShell with the `screens` control,
from the hub's "Screens" row. It reads D-41's `room.screens`, live by `room.patch`; phones no longer poll.

- **The cards:** one per screen, the main TV first, then in the order they joined: a disclosure row drawn as C13's
  navigate row (the TV's icon and Main tag, else the QR icon), what it shows (no "Shows:" lead), the status `Tag` with
  its icon (`client/room/screens.ts`, unit-tested) and a chevron that turns down while it is open. A screen not named
  yet is "Screen {n}" by its place. The server keeps `main` on the room's TV while no screen holds the seat
  (`screensNow` in `ws/tv.ts`), so a dropped TV keeps its card.
- **Fix strips**, each one short line ("The TV lost its connection.", "{s} s behind the TV"): the TV dropped (its
  row, or `tv.status`): Reconnecting and **Reload the TV** (`POST …/reload`,
  "Reloading the TV…", then "The TV is back." once `tv.status` is ok). The `tv` check not ready: Not connected and
  **Pair the TV**, which runs the check's own fix as Ready for tonight does. Another screen behind: Out of sync and
  **Fix** (`POST …/resync`); Syncing… while it runs, and a second press can't happen (the strip is gone).
- **One screen (ENC-NGSET-005, AT-SET-16):** a row opens in place, one at a time, with no sheet, page or history
  entry (settings.md §2). Which row is open rides on the entry's state (`openScreenRow`), so it stays open when the
  shell swaps at a breakpoint. Name is the in-row edit (`SettingsFieldRow`, 24 characters; Enter or Save saves, trimmed;
  Esc puts it back), Show is a segmented row that saves on change (Lyrics and line, Lyrics, Up next: the spec's two,
  then the board, so no layout is lost; the TV's row only says Lyrics and line, as D-41 refuses another layout for
  the seat), then the TV's note ("The main TV can't be forgotten.") or **Forget this screen**, the in-row confirm
  (`SettingsConfirmRow`: "Forget {name}?", Keep first and focused, Forget in danger ink). A
  screen's old page, `/room/screens/{id}`, lands on Screens with every row closed (ENC-NGSET-090). "Only the TV" is a heading with no line under it.
- **Forget and Let it back in:** Forget closes the row, moves the screen to "Taken out tonight" at once, puts focus on
  the row that takes its place and toasts with Undo (the screen restore, D-41) and the TV line; Let it back in waits
  for `…/restore`.
- **Optimistic edits:** a name, a layout or a forget shows at once; after the answer it holds until the room's
  screens next change, at most SaveHold's `HOLD_MS`. A failure rolls back with "Couldn't save · Try again"; `403` is the locked toast.
- **Locked / offline:** the C-24 plate; RoomShell's `ownLocked` leaves the fieldset on, so a row or Add a screen
  opens C-24's shared sheet (`openLocked('screens')`, #5120) and Fix, Reload and Let it back in are off. A lock
  arriving with a row open (or People's Show the join code while locked) closes it and opens C-24.
  Offline, Show and the buttons are off, nothing is queued.
- **Add a screen (AT-SET-17)** is the dashed ＋ row ending the list (no longer pinned over the Now bar). It opens in
  place to C-09's invite (`AddScreenBody`), one open row at a time with the screens' rows; a screen that joins shows as
  a row above it. Offline it can't open.

### C-12 Crates

`src/routes/(client)/room/crates/+page.svelte` at `/room/crates` (ENC-ROOM-412), in RoomShell with the `crates`
control, from the hub's "Crates" row. The row value, order and starter rules are in `client/room/crates.ts`,
unit-tested. ENC-NGSET-006 (settings-crates, -crates-new) made it flat rows, with no sheet (NG-069).

- **Rows:** every crate as a navigate row (`GET /api/room/crates?all=1`, D-42: hidden and under-3-ready too), the
  featured one first, then the server's order. The value is its song count, after "Featured · " or else "Hidden · "
  ("Featured · 12", "30"); under 3 ready the crate's own page says why guests can't see it. The room's
  `featuredCrateId` re-sorts in place; a new `cratesRev` fetches the list again, never under our own create. Back
  from C-13 focuses that crate's row (§6).
- **New crate (AT-SET-18)** is the dashed ＋ row ending the list (`SettingsFieldRow`'s `create`). It opens in place
  to Name ("Power ballads" as its hint) and Make: `POST /api/room/crates { name }`, and the crate is listed in place,
  with no push. A refusal toasts and keeps the row open with the name; Esc puts the row back. Make is busy while the
  POST is out, so a double tap sends one.
- **Empty:** "Start from a starter", "Guests see it at 3 ready songs.", and a chip per `GET /api/room/crates/suggestions` name (else Duets, Warm-up,
  Belters, Last call), kept (§3.1.6). The fallback chips show until the suggestions answer, so the card never shows
  with none. A chip makes that crate, toasts and pushes C-13.
- **Loading:** S-04's row skeletons after 300 ms; a failed list is one line with Try again.
- **Locked / offline:** the shell's C-24 plate and disabled fieldset: New crate and the chips are off, the rows stay
  links.

### The line (G-20)

The drawer's line part is `PartyLine` (`src/lib/client/drawer/`). It draws C6 `LineRow`s inside `TheLine`, which
holds the heading, the lock note, the toggle and the notes. The pure parts are `line.ts`, unit-tested (ENC-LINE-120).

- **Everyone** lists the waiting turns (`place` set) and numbers them by position. **Mine** lists your own turns,
  the later-round and stepped-out ones too. Only your next song is numbered; the others say when they go ("Next
  round · about 25 min"). The toggle is `layout.lineView` and adds no history entry. `/line?view=mine` opens at
  Mine.
- **Titles** wrap in full at their spaces in every C6 row (C-ROW-08, the prototype's R4A-19), so a long title makes
  its row taller, at 320 too; only a single word wider than the line is cut there with "…" (DL-BLD-79, #5804).
- **Moves and removals** are `line.move` (an index into the waiting turns), `line.move-mine` and `line.remove`,
  through the ops queue. A move or removal shows at once and rolls back on a reject; the ack's token is the toast's
  Undo. Get back in is `line.step-in`. The Undo expires the moment the song on stage changes (§7, AT-09, #4964):
  the toast turns to "Too late to undo: the song has changed." with no button (`EncToast`, the op's `onStage`).
- **The grip's keyboard** (C-ROW-02): Space or Enter picks up (§6, #4963), ↑/↓ move, Space or Enter drops, Escape
  puts it back.
- **Who may do what** is `canFor` (H-06 §4), from `me.capabilities`:
  - Your own song can always come out.
  - A locked line leaves others' rows with no grip or swipe and shows "{host}'s line" in the heading.
  - Someone else's On deck row (`heldEntryId`, proposal 14) has no grip.
  - By pointer (C-ROW-05, ENC-WIDE-006): the swipe is touch only, so a mouse drag never swipes. Wide with a fine
    pointer and no touch, the grip waits at opacity 0 for hover or keyboard focus in its row (its 44 px box kept);
    ⋯ is always there. The keyboard hide rule (NowBar) applies only on a coarse pointer or the phone layout.
  - Offline nothing reorders, and only your own removal is kept on the phone. The line itself says
    nothing about it: S-01's banner is the only place that says the phone is offline (#5348).
- **Up for grabs.** An empty Everyone view lists the room's Up for grabs songs (`room.upForGrabs`, up to three) in
  place of "No one in line yet.". A tap adds one as your turn through `AddSong`, so a guest can start the night from the phone.
- **Everyone sings.** On your own song, ⋯ has Everyone sings, or Just me to undo it (`turn.for-room`). This is on
  your Mine rows and your own Everyone row, and only for the singer. A room song's row carries the People icon after
  its title ("Everyone sings" to a screen reader, `turn.forRoom`) on every phone.
- **Getting ready.** A Mine row whose song is being made reads the box's own wait, "Getting ready · about 7 min"
  (`turn.readyMin`: the step running, the steps to come and the jobs ahead on the box), or "Getting ready" with no
  number while the box can't tell (#5160). The add toast reads the same figure.
- **Taking longer than usual.** A Mine row whose song is being made, with a step past its estimate (`turn.overdue`,
  `makingOverdue`), says so in place of "Getting ready".
- **After a removal** focus moves to the next row's ⋯, else the previous row's, else the line's heading (§6).
- **The first-open peek** (R3-09) is C6's: once per device on a touch screen, 400 ms after your own row shows, it
  slides 44 px open, holds 520 ms and closes; never with reduced motion or while a swipe is under way.
- shortcut: the wide panel is phase 5.

### Room controls in the line (H-06)

On someone else's row in Everyone, ⋯ has H-07's **Play next** (`line.play-next`) beside Remove from the line, as `canFor`
allows. Play next lands first among the waiting turns, or right behind someone else's On deck turn, which keeps its
spot (proposal 14): the phone predicts the slot the server picks (#2675), and the toast then says "{title} plays after
{name}." instead of "plays next". A row already there has Play next off (`min`, H-07 §11); the server answers such a
move `moved: false` with no notice or Undo.

- **A duet you joined** is its singer's to take out (OD-09): a locked line locks your Remove, and its toast carries
  the TV's line. Its Undo after the singer took it out says "that song has left the line" (§11).
- **What the TV says:** a move, removal or Play next of someone else's song carries the TV's sentence as the toast's
  second line ("On the TV: Sam moved Xi's song up", `notice.line`). Your own song tells no one (D-04), so its toast has
  none. The song's owner hears it on their own phone (`ownerToastOf`, D-38).
- **A turn picking another song** (`status: 'picking'`) yields its place: "Picking another song" under its names, no
  grip and no Play next; Remove still works (D-11). The server refuses its move or Play next `failed_turn`.
- **A lock landing mid-drag** puts the row back, says so, and sends nothing (#5310).
- shortcut: the `?at=` / `?state=` matrix (H-06-AT-01, 02, 04, 05, 08) lands with the fixture-backed probes.

### Row menu (H-07)

Someone else's ⋯ in Everyone is Play next · Remove from the line, then, under a divider, **Remove {name} from the
room…** when `people` is open to you (`canFor`'s `removePerson`). The divider sits only between groups, so a lone person
item (the line locked, people open) has none above it.

- **The confirm** is S-06's `Confirm` with no history entry (AR-34), loaded on the tap (AR-08). Remove posts
  `/api/room/people/{singerId}/remove`; their songs leave the line at once and come back on a refusal. A `locked`
  refusal opens C-24 for `people`; one already gone just closes the confirm.
- **The toast** is "Removed Xi from the room", with "On the TV: Sam removed Xi" (`notice.person`) and Undo, which posts
  `/restore` with the token for its 5 s (D-24). The removed phone lands on S-08 (AR-30).
- **The row sheet** (`RowSheet`, loaded when it opens) is the deep link `/line?row=<turnId>`: the drawer at The line
  on that entry, as `/line`, and the sheet over it on an entry of its own (`openRowSheetCold`), so Back closes the sheet
  and leaves the drawer (AT-03). It shows the song, its singers and place, then Play next, Remove from line and Remove
  {name} from the room as `canFor` allows; each runs as the menu's and closes the sheet. Locked person removal is a
  "Locked" button to C-24, and someone else's row with the line locked opens C-24 instead. Your own row says so and
  has no person button. A turn no longer waiting (once the room has loaded) is "That song has left the line", at body
  size as the prototype's `p.muted`, with Back to the line (AT-11). Rows carry their turn id as `data-line-row`.
- shortcut: no person item offline or on your own row; the sheet opens only from the deep link.

### My pick: more (G-21)

Mine's ⋯ menu is C6's `RowMenu`, with `PartyLine`'s own items between Move down and Remove (`onmenu`, plain
`RowMenuItem`s, so they close the menu and give focus back like the rest). Escape closes only the menu. A disabled
item is `aria-disabled`, not `disabled`, so the arrows (and Home and End) still reach it and a screen reader reads it
(§6, #4980); a tap on it does nothing. It rises in
(none under reduced motion), and Remove's icon is error.fg. A row that goes with its menu open (its turn went on
stage) leaves focus on the line's heading (§11, #5139).

- **Move's Undo** (AT-06, #5138): once it works, the toaster's polite region says "Order put back" (`line.sr.orderBack`,
  the line Undo's `said` from `undo-sender.ts`).

- **Swap song** (and the failed row's Swap) calls `startSwap` (`src/lib/client/songs/swap.svelte.ts`).
  The drawer's entry gives way to Discover, which is in swap mode: a client state, not a route. Discover shows the
  plate with Cancel. While it lasts, `AddSong`'s Add and the song sheet's Swap it in ("Takes the place of …") send
  `line.swap` and open the drawer at The line; the sheet keeps Save to playlist and drops Sing together and Add
  anyway (G-10 §5, #4960). The ack's token is the toast's Undo. A refusal keeps swap mode (a `cant_make`
  one toasts the ready check's "isn't ready" line, DL-BLD-193), and leaving Discover or opening the drawer ends it with no op.
- **Wait a turn** (#4656) is on your next song in the line only: `line.let-others-first`, and the toast says your new
  place. With nobody else behind you (`someoneBehind`, `line.ts`) it says so and sends nothing.
- **Save to playlist** opens G-15's sheet for that song (`openSaveSheet`, a shallow `/save/{mediaId}` entry over the
  line), so Back reopens the drawer at Mine.
- **Surprise song** / **Not a surprise** (#1463, a conductor ruling at G-05's switch, which deleted the old Sing tab's
  gift key): `turn.surprise`, hiding the song from the room and the TV until it starts. The turn carries `surprise`
  on its singer's own view only, so the label says which way the tap goes. Set on a turn, so the room sees the song
  between the Add and the tap.
- **Offline**, Move, Swap, Surprise song and Wait a turn stay in the menu, disabled. Remove and Save to playlist still work,
  kept on the phone (your playlist edits queue). The menu has no offline note of its own: the song card or the line
  already says "Reconnecting…".
- shortcut: Everyone shows only C6's own items on your row (H-07).

### Phase prompt (H-08)

A minute before the night's phase changes on its own, the one phone the server asks (D-22: the host, else whoever
turned Auto on) gets a toast: "Late night in 1 min · changes between songs" with **Not yet**, held for the whole minute
(`durationMs`). `usePhasePrompt` (`src/lib/client/room/phase-prompt.svelte.ts`), called by EncShell, shows it on every
screen but `/join`, `/ended` and `/removed`; the socket's `event phase.prompt` brings it (session.ts), and a reload
rebuilds it from `me.phasePrompt` (AR-04). No route and no history entry. Only in Auto: a phase picked by hand and held
for the song's end is `pending` too, for its picker, and is not this prompt.

- **Not yet** posts `/api/room/phase/pending/not-yet`: "Staying put". A `locked` refusal opens C-24 for
  `phases`. Offline the toast stays with Not yet and reads "Reconnecting…"; nothing is sent, and the server switches
  on time (§5; an `onaction` that returns `false` keeps a toast up).
- **The switch** (`room.patch {phase}` to the asked phase, still Auto) gives the asked phone "It's late night now" with
  Undo, a `phase` Undo that `PUT`s the phase it left and then `{ mode: 'auto', hold: true }`: Auto again, held 20 min
  as Not yet holds it, so the clock doesn't ask again at once (#4929). Everyone else only sees
  the colours change (AR-40).
- **Settled elsewhere** (another phone of yours, a new host, a phase picked on C-07): the prompt closes once the room's
  `phasePending` clears, its phase moves or it leaves Auto; `toast.action` returns its id for that.
- **Fixture:** `?state=phaseask` asks this phone, a minute out (peak to late, else to peak), for the parity pairs. A
  wrapped message stays beside the toast's icon (`EncToast`'s `.text`), as the prototype's.
- The prompt's first words are bold (`ToastOpts.lead`), as the prototype's. shortcut: no "Too late to undo" for a
  phase, as `PUT /api/room/phase` has no expiry and the Undo lasts the toast's 5 s.

### Discover (G-05)

`src/lib/client/discover/Discover.svelte`, home at `/` (ENC-DISC-105, switched by ENC-DISC-090). The pure parts are
`discover.ts`. A cold `/song/[mediaId]`, `/save/[mediaId]` or `/duet/[mediaId]` draws Discover with that sheet open
over it, on the load's own entry (AR-32).

- **The lists stream.** `+page.server.ts` returns one promise for the shelves (D-10), the crates (D-09) and your
  playlists (D-08), each fetched from its own API through `fetch`, so the page, the pill and the tabs draw at once and
  S-04's `Loading` holds the shelf skeletons until the lists arrive. A list that fails is null; failed shelves show
  the error line and Try again (`invalidateAll`).
- **`?state=loading`** holds that promise open (`heldUnlessFixture`, `fixture-fault.ts`): the fixture door marks the
  request, and every later GET while that room is served, so the skeleton and the 5 s slow line show. Only a fixture
  build marks anything.
- **Shelves render in the server's order**; the `crates` and `your-playlists` markers carry no songs and their rails
  come from the other two lists. A shelf's title and caption are its `shelf.<id>` copy.
- **The lead crate** (`featured-crate`, matched to its crate by name) shows once: its See all opens `/crates/{id}`,
  and "More crates" leaves it out, dropping the row when nothing is left (the default on a pending design answer).
- **Add** is one `line.add` through the ops queue with a client-minted `turnId`: the tick at once, then a toast that
  names your place ("Added Valerie. You're 3rd, about 10 min."), the prep sentence, or "Added … to your songs", with
  Undo removing that turn. An Add that starts your song (an empty room) has no toast: the You're up banner
  says so. Tapping a song that's already yours says "Already in your songs" and sends nothing.
  Offline, the Add waits on the phone and goes once on reconnect.
- **The phone's Room tab (ENC-NGRM-001)** is hero B: `EncHero` with `TabHeader` (the greeting, then ⚙ Room through its
  `actions` snippet, then the avatar), one muted line of the phase word and head count, and Surprise me as the hero's
  own row with the gift. Search is a tab, so the phone has no search door; the canvas keeps its pin and heading. Every
  shelf is `EncRail` (3.5 across, the corner ＋).
- **Swap modes on the phone (ENC-NGRM-003)** are one slim line in the hero, under the head count: "Pick a song for
  <title>" with Cancel, or a turn swap's "Pick a ready song · spot kept" with Back. No toast repeats it. A shelf song's
  ＋ or its sheet's Swap it in then takes your song's place. The canvas keeps G-21's plate under the search row.
- **Surprise me** shows when the page's load says enough songs qualify (`/api/room/surprise`, D-36's `song: null`
  hides it), so it never flashes, and opens G-11's sheet.
- **The status line's headcount** waits for the socket's snapshot rather than read "0 here" (#4918). "More crates" and
  "Your playlists" are `h2`s, as the shelves are, and a guest who just joined lands on the page's heading (§6).
- **Refetch:** a `room.patch` that moves the phase or the featured crate re-runs the load (`depends`, `DISCOVER_LISTS`),
  so the lead crate swaps. The shelves stay on screen until the new lists arrive, so the page never blanks or jumps.
  A featured crate crossing 3 ready songs also moves the lead (#5294), but sends no `room.patch`: open phones see it
  at their next refetch or visit, shelves and crates still read from the same load.
  The load sends no `?phase=`: the server reads the room's phase, the one the page shows.
- **No first-timer hint** (#5195): the shelves' **+** is the thing to do, and Playlists' own empty state says how to
  save one.
- **320 folds** (≤ 22.5em): the name leaves the heading, the status line and the shelves' caption tags go, your chip
  keeps its initial, and Surprise me is icon-only.
- **Your playlists** (§3.10, #5295) sit at the server's `your-playlists` marker, before You sang last time: your first
  3 as G-12's lines (`PlaylistLine`) in a rail, with See all to G-12 and New playlist (G-14's sheet, online only).
  shortcut: the card's "Add one from this" (§4) waits for a `PlaylistCard`; the line opens G-13, which has it. Add
  all is cut (NG-059).
- **The lead crate** is always one guests can browse (#5294), so it keeps its See all and ⋯: a featured crate under 3
  ready gives way to the phase's.
- shortcut: See all and the crate tiles link to G-07 and G-08's routes; the wide layout is phase 5.
- **Add is shared.** `src/lib/client/songs/add.svelte.ts` (`AddSong`) holds the tick, the toast and the duplicate
  line, so Discover and Search add a song the same way.
- **More crates' heading (#5062).** The title is sized from its longest word, so See all and ⋯ drop under it before
  a name would break inside ("Alexandrin / a"). Only a word wider than the whole row (#3722's 63 characters) still
  breaks.
- **Ordinary names (#5073)** keep See all and ⋯ in the row, and only a word too wide to sit beside them (#3722's
  curator) takes the line, with See all and ⋯ under it.

### Search (G-06)

`src/lib/client/search/Search.svelte` at `/search` (ENC-DISC-106). The queries are `query.svelte.ts` (`SearchRun`), unit-tested on their own.

- **One endpoint, two parts (D-36).** Each settled query (the field's 150 ms) asks for the library part and, from 3
  characters, the online part. The library rows never wait for the online part. A newer query aborts the older one.
  An empty query asks for your recent and tonight's searches, drawn as chips. A query feeds those chips only once
  the person settles on it: it found something and stayed for 2 s, or they added a result. That sends one
  `log=1` request; the requests typing sends are never logged (#2498).
- **No flash while typing (§11).** While the next key's library part is on its way, the last answered rows stay
  drawn (`holding`), so the skeleton shows only for the first query or after the field was emptied. The banned-song
  popup reads the live query, never a held row. The field is `type="search"` (§4), a `searchbox`.
- **The URL keeps the query without adding history.** Each settled query is written to `?q=` with `replaceState`, so
  typing adds no entries, Back leaves Search, and Forward brings the query back.
- **Focus starts in the field.** On a phone this brings the keyboard up, so the Now bar and the tabs start hidden on
  this page (C-NOW-03). Escape in an empty field goes back. Back goes to Discover when the page was opened cold.
- **Offline**, the online group shows S-01's plate and the library rows stay. A new query shows the last answer kept
  for that query, if there is one. Back online, the query runs again.
- **Load more (NEW-04, ENC-NGBE-002).** While the online part has a `next` cursor, Load more sits under its rows and
  asks for that page (`SearchRun.loadMore`). Three skeleton rows show while it loads, the new rows append without
  repeats, and the head's count grows. Once paged to the end, "That's all" takes the button's place; a first page
  with no `next` says nothing more. A failed page puts Load more back. A newer query, going offline or leaving drops a
  page on its way, and the next query starts again at page one.
- The no-match card offers one chip per crate the guest can open. A failed library part shows the error line and
  Try again, which puts focus back in the field (#4999). A `rate_limited` part keeps the results it had, and the next
  key asks again (§7, #4997); with nothing to keep it is the error line. A `not_joined` part (the session went)
  re-runs the layout, whose guard sends the phone to Join (#4918).
- **Only ready songs are Ready tonight.** A library song still being made heads Not ready yet, above the online
  rows, and "{n} found" doesn't count it. Each row still to be made wears a clock tag with the box's own make time,
  "7 min" (`Song.makeMin`, as `/api/search`'s `make`), or "To make" while the box can't tell; the head says no time
  (#5160). Add's name reads the same figure. The split reads
  the store's live state, so a song that finishes moves up (#4778's batch). The banned-song popup's top row reads
  the same states, so it asks about the row drawn on top.
- **At 320** the placeholder fits: an empty field's end padding is the small one, as it has no Clear. The
  "Or try a crate" line is gone: a phone's crates are the hero's scopes (ENC-NGSR-001), and the canvas's focused
  field shows its chips alone (ENC-NGW-007).
- **The canvas (ENC-NGW-007, r6 spot-search).** One chip row under the band: Songs and Artists lead it, then the
  crates as scopes, fading at the column's edge. Artists lists the results' artists, or the library's with no query,
  most songs first (`artistsOf`, at most 20); a tap searches that artist and turns Songs back on. Focus shows Recent,
  Searched tonight and Keywords as a phone does. Results are the phone's flat rows under "Library · n" and
  "Online · n", with Load more. A banned top row is the toast "Not tonight: banned here" with Pick another, not the
  popup; the row leaves the results the same way.
- shortcut: the crate chips link to G-08's route; the
  fixture-backed cases (`?at=`, `?state=`) come with the fixture probes; the wide layout is phase 5.

### See all (G-07)

`src/lib/client/discover/SeeAll.svelte` at `/browse/[shelf]` (`room`, `tonight`, `last`, `ready`)
(ENC-DISC-107). The pure parts are `see-all.ts`.

- **The load** awaits the layout's gate, maps the slug to its shelf (anything else is S-03), drops an `f` other than
  `ready` with a redirect before any request (AT-14), and streams the first page (D-10) under S-04's `Loading`.
- **The chips** count the full list (`total`, `readyCount`), never the loaded rows. A chip replaces the URL entry
  (`goto` with `replaceState`), so one Back after it still leaves the screen.
- **Paging:** a sentinel near the end asks for the next page with the response's `next` cursor; pages are joined by
  song id, so no row shows twice (AR-13). A `song.upsert` re-renders its row: the list holds its songs in the store.
  A next page with no answer in 8 s fails like any other, with Try again (#4998), and its request is aborted.
- **Focus never falls to the page** (#4999, `keepRowFocus` in `shell/focus.ts`, also on G-08): a row that leaves Ready
  now while it holds focus hands it to the next row (else the one before, else the title); Show all leaves it on the
  All chip; Try again on a failed list on the title, and on a failed next page on the last row, where the new rows
  join.
- **Add** is G-05's. Back goes to the entry before when the app made it, else to Discover in place.
- **A row's title and artist never break inside a word** (DL-BLD-79). When the longest word and Add don't fit on
  one line, Add drops to the row's end under them. A word wider than its
  line is cut there with "…" (`text-overflow` on each line), so the page never widens (#4449, #5804). Line rows,
  crate picks, playlists, the duet invite, S-07's facts and G-34's recap cards do the same; the recap's sign line
  shrinks to its card instead, as its glow can't be clipped.
- **The room loves' head** (#2881, `RoomHistory.svelte`) streams beside the first page from `GET /api/room/history`:
  "N sung here", 12 weekly columns (enc's `Columns`, shared with A-23's TrendColumns) and the top 5 artists with a bar
  each. It shows only from 3 plays, and a failed read just leaves it out. It has no helper copy and no design frame
  yet. Its "Top artists" is an `h2` under the page's `h1`.
- Back with no in-app entry lands on Discover. shortcut: the tablet and wide layouts are phase 5.
- **On the canvas** (ENC-NGW-006, r6 `spot-shelf`, `spot-list-crate`), See all and a crate are centre pages.
  `wide/ListHero.svelte` sits under Back and the title. It shows the first song's art, what the list is ("Shelf",
  "Crate · from Alex" with Edit crate), its count ("Newest first · 23 songs", "7 songs · 6 ready") and one row of
  actions: Search for a shelf, Add a random one for a crate. The rows are one column, and Ready now with none ready
  is the warn plate with Show all (`wide/NoneReadyPlate.svelte`). The rows are the phone's flat SongRows with ⋯
  (`discover/FlatSongRows.svelte`, ENC-NGRM-002), edge to edge of the column, as the canvas's Search draws them.
  Discover's shelves take the centre column's edges, under the Line's small caps label.

### Crate (G-08)

`src/lib/client/crate/Crate.svelte` at `/crates/[crateId]` (ENC-DISC-108); the pure parts are `crate.ts`.

- **The load awaits the crate** (D-09) after `parent()`. While crates are locked, a crate a guest may not see
  (hidden, or under 3 ready) answers its API's 404 as the page's own status and renders S-03. Unlocked (the default
  with no host), every guest may edit crates, so they open it (#4918 ruling). Any other failure is the error line with Try
  again. A fixture room's `?state=loading` holds it (`fixtureHolds`) for S-04's skeleton rows.
- **The by line** is "{name}'s crate" in plain text, or nothing with no maker (ui-lean-2). Edit
  crate is the page's one room control (`crates`): a link to C-13, a button with a lock that names the host when
  locked (never hidden), or disabled with "Reconnecting…" beside it offline. Its 44 px tap is padding the negative
  margins take back, so its row (its own at phone width) is the text's height, as the prototype's.
- **The rest is G-07's:** the top row, the chips (counted over the crate, replacing the URL entry), the rows and their
  tags (`see-all.ts`), the live row state and Back. The page asks again when it is shown after a minute away (crate
  edits aren't pushed). Add is G-05's.
- **An empty crate** (an editor may open one with no songs) shows See all's Nothing here yet; "None of these are ready
  now" and its Show all are for Ready hiding songs only (`emptyOf`, #5299).
- A row's body opens G-10.

### All crates (G-09)

`src/lib/client/discover/AllCrates.svelte` at `/crates` (ENC-DISC-109), reached from
See all on Discover's crate group. The pure parts are `all-crates.ts`.

- **The load** awaits the layout's gate and streams `GET /api/room/crates` (guests: visible with 3+ ready) under
  S-04's `Loading` (4 skeleton tiles).
- **Order:** the featured crate first, then the room's phase crate, then the server's order. The room's
  `featuredCrateId` and `phase` reorder the tiles in place; there is no crate-list delta (D-09), so the list is
  read again on each return to the tab, by the shell's session recheck (#996), which reruns the page's load. The
  tiles stay up through that reread, with their focus and scroll, and a reread that fails leaves them (§5, #5000);
  only a page with no tiles yet shows Loading or "The crates didn't load.". The page has no refetch of its own.
- **No sub line** (ui-lean-2).
- **A tile** pushes G-08 (`/crates/[crateId]`); Back from it returns here.
- Back with no in-app entry lands on Discover.

### Feature a crate (H-10)

One crate at a time leads every phone's Discover and feeds the TV. `featureCrate` (`src/lib/client/crate/feature.ts`)
sets `room.featuredCrateId` at once (AR-22), `PUT`s `/api/room/featured-crate`, and rolls back on a refusal: `locked`
opens C-24 for `crates`, `not_found` says "That crate is gone.", `bad_request` "Needs 3 ready songs", the rest
Couldn't save. Its toast ("Featured Belters" or "Stopped featuring.") has the TV's
line (`notice.crate`) and an Undo that puts the crate before back, a restore (`restore: true`) that skips the 3-ready
check (#5020).

- **The sheet** over `/room` went with C-01 (ENC-NGSET-003, settings.md §9): a crate is featured from Discover's
  menu below, and later from the crate's Featured switch and a shelf's options (ENC-NGSET-006, -012).
- **Discover's ⋯** on the lead crate shelf (after See all; the menu under its heading and tag, through C3's `panel`)
  and on the More crates row: `ShelfMenu` (`src/lib/client/discover/ShelfMenu.svelte`) on C6's `RowMenu`, one item per
  crate shown. The featured one is "Stop featuring {name}"; with crates locked an item shows the lock and opens C-24;
  else "Feature {name} on every phone", disabled under 3 ready songs and offline. A crate under 3 says "Needs 3 ready
  songs" on a second line inside its item (`RowMenuItem.reason`); offline, every item is off and the menu says
  "Changes wait until you're back." once at its foot (`RowMenu`'s `foot`; `shelf-menu.ts`, #2782). Discover refetches
  on the change, so the crate leads it. Esc or a choice gives focus back to ⋯; nothing adds a history entry.
- shortcut: offline items are disabled without a reason line.

### Surprise me (G-11)

`src/lib/client/surprise/SurpriseSheet.svelte`, C9's sheet over Discover at the shallow `/surprise` (ENC-DISC-111);
the pure parts are `surprise.ts`, the card is the local `SurpriseCard.svelte`.

- **Opening:** Discover's Surprise me loads the sheet's module and pushes `/surprise` (`lazySheet`, AR-08, AR-32); Back,
  ×, the scrim or Escape close it. A cold load of `/surprise` renders Discover (its own load) and opens the sheet in
  place (`openSheetCold`), so closing it replaces the entry with Discover.
- **The pick** is D-36's (`GET /api/room/surprise?not=`); its `song: null` is the empty line, anything else the error line with
  Try again. Another asks again, never for the song showing, and a newer ask aborts an older one. Offline, Another
  picks from Discover's cached Ready tonight shelf under the same rules (`pickOffline`).
- **The parity seed** (§6, #4961): the first pick passes the page's `?seed=` on. A served fixture room takes it as a
  song id (`/surprise?at=arrive&seed=valerie`), or the first that qualifies when it doesn't; the real route still
  takes only a number, in a fixture build from loopback (D-36). `?state=surprise-empty` answers `song: null`, so
  Discover hides Surprise me.
- **Add** stays in the sheet (`AddSong`, `songs/add.svelte.ts`); once the song is yours (or on stage as yours)
  the footer is "Added · see the line", which hands the sheet's entry to the drawer at The line (`sheetToDrawer`).
- The card opens G-10's sheet in the surprise's place (one Back still returns to Discover).
- shortcut: the wide dialog polish is phase 5.

### Song sheet (G-10)

`src/lib/client/song/SongSheet.svelte` (ENC-SONG-110, part 1); the pure parts are `song.ts`. The song, its detail and
its primary are `SongModel` (`model.svelte.ts`), which the phone's Song page shares.

- **Song page** (ENC-NGSR-003 #5917, search.md `song`): on a phone a Search result pushes `SongPage` at
  `/search/song/{id}` (`EncPushPage`, Back to Search), with the tab bar and mini-player still there. The title and
  artist; the art with its length and "sung N× here"; the tags; the cant plate and its alternatives (each pushes its
  own page); the Range row (`NowRange` at key 0, NEW-02, #5935); one primary with the place line under it (Add to the
  line, Sing with Jo with Add mine, Swap it in, See it in the line, Add anyway, Can't add tonight); then the rows Save
  to a playlist and Sing it with someone (on a phone each pushes its ENC-NGSR-004 page, so Back returns here), Go to the artist (shown when the detail names one, the confirmed
  artist first) and Report a problem (G-10's report over the page; Done comes back to it). Adding stays on the page.
  On the canvas it is a centre page (ENC-NGW-008, r6 `spot-song`), the Line and the band still there, and its title
  stands alone (Go to the artist names them). The other ways in (Discover, See all, a crate, a playlist, Surprise me)
  still open the sheet.
- **Artist list** (ENC-NGSR-005 #5919, search.md `list-artist`): Go to the artist pushes `ArtistList` at
  `/search/artist/{name}` (Back to the Song page). The name, "N songs · M ready" (just "N songs" when all are ready),
  Add a random one (a ready song not already yours), then `SongCard` rows, ready ones first. It fetches
  `/api/songs/artist/{name}` itself, as the Song page fetches its detail, so a browser Forward shows it again. A row's
  body pushes its Song page. On the canvas it is a centre page whose count sits in the Song page's meta row, beside
  its first song's art, with no line under the name, and Add a random one spans the column (AT-W-25, r6
  `spot-artist`).
- **Opening:** a song card's body anywhere in `(client)` (Discover, See all, a crate, Surprise
  me's card) calls `openSongSheet(id)`, a shallow `/song/{id}` entry with `page.state.song` (AR-32); the `(client)` layout mounts the
  sheet, loading its module the first time (AR-08). An alternative inside it, and the Surprise me card, replace the
  open sheet's entry, so one Back returns to the page beneath.
- **Below 22.5em** (320), the title takes its own row under the art, ⋯ and × (C9's phone head
  with a lead, #4843); from 22.5em it stays beside the art. Where the body would scroll in under about three lines,
  the whole sheet scrolls instead: head, body and footer in order, so nothing covers the body
  (any C9 phone sheet, #4841). So does one whose head and footer alone outgrow it (#5189).
- **The song** is the detail's (`GET /api/songs/{id}`, D-36: saved-in, alternatives) with the store's live state over
  it (`party.hold`): a song that fails tonight turns into its can't-make view in place. A failed read shows the error
  line and Try again.
- **The footer:** the place line, then one primary (`primaryOf`): Add (the sheet closes, the toast follows); See it in
  the line for your own pick (the sheet's entry becomes the drawer at The line); at last call with a turn already,
  Add anyway; for a song the box can't make, a disabled Can't add tonight described by the plate above it ("Can't be
  made tonight", "Try one of these"), then 3 ready alternatives (DL-OWN-20, #5415). The place line (`placeLine`) is your pick's server place and eta, else a preview from the
  shared `etaOf` (AR-12a).
- **The box nearly full** (#6174; the TV's Between no longer says it, #6161): while `boxWarnings` carries `storage`,
  a song Add would have the box make (not ready, not a can't-make) shows `box.storage.phone` under Add, or under Add
  anyway at last call (`fullLineShown`). It is plain secondary text, with no plate or icon. Ready songs, your own pick and
  Sing with don't show it. It clears with the warning. Phone and wide alike, as both are this sheet. DL-BLD-333: it
  sits on the add path only, not as a Discover plate or on the mini-player, so it is never a notice the whole room
  sees all night.
- **The song already in the line under someone else** (#4515, `askableTurn`): the earliest such turn, with no duet
  on it and its singer here, makes the place line "Jo has it · 2nd" and the primary Sing with Jo (`duet.ask`; the
  sheet closes with "Asked Jo."). Add mine sits beside Save in Sing together's place. Not in swap mode, at last
  call or while you sing. Jo answers on G-28's invite sheet, which names the asker (`askerOf`) and drops its "when"
  line (it is Jo's own turn); the drawer's invite banner leads there. The asker never sees their own ask as an
  invite. A yes toasts "You're singing … with Jo" (`asksAnswered`); a no, a lapse, or Jo inviting someone else or
  opening the turn instead comes as `notice.duetDeclined`, whose toast for a turn not yours has no Ask someone else.
- **Report a lyrics problem** (`ReportSheet.svelte`, `report.ts`, D-29) takes the sheet's entry at
  `/song/{id}/report` (`swapSheet`), so Done or Back returns to the page beneath. A radio group (one tab stop, arrows
  move and pick), a note of 140 at most, and Send, which waits for a reason. `version` goes as `wrong-song`, an empty
  note is left out, and `409 duplicate` reads as sent. Offline, or any failure, shows "Couldn't send" with the note
  kept and Try again; a report never waits on the phone. Not offered for a song the box can't make.
  `?state=report-fail` makes the served room refuse it (G-10-AT-09, #4961). On the canvas (ENC-NGW-008) the song's ⋯
  and Now in place push `/song/{id}/report` (`openReport`) as a centre page instead (`ReportPage.svelte`, titled by
  the song, or "Report a problem" from Now via `?from=now`); Back returns to the song sheet or to Now. The sheet and
  the page share `ReportState` and `ReportFields`.
- shortcut: G-25's turn swap comes with its screen; the preview counts no intro card (the phone has no intro length); the wide dialog
  polish is phase 5.

### Sing together (G-28)

`src/lib/client/duet/` (ENC-DUET-128): `DuetSheet.svelte` (Who with) and `DuetInviteSheet.svelte` (the answer) on
C9's `ResponsiveSheet`, the pick row `WhoRow.svelte`, the rules in `duet.ts` (unit-tested) and the asker's toasts in
`duet-toasts.svelte.ts`.

- **The phone's page (ENC-NGSR-004):** on a phone, Search's ⋯ › Sing it with someone pushes `DuetPage.svelte` at
  `/search/song/[mediaId]/duet`. On the canvas every Sing it with someone is this page, a centre page (ENC-NGW-008;
  `openDuetSheet` pushes it, Your song's with `?turn=`, and a cold ask `/duet/…` becomes it); answering an invite keeps
  the sheet. Under Who with, each person is a flat `SettingsRow`
  (name over "here now", an `action` row with a chevron), then the open call. One tap asks; once the ack lands the page
  says "Invite sent to {name}" with Ask someone else, and the toast keeps its Undo. A tap that beats the offline dim
  queues the Add (AR-23; `send` answers `queued`) and the row stops waiting. The Song page's Sing it with someone row
  pushes it too (AT-SR-09), and a cold load's Back goes to the Song page. The song, the people and the ask are
  `duet-state.svelte.ts`'s `DuetState`, shared with the sheet.
- **Opening:** the Song sheet's Sing together (none in swap mode or for a song the box can't make) takes its entry at
  `/duet/{id}` (`openDuetSheet`), so Back returns to the page beneath. The drawer's invite banner, on top of The line
  when an invite waits on you, takes the drawer's entry at `/duet/{id}?invite={turnId}` (`openInviteSheet`). A cold
  `/duet/…` renders Discover with the sheet over it (AR-32); a song neither the fixture room nor the song API knows
  is S-03. Discover holds its lists' refetch (a phase or featured-crate change) while a sheet or the drawer is up,
  and runs it once they close, since `invalidate` drops `page.state` and would lose an unsent pick.
- **Who with:** the open call, then everyone here but you and whoever is singing (`whoOf`; someone away stays, their
  chip without the Away word, as the prototype's list), as one radio group: one tab stop, arrows move, Space or a tap picks, a second tap clears. The footer shows only once something is picked:
  Send invite to {name} or Post it as open adds the song with that ask in one `line.add` (D-04, D-07), closes, and
  toasts on the ack. A song already yours says so and sends nothing.
- **The answer:** who asks, the song, "{name} is {ord} in line, about {min} min" (R5-38; a round-2 turn has no
  server place, D-25, so `lineSpotOf` counts it in the line, and the yes toast does too, #5134); Sing with {name} is
  `duet.accept` (loading until the server answers; its `stale` refusal is "That invite ran out." and no toast, the
  #4980 ruling; another refusal is its own toast), Not this time is
  `duet.decline`. An invite that is gone or answered elsewhere is No invites.
- **The time left** is the disclosure kit's `CountdownChip` beside the inviter's chip, on core's clock
  (`party.serverNow()`, the end moved onto the phone's by `clockOffsetMs`), so a phone set ahead or behind still ends
  it with core. At 0:00 no answer counts as Not this time: the sheet closes with "Told {name}: not this time." and no
  Undo, and sends nothing, since core plays the turn solo and tells the asker the same (`duet-expiry.ts`). Core's
  expiry usually lands just before the chip's tick, so an invite that goes within 2 s of its end closes the same way.
  An answer still on its way keeps the sheet.
- **Not this time is held on the phone** while its toast shows, and Undo keeps it unsent; only then does
  `duet.decline` go. The server ends an invite on its decline, so a `duet.accept` after it can't bring it back.
- **The asker's phone:** an accepted invite or a claimed open call toasts from your own turn's change; a decline, an
  expiry or the invitee leaving come as `notice.duetDeclined`, toasted with Ask someone else (it takes the solo pick
  out at once, put back on a refusal, and opens Who with again; a `stale` refusal says nothing, #4980). Mine's row says "Waiting for {name} to answer" while the invite is open.
- **Offline**, Send and Post are disabled with "Changes wait until you're back." (not queued, AR-23). Sing with and
  Not this time dim instead (C8's `offline`, lean P3, #3706): a tap says "Reconnecting… try again in a moment".
- **Dev fixtures:** Theo's room (`?at=theo`) has Islands in the Stream, for `/duet/islands`. `?state=invite` adds
  Priya's ask (turn `t-priya`, right after your next turn, about 12 min, running out in 2 minutes), answered at
  `/duet/islands?invite=t-priya`. `flow/sing-together-fixture.spec.ts` checks both.
- shortcut: the parity project's app side skips every `(client)` pair until its harness joins a phone, so G-28-AT-04
  is compared from that spec's frames; the tablet and wide layouts are phase 5.

### C-10 People

`src/routes/(client)/room/people/+page.svelte` at `/room/people` (ENC-ROOM-410; ENC-NGSET-007's `settings-people`), in
RoomShell with the `people` control, from Room settings' Everyone row. It reads D-20's people from the store, live by
`person.upsert` / `person.remove` and keyed by id, so a person going away moves down and no other row re-renders.

- **One list** (`everyoneOf` in `client/room/people.ts`, unit-tested), with no group headings: the host first, then
  you, then by `joinedAt`; anyone away last, by `awaySince`. Someone neither here nor away has gone and isn't listed.
  The page's title is "Everyone", as the row that opens it. (The wide room view keeps `groupPeople`'s two groups.)
- **Rows:** a C13 navigate row to `/room/people/{id}` (C-11) whose `leading` is the plain C7 chip: slot colour and
  name, "Sam (you)" for you, with no HOST badge and no away look. The row's own label is empty, so the chip is its name
  and the name is read once. The second line (`lineOf`) is "Host", "Away 12 min", or "2 in line" (`inLineOf`: their
  turns in the line, as singer or partner); someone here with nothing in line has none. The minutes move on once a
  minute.
- **No intro.**
- **Only you:** the empty card's heading with **Show the join code**, no line under it (the lean pass, #3548; kept,
  RoT §3.1.6).
- **Locked / offline:** nothing here writes, so under the C-24 plate or offline the rows stay links (C-11 is
  read-only then) and Show the join code (quiet, as the prototype's) still opens C-09: the shell's `ownOffline` and
  `ownLocked` leave its fieldset on.
- **Back from C-11** focuses the row of the person opened, after the shell's h1; after a removal the h1 keeps it.
- **Forward** to the page of someone no longer in the room stays here (C-11 §6, QA-11).
- **Show the join code** pushes Screens with Add a screen open in its row (`openAddScreen`, ENC-NGSET-090); Back
  returns to People.

### C-11 Person

`src/routes/(client)/room/people/[personId]/+page.svelte` at `/room/people/{id}` (ENC-ROOM-411), a page (OPEN-2A-H18's
default) in RoomShell with the `people` control and Back to C-10. It reads the person from D-20's people in the store.

- **Guard:** the server load 404s (S-03) an id that is neither here nor away in the room, or not in a fixture room's
  people (`fixture-people.ts`).
- **Title:** the person's name, the shell's h1 (ENC-NGSET-007's `settings-person`: no chip head and no About group;
  Everyone's row says Host or Away).
- **In the line:** their songs, as singer or partner, in the line's order: art, title, then artist and place ("Toto ·
  1st", the place being where the turn stands in `lineOrder`). Nothing in line, no group. Read only.
- **"Sam can"** (the host only, on anyone else's page; #6222): a group of two switches, **Skip** and **Key and
  guide** (C-23's labels), that let this person through those locks (`putGrants`, the whole set each time). They
  are optimistic, as C-23's: a refusal rolls the switch back and the row says Couldn't save. A grant does nothing
  while its control is open. The host's state carries everyone's grants (`HostState.grants`); the server says which
  ([Per-person grants](SERVER.md#per-person-grants)).
- **Actions** (anyone else), flat rows, no sheet or alert (NG-069):
  - The host's **Make host** sends the D-02 invite and stays on the page. While that person's invite is out, the row
    is the in-row pending "Asked Sam to host" with **Undo**, which takes the invite back (`cancelInvite`). The server
    keeps one invite, so asking someone else replaces it. Offline the shell's fieldset turns it off (nothing is
    queued).
  - **Remove from the room** asks in its row (`SettingsConfirmRow`): "Remove Sam from the room?" with Cancel, focused,
    then Remove; Esc or Cancel puts the row back with focus on it. Then D-24's remove, optimistic (the person and
    their turns leave the store at once, back on a refusal; only their turns go back, so a line change that landed
    meanwhile stays, #5457), then the toast "Removed {Name} from the room" with Undo and the TV's notice. It leaves
    for C-10 with `history.back()` when C-10 is the page before, else by replacing this entry, so Back never finds
    the removed person. A `not_found` / `stale` (already gone) toasts "That person has left the room." and goes to
    C-10 with nothing put back (#5121); `locked` opens C-24, anything else says Couldn't save.
- **You:** your own page has no Actions; one flat group holds C-01 §4's Host row, as on the hub (`hostRowOf`): Take
  host, Host controls, or "{Name} is the host" (kept, RoT §3.1.6). Host controls opens `/room/host`; the other two open
  C-22 over the page.
- **Live:** someone removed elsewhere while the page is open sends it to C-10 with the same toast.
- **Locked / offline:** the shell's plate and fieldset turn Remove off.
- shortcut: AT-04's parity and AT-10's `?at=` form need the fixture-backed probes; the probe runs AT-10 on the real
  room.

### C-14 Add songs to a crate

`src/lib/client/room/crates/AddSongsPage.svelte`, its own page in `RoomShell` (ENC-NGSET-006 settings-crate-add,
"Add songs to {crate}"; the sheet went, NG-069). Its lists and server calls are `add-songs.ts` (on
`$lib/party/api`); the row is `PickRow.svelte`.

- **Route:** C-13's Add songs row pushes `/room/crates/{id}/add` (`[crateId]/add/`, C-13's own load, so an unknown
  crate is S-03); Back is the crate. With `crates` locked the shell's C-24 plate shows and the page's controls are
  off.
- **Lists:** empty, the room's history under "Loved and sung tonight": The room loves, then Sung tonight, deduped, without the crate's songs, at most 12
  (`GET /api/room/shelves`). Typing searches (`GET /api/songs/search`, the field's 150 ms): "Matches", the library's
  ready ones, then from 3 characters and online the online part's (they need prep), then the ones it can't make, at
  most 12, the matched letters in `<mark>`. An online part that fails says so under the rows. A row says " · needs
  prep", " · can't make tonight" or " · on hold" after the artist. The field's name is "Search songs to add", never
  shown; its placeholder is G-06's.
- **＋** (the mock's round add, "Add {title}"): one `PUT /api/room/crates/{id}/items { op: 'add-many' }` (D-42) of
  that song, toasting "Added 1 song to {crate}" with an Undo that spends the call's token. The row stays, its ＋ now a
  ✓ ("{title} is in") that does nothing, so several go in one visit; Undo turns it back. One goes at a time: while
  it is on its way its ＋ spins (`aria-busy`) and every other ＋ dims and takes no tap (the #6220 review). A failed save toasts
  "Couldn't save · Try again"; `locked` opens C-24, and a crate gone goes to C-12 with the gone toast. Offline
  (RoomShell's `ownOffline`): search still answers, a ＋ toasts the wait line and sends nothing, and from 3 characters
  "Online search needs a connection" stands in for the online part. Esc clears a typed query.
- **Tests:** `tests/playwright/specs/probe/room-add-songs.spec.ts` and `room-crate-editor.spec.ts`; the list rules
  are unit-tested (`add-songs.test.ts`).
- shortcut: the parity project skips every `(client)` pair until its harness joins a phone, so C-14-AT-04 is compared
  from the probe's frames.

### C-22 Take host

`src/lib/client/host/TakeHostSheet.svelte` (ENC-HOST-422) on C9's `ResponsiveSheet`; the views and writes are
`take-host.ts`, and C17's `SumRows` and `LockPlate` sit beside it for C-23 to C-25.

- **Three views:** no host (Take host?), someone else (`{host} is the host`, the lock plate and Ask), and you (Open
  Host controls). A host away past grace is still the other view.
- **Not optimistic:** Take host shows loading until the server answers. A 409 `host_taken` re-renders the sheet as
  the winner's view with no toast, until the room's next change of host names who hosts (#4940). A win closes the sheet, toasts with Undo (the `DELETE`), and the screen routes to
  `/room/host` after the close, at once under reduced motion. Undo pushes `/room` (`goToPlace`), or stays when already
  there, so Back after it returns to `/room/host` rather than a second `/room`. Offline, Take host is disabled with
  "Reconnecting…" alone: nothing is queued.
- **Ask** sends one POST however often it's tapped, here and on C-23 (#5311).
- **A change of host** toasts on every other phone: "{name} is the host" ("… now" after a hand-over), or "Room
  controls are open to everyone" when it ends (#5309).
- **The Room sheet's host row** opens it through `ontakehost` when you're not the host; as the host it goes to
  `/room/host`.
- **A sheet body that scrolls** takes focus so the keyboard can scroll it; one that fits stays out of
  the tab order (`ResponsiveSheet`).
- **Over the routes**, `probe/host-take-become.spec.ts` holds AT-03 (from the hub: Not now takes its entry back, Take
  host replaces it with `/room/host`, Back is `/room`) and AT-05 from a guest's phone; it holds C-25's AT-05 to AT-09
  too (AT-07 waits for core's own expiry of a 20 s invite, `ENCORE_HOST_INVITE_MS` in a fixtures build, with the
  phone's clock 30 s ahead of core's and 30 s behind).
- **Lean copy (#3548):** the quiet-lift line alone, "Locks lift if your phone is quiet for 5 min." (#4654); the
  other view's lock plate has no body.
- shortcut: AT-04's parity pairs wait for the parity harness's app side to join a phone and preview.

### C-23 Host controls

`src/routes/(client)/room/host/+page.svelte` (ENC-HOST-423; Who can do what since ENC-NGSET-008), a Room settings
page in `RoomShell` (Back to `/room`), titled Who can do what. The rows and writes are `client/host/host-controls.ts`
(`WHO_ROWS`, `rowLock`).

- **Three views from `room.host`:** you (seven Anyone / Host rows, then Stop being host), someone else (`{host} is the
  host` and Ask), and nobody (the hint plate and Take host, which opens C-22 over the page and closes back to it).
- **Seven rows over ten controls (AT-SET-21):** Skip, Pause and restart, Key and guide, The line, Change settings,
  Remove people and End the night, each a C13 segmented row. Change settings holds four (`settings`, `screens`,
  `crates`, `phases`); the rest one each. A row reads Host when any of its controls is locked, and setting it locks
  or unlocks all of them. On the canvas each bar sits at its row's end beside the label, at least 8rem wide (r6
  spot-hostctl, #6350); the phone keeps it under the label.
- **Optimistic (C-SET-01):** each tap sends the whole `{ locks, all }`, built on the last one sent, so quick taps on
  two rows both count; a refusal rolls the row back. A polite live region says "Locked {label}" or "Unlocked
  {label}".
- **Lock everything (AT-SET-22)** is Room settings' row (the `all` flag). Under it every row reads Host; a row set to
  Anyone turns it off and keeps the other nine controls locked.
- **Stop being host** asks in its row (`SettingsConfirmRow`, Cancel or Stop); Stop toasts with Undo, which posts the
  kept state back inside 5 s (D-40), and `/room` takes the page's entry, so Back never reopens the page as the host.
- **Hand over** is C-11's Make host on the person page (AT-SET-20). A decline or expiry reaches the host's phone on
  any page as `event host.invite-answer` (`client/host/invite-answer.ts`, wired in the shell); Ask someone else opens
  People. An accept toasts "{name} is the host now" on the old host's phone, on any page (`lock-toasts.ts`).
- **Offline**, every row and Stop are disabled with the reconnecting line, and nothing is queued.
- Dev fixtures: `?state=handover-pending` (an invite to Priya, which this page doesn't show) and `?state=lock-all`;
  with `host=me`, a state's locks and invite stay with this phone. `?state=hand-over` opens nothing now (the
  prototype's `#handto` sheet); its pair is marked as intended.
- **AT-02's quality matrix** is `flow/host-controls-quality.spec.ts` on a fixture build: all five states at 320, 390,
  768 and 1280.

### C-24 Locked by the host

A locked room control keeps its place with a lock (`party.me.capabilities`, never `locks[]`, AR-12), and tapping it
toasts "{host} locked this" and opens nothing (AT-SET-23): `openLocked(control)` (`client/host/locked.svelte.ts`).
ENC-NGSET-008 removed C-24's sheet (`LockedSheet`, `PartyLocked`).

- **Where it toasts from:** the playback row's Restart, Pause and Skip, the line's "{host}'s line" heading, the Room
  sheet's End the night, a crate's Edit crate, Screens' rows and Add a screen. C-01 and the Room settings pages show
  the page plate instead (`RoomShell`, whose quiet-host minutes run on the 15 s `lockClock`; `lockViewOf` in
  `client/host/lock.ts`).
- **Ask {host}** is the toast's action: it sends D-40's ask for that control, so the control's name ("Skip: locked by
  Alex. Ask Alex") still says what a tap offers. With no host, the toast has no action.
- **History and focus:** a toast, so no entry, and focus stays on the control.
- **A refused op** (`reject locked`, a race) rolls back, then toasts for its control (`controlOfOp`, the ops sink's
  `locked`).
- **On the host's phone**, an ask toasts "{name} asked about {what}." When the server lifts a quiet host's locks
  (`notice.open`), guests get "{host}'s phone went quiet: room controls are open"
  (`client/host/lock-toasts.ts`).
- **Offline beats locked:** the control is disabled with the offline line, and the lock glyph goes.
- Dev fixtures: `?state=locked-skip` and `host-quiet` set Alex's preset locks (and quiet phone); the prototype's sheet
  over them has no app side, and their pairs are marked as intended.
- **One settings lock (#3653):** `settings` locks Turns, TV look and sound together, so the prototype's `#locked/turns`
  (TV look locked, Turns open) has no app state. C-24 §2 marks that row prototype only, and its pair has no app URL
  (`NO_APP_STATE`).
- shortcut:
  - The ⋯ menus still leave out locked items, rather than listing them with "Locked" (C-ROW-04). They wait for the
    row menus in flight in G-21 and G-13.
  - The C-01 hub's End the night keeps its own sheet, without Ask, until the room pages settle.

### C-25 Become host?

`src/lib/client/host/BecomeHostSheet.svelte` (ENC-HOST-425); `PartyBecomeHost.svelte` in the `(client)` layout opens it,
and the countdown and answers are `become-host.ts`.

- **Opened from `MeView.hostInvite`**, which the snapshot and `me.patch` carry (D-40), so a reload reopens it with the
  time left and a newer invite replaces the older. It lives in the `(client)` layout only, so an invite during your
  turn waits for a `(client)` page (R4A-21).
- **× is not an answer:** the invite stays, and the Now bar's handle dot says "{name} wants to make you the host" (it
  outranks the lock dot) until it is answered or expires. One that runs out while closed toasts "{name}'s host invite
  expired."; one the host cancels closes with no toast. One voided because the inviter left, stopped hosting or was
  released toasts the same line, open or closed (`host.invite-cancelled { reason: 'stale' }`, #4941).
- **Not optimistic:** Accept loads until the server answers. Accept toasts with a Host controls action, No thanks tells
  the host. A 410 shows the Expired view; a 409 `stale` or 403 (the inviter stopped being host) closes with the expired
  toast. In a room with no host (an invite from C-11's Make host), No thanks toasts "Told {name}: no thanks." alone.
  Offline, both answers are disabled with "Reconnecting…"; No thanks stays focusable and toasts it on a tap.
- **The countdown** is `mm:ss` in tabular figures, ticking each second, announced once at 30 s left.
- **Lean copy (#3548):** one row ("{name} locked {n} controls" or "Nothing is locked"); the question is the dialog's
  description; Expired has no body.
- **The time left** is the disclosure kit's `CountdownChip` beside the inviter's chip.
- **Core's clock (#3744, as G-28's #3740):** the countdown, the Expired view and the closed invite's toast all read
  `party.serverNow()`, so a phone whose clock is off neither ends the invite early nor misses its end. An invite that
  leaves `MeView` within 2 s of its end ran out (core's own expiry): the open sheet stays for its Expired view, and a
  closed one toasts. One that leaves earlier was cancelled or answered on another phone, and closes with no toast; so
  does one that leaves once you're the host, however near its end (accepted on another phone; core sends the host
  and the invite's end in one delta).
- shortcut: the dot's drawer row that reopens the sheet is G-20's, and the toast's Host controls is C-23's
  `/room/host` (#2066).

### This box (C-01)

`src/routes/(client)/room/box/+page.svelte` (ENC-NGSET-010); the reads and the doors are
`src/lib/client/room/this-box.ts`. The handoff pins no screen ID of its own for This box, so it carries its parent's,
C-01 Room settings.

- **The Server admin's only.** Room settings ends with a quiet group holding one row, This box, when
  `MeView.isAdmin` is true (the phone's own admin session, #5274). A host or a guest has no row, and
  `+page.server.ts` answers 404 when `locals.caller.isAdmin` is false. The admin routes it reads check the session
  again. On the wide canvas the row opens This box on the right, lit like any other row (AT-SET-33).
- **Two rows save in place**, through A-16's `PUT /api/admin/rules`:
  - Processing at once is the `boxSteps` stepper. It stops at the room's Songs in queue, and the minus says why
    (AT-SET-03, NG-071 (5)).
  - Remake songs at higher quality is a switch.
- **Every other row is a door into its admin page.** The models, Lyric timing and Quality ceiling open A-09. Audio
  source opens A-15, Workers A-07, Join address A-14, Library A-11, Accounts A-17 and Processing stats A-23. Song
  logs opens A-23's failed songs, each of which opens its A-24 log.
- **Values only once their read is in:** Quality ceiling from the rules, Workers ("2 connected") and Join address
  from the admin snapshot.
- Storage, ports and worker devices reads "Set on the box", which is read only. Sign out everywhere is confirmed in
  its row, then goes back to Room settings.

### My playlists (G-12)

`src/lib/client/playlists/MyPlaylists.svelte` at `/playlists` (ENC-PL-112), replacing the stand-in.

- **The lists** live in their own client module (`playlists.svelte.ts`), not the party store: they are not room state
  (AR-42). It reads `GET /api/me/playlists` (D-08) and mirrors the answer on the phone (`cache.ts`, a versioned
  localStorage key), so offline, or after a failed read, the page shows the lists saved on this phone. The copy names
  its owner (the person, else the singer): someone else on the phone never sees it. Every snapshot, and a removal,
  clear the copies that aren't the current guest's (`forgetPlaylists`, from `session.ts`), so after I'm someone else,
  Sign out phones or Delete me they are gone at the next snapshot, not at that moment. Each snapshot also remembers
  who the phone is (`enc.playlist.owner.v1`). While offline (`offlineNow`), before a snapshot names `me`, as on a
  cold load offline, `phoneOwner` answers with that, so G-12 and G-13 still read their copies and an offline edit
  still waits. Online it never guesses: the snapshot on the way says who this is. A removal clears it with the rest,
  and so do a successful join and Leave the room (`forgetThisPhone`), so a new guest on the phone never reads the
  last one's. `forgetThisPhone` also deletes the pages and `__data.json` the service worker kept (`forgetSessionPages`),
  which the server built for the last singer and would serve offline to the next, their Surprise song included (#4596).
  A lost phone that was signed out from elsewhere and stays offline still shows its owner's lists until its next
  snapshot. No push
  channel: it reads again when the page shows, after a reconnect, and when this phone becomes someone else.
- **The page:** "Your playlists"; one `PlaylistLine` per list (the first three songs' art overlapped, one at 320;
  the name and count; a chevron), named "Road trip, 6 songs"; New playlist; then the footnote (kept with your
  account, tonight only, or offline) with Keep for next time when they don't last. A first-time guest gets the
  empty box with the one primary, New playlist. Loading is S-04's rows; a failed read with nothing saved is one line
  and Try again.
- **Offline**, New playlist dims (a list needs a server id, AR-23c): C8's `offline`, lean P3, so a tap says
  "Reconnecting… try again in a moment" (#4958). The footnote is "Saved on this phone", with no second sentence.
- **Parity:** `?state=first-time` serves no lists, for the empty box (G-12-AT-01, #4961).
- **Tablet and wide** (ENC-WIDE-011): over 37.5em the page is centred two phones wide and the lists go two-up. From
  64em it starts at the content column's left edge, and the title is the display size (R2-07, R2-08).
  With the side panel open the column narrows and nothing else changes.
- **Canvas** (#6047, spot-playlists): the title is the body face at title size beside Back, and the lists are one
  column of flat ruled rows (`PlaylistLine`'s `flat`: no art, no fill, the name over the count, then ›), with New
  playlist as the first row.
- New playlist opens G-14's sheet (on the canvas its page), and Keep for next time opens G-31's `/you/account` (DL-BLD-191). The empty
  box's line bolds **Save to playlist**, as G-13's does.

### Playlist (G-13)

`src/lib/client/playlists/PlaylistPage.svelte` at `/playlists/[id]` (ENC-PL-113).

- **The list** is `OnePlaylist` (`playlist.svelte.ts`): `GET /api/me/playlists/{id}` (D-08), kept on the phone per
  list for its owner, as G-12's copy is, and so are the offline edits below. An unknown id or someone else's list is
  the in-page gone state, not S-03. The rows and their one tag
  (can't-make, then in your songs, prep, held) come from `rowsOf` in `playlist.ts`, which is unit-tested.
- **Under the name** (lean, R5-23): the count, then a P1 `InfoPop` (i), "Who sees this list", that opens "Only you
  see this list.".
- **Edits:** move and remove show at once (AR-22), then go as `PUT …/items` with an `Idempotency-Key`; the reply's
  order wins, a failure rolls back with Couldn't save. A grip drop and a remove toast with Undo (`op: 'undo'` with the
  reply's token); ⋯'s Move up and Move down only announce. After a remove, focus goes to the next row's open button.
- **Offline** (AR-23c) the edits go on the own-edit queue (`OpQueue.write`), each with its own `opId`, and are sent
  after the next snapshot wherever the guest is; a refused one says Couldn't save. Until then the page shows them
  over the server's list (`waiting`). They are the person's, not the night's: bound to their owner (the person, else
  the singer), they outlive the night and are kept even before a cold load's first snapshot, for the owner this phone
  last was. The old page-only store's rows (`enc.playlist.pending.v1`) go onto the queue once, each with its `opId`
  (#5292, #5315). A list
  deleted on another phone answers an edit `not_found`, which reads it again into the gone state. Delete playlist
  dims, and a tap says why (C8's `offline`, lean P3, #4958).
- **Rows** are C6 `LineRow` in its `playlist` context: art and words are one button (the song's sheet), the title
  wraps in full, the art drops at 320; ⋯ leads with Add to your songs, In your songs · see the line, or a disabled
  Can't add tonight. A song gone from the library is struck through, with only Remove.
- Rename opens G-14's sheet, and the list is read again when it closes.
- **Delete playlist (G-17, ENC-PL-117)** opens S-06's `Confirm` ("Delete {name}?", "The songs stay in the library.",
  Delete it and Cancel), with no history entry (AR-34). Delete it sends `DELETE /api/me/playlists/{id}`; the list
  leaves My playlists and the phone's copy at once (`playlists.drop`, AR-22, #4959), then My playlists takes this
  entry's place (so Back never reopens the list) and its `<h1>` takes focus. The toast "Deleted {name}" has Undo, which
  posts `…/restore { undo }` and reads the lists again. A failure keeps the confirm open with Couldn't save; a list
  deleted on another phone goes to My playlists with no toast.
  Offline, Delete playlist dims and a tap says why, opening nothing: a delete is never queued (AR-23c).
- Songs refresh on show and reconnect, not on `song.upsert`.
- **Tablet and wide** (ENC-WIDE-011): over 37.5em the page is centred two phones wide. Its songs stay one column, as
  the prototype renders them (DL-00-34). From 64em it starts at the content column's left edge, the title is the
  display size, and Rename takes its natural width. Delete
  playlist is a quiet underlined link (R2-07 to R2-09). With a mouse the grip waits for the row's hover or focus,
  keeping its 44 px, and ⋯ always shows. A mouse drag never swipes (C-ROW-05, G-13-AT-11).
- **The canvas** (ENC-NGW-010, spot-playlist and spot-playlist-edit): the name is the head's `<h1>` between Back and
  ⋯, at a pushed page's size, over a small mosaic and the count; a hairline parts the rows across the text width,
  and the first row never peeks (`SongRow` skips it on the canvas). The header ⋯ pushes Playlist options
  (`/playlists/[id]/options`), whose Rename steps back to the list first and then pushes G-14's page, so Save and Back
  from Rename land on the list, never on Options (#6047). Edit order's head is Back and the title Edit order, the name
  under the mosaic; its Back leaves the mode as Done does.

### New or rename playlist (G-14)

`src/lib/client/playlists/PlaylistNameSheet.svelte` (ENC-PL-114), mounted by the `(client)` layout when
`page.state.sheet` is `playlist-name`. `openPlaylistName(id?)` pushes it on the page's own URL, so Back closes it and a
cold load never reopens it. G-12's New playlist opens it new, and G-13's Rename opens it for that list.

- **The sheet:** "New playlist" or "Rename playlist", the Name field (24 UTF-16 code units, as `maxlength` and the
  server count; 24 px, so iOS doesn't zoom), and for a new one the four Ideas chips (`IdeaChips`, plain
  buttons that fill the field). One primary in the footer: Create playlist or Save name. Enter submits.
- **Checks:** `nameOf` in `name.ts` (unit-tested) trims and checks the length. An empty name is the error plate ("Give
  it a name"), the field `aria-invalid` and focused; typing clears it.
- **Create:** `POST /api/me/playlists`, "Made {name}", then the new list. The sheet's entry is taken back first and
  the list is a plain navigation from the page under it, so Back from the list is that page, never the sheet. A
  `replaceState` goto over the shallow entry left SvelteKit showing the list when Back popped it.
- **Rename:** `PATCH /api/me/playlists/{id}`, starting from the current name, "Renamed to {name}", then close. A list
  deleted elsewhere closes the sheet into G-13's gone state.
- **Failures:** the sheet stays open with the name, and the toast is Couldn't save, or the rate-limit line.
- **Offline:** Save name goes on the own-edit queue, which says "Saved on this phone" and sends it (G-14 §5, #5292);
  Create is dimmed, and a tap says "Reconnecting… try again in a moment".
- The draft of a new one is kept for the session.
- **Parity** (D-32): `?state=new-list` opens it on load over the page, Rename with `&list=<id>`, song mode with
  `&song=<mediaId>`; its pairs load it over Discover, as the prototype's cold `#newlist` draws it.
- **The canvas** (ENC-NGW-010, spot-playlist-name): `openPlaylistName` pushes a centre page with its own URL,
  `/playlists/new` or `/playlists/[id]/rename`, the same form (`asPage`) in `EncPushPage`: Back and the title, the
  field, the ideas, then the primary under them. Create replaces the page's entry with the new list, so Back is the
  page under it; Save name goes back. Song mode stays the sheet (G-15's own page is ENC-NGW-008).
- **Song mode** (G-15's New playlist, `openPlaylistNameFor`): the song card under the chips (its art, "Goes in first"
  and the title; the store's song, else the detail's). Create
  makes the list, puts the song in (`PUT …/items { op: 'add' }`), and goes back two entries to the song sheet, or one
  to G-15 when a cold load opened it (`saveCold`), then toasts "Saved {title} to {name}".
- **Tablet and wide** (ENC-WIDE-011; G-15 and G-17's sheets the same): over 37.5em it is a bottom sheet 1.6
  phones wide, centred. From 64em it is the centred 546 px dialog with no grab zone (C-SHT-03), over the side panel
  when that is open, and the panel stays mounted under it.

### Add to playlist (G-15)

`src/lib/client/playlists/SaveSheet.svelte` (ENC-PL-115), at the shallow `/save/[mediaId]`, mounted by the `(client)`
layout when `page.state.sheet` is `save`. The song sheet's Save to playlist (or "Saved", once it's in a list, from
D-36's `savedIn`) pushes it with `openSaveSheet`, so Back returns to the song sheet. A cold load of `/save/[mediaId]`
renders Discover and opens it on that entry (`openSaveSheetCold`), and × goes home.

- **The phone's Save page (ENC-NGSR-004):** on a phone, Search's ⋯ › Save to a playlist pushes
  `SavePage.svelte` at `/search/song/[mediaId]/save` (`EncPushPage`, headed by the song, `SongPushHead`). On the
  canvas every Save is this page, a centre page (ENC-NGW-008; `openSaveSheet` pushes it, and a cold `/save/…` becomes
  it). Each list is a flat `SettingsRow` (name over count, a switch, `draft` so the row shows no Saving…).
  New playlist opens the name field and Create and save in place, which makes the list with the song in it
  (`SaveState.create`). If the list is made but the song's PUT fails, it toasts "Couldn't save" and closes the field;
  the new list stays, empty. The Song page's Save to a playlist row pushes it too (AT-SR-09), and a cold load's Back
  goes to the Song page. The lists, ticks, Undo and offline queue are `save-state.svelte.ts`'s `SaveState`, shared
  with the sheet.

- **The sheet:** "Save to playlist" and "{title} · {artist}", then one `PlaylistTickRow` per list in `GET
/api/me/playlists?songId=` order. Each row is a pressed button named "{name}, {count}", in a group "Your playlists",
  and `containsItemId` says whether it is ticked. With no lists: "No playlists yet". Then New playlist (G-14 in song
  mode) and Done.
- **Ticks:** each one shows at once (`ticked` in `save.ts`, unit-tested), then goes as `PUT …/items` `add` or
  `remove`. The answer settles the item id, and a failure puts the tick back with Couldn't save. `duplicate`
  (already in it from another phone) reads the lists again. Each toasts with Undo: "Saved to {name}" (Undo removes the
  new item) or "Removed from {name}" (Undo is `op: 'undo'`, back at its old place). A remove whose answer has no token
  (another phone took it out first) shows no toast, as the playlist page does. A tap while that list's last one
  is on its way is ignored; another list still toggles, and a failure puts back only its own list (§11, #4959).
- **Offline** (DL-BLD-191): a tick shows at once and waits on the own-edit queue (`OpQueue.write`), which toasts
  "Saved on this phone" and sends it on reconnect; then the lists are read again. A read shows ticks still waiting
  over the server's (`withWaiting`). New playlist is lean P3, as C8's `offline`: a list needs a server id.
- **Order:** the server's, most recently changed first; a read while the sheet is open keeps the rows where they
  were (`keepOrder`). With no lists, the empty block waits for the song's title, with S-04's rows until then.
- **Refusals and Undo:** a refused tick says Couldn't save, or the rate-limit line. A failed Undo says why (Couldn't
  save, the rate-limit line, or "Too late to undo" for a spent token) and reads the lists again (#5297). An Undo
  tapped after Done also makes the song sheet read "Saved" again (`savedChanged`).
- shortcut: Save as the last-call primary comes later (G-21 Mine's ⋯ › Save to playlist opens it, #2780).
- **Tablet and wide**: as G-14's sheet. The side panel is layout state, not an entry, so opened from its Mine ⋯ the
  panel is still there when Done closes the dialog.

### Add all to the line (G-16): cut

Add all is cut (NG-059): a playlist's songs go into the line one at a time, from each row. ENC-NGBE-090 removed its
sheet, its `…/add-all` routes and its fixture state; G-16's parity pairs are the prototype's only.

### You (G-29)

`src/lib/client/you/You.svelte` at `/you` (ENC-YOU-129), replacing the stand-in.

- **The page** (from 64em; under it, below): "You" (focused on arrival; Back from a sub-page focuses the row that opened it instead, §6, #4980,
  held in the module across the remount), your large chip (your name, never "You"; Host when you are), then four C13
  groups, with no helper lines (the lean copy, R5-40). **The room:** one Room settings row with no heading, whose line
  is who holds the room ("Alex is the host · 1 locked", the count left out at 0; none with no host) and whose tag
  counts the setup checks to fix, on the host's or admin's phone only (#5195: a guest isn't who sets the room up). **About you:** Name and colour, Account (Tonight,
  Kept or Login set, from `MeView.kept` and `hasLogin`), Your nights and Your playlists with their counts. (This
  phone's switches, Help and Leave moved to Profile, and Log out and Delete your history to Account, each asked in its
  row: ENC-NGSET-011, G-37.)
- **Reads:** all from the party store, except the nights count (`GET /api/me/nights`, D-35) and the playlists count
  from the playlists module. The nights count shows the tab's last count at once and keeps it when a read fails
  (`nights.ts`, #4017); "–" only before any count (a spec deviation, #5139).
- **Under 64em** (ENC-NGYOU-001, you.md): the page above is replaced. The hero (`EncHero` tinted with your colour)
  holds the head, your colour dot and name, and one line: the stats line, else a guest's "3 songs tonight", else "New
  here". Then **Tonight**: "See in the line" opens Now; the duet invite waiting on you as a row (`InviteRow`, Decline
  and Accept through `answer.ts`; one that runs out says "{Name}'s invite ran out"); stepped out, "Out of the line ·
  songs kept" with Get back in; then `LineSlice`, a block per waiting song from Now to your last (`slice.ts`), split
  at the line's round markers as G-20 counts them. Yours are lit, labelled with the title (a label that would touch
  the one before drops a line; with no room on either it is left off) and open Your song, read "Purple Rain, 3rd";
  stepped-out songs follow the line, outlined. The others are hidden from screen readers behind one summary line. A
  long slice scrolls sideways from Now, with a right-edge fade only while more is off the edge; blocks are 1/13 of
  the column and never squash. With no songs, Find a song. Then the doors: Sung before, Your nights, Your playlists.
  No settings: Name and colour (Profile's hero) and Account are Profile's.
- **Stats line** (NEW-06, ENC-NGBE-006): "23 songs · 6 nights · 214 cheers", from `GET /api/me/stats`. It is absent
  until the read answers, when it fails, and with no history (all three 0).
- **Offline:** the links still work; S-01's banner is the one place that says so (the prototype's hero strip isn't
  drawn twice).
- **Wide** (64em up): the page above, unchanged: the column at the content column's left edge, 1.8 phones; the chip
  is unlit (R2-31). No stats line or Tonight: the canvas's Yours row carries the counts and the Line pane the line.

### Name and colour (G-30)

`src/lib/client/you/NameColour.svelte` at `/you/name` (ENC-YOU-130).

- **The page:** Back and "Name and colour" (focused on arrival, with no ring: `base.css` draws none on a
  `tabindex=-1` heading, which Tab never reaches), the name field (16 UTF-16 units, `maxlength` and the server alike),
  G-01's `SlotPicker` with `named` (every slot pickable, R9; under each its colour's name or "{Name} too" for someone
  here or away tonight, spaced as the prototype's `.slots button`), a preview chip, and Save pinned above the Now bar.
- **Save:** `PATCH /api/me { name, slot }` (D-34), not optimistic and never queued offline (Save is aria-disabled and a
  tap toasts "Reconnecting… try again in a moment", S-01 §6, #5130). A name someone here has (409 `duplicate`) shows "{Name}'s taken" under the field, which
  is `aria-invalid` and focused; typing clears it. An empty name puts yours back and sends nothing. Saved: the toast,
  then back to the `/you` entry it came from (or `/you` in its place), so Back from You never reaches `/you/name`.
- **The draft:** filled from `party.me`; a `me.patch` from another of your phones fills it only while untouched.
- **Save keeps the field's focus on press:** a blur would bring the Now bar back (C-NOW-03) and move the pinned Save
  up by its height mid-tap, so the tap would miss. Pinned, it keeps the prototype's `.go.stick` space under it (xl).
- shortcut: D-32's `?state=save-fails` isn't a registered fixture state yet.

### Account (G-31)

`src/lib/client/you/Account.svelte` at `/you/account` (ENC-YOU-131, ENC-NGSET-011, settings.md `account`).

- **The page:** Back and "Account" (focused on arrival), then one flat group with no title and no state plate: Keep me
  on this phone; with a login, Username; Password (its value "Set" with a login); with a login, Sign out other phones.
  Then, on a kept phone, a flat group of Log out on this phone and Delete your history (G-37). Not kept, the Password
  row is dimmed with no footnote (R5-42): it stays focusable, reads "Turn on Keep me on this phone first" as its
  description, and a tap toasts that and opens nothing (lean P3, SettingsRow's `tapReason`).
- **Every ask is in its row** (AT-SET-27, NG-069; `SettingsConfirmRow`, one open at a time), with Cancel first and
  focused, and no sheet or history entry. Esc or Cancel puts the row back with focus on it.
- **Keep me on this phone** is `SettingsConfirmRow`'s switch (`toggle`). On is `POST /api/me/keep` at once; off asks
  "Forget you on this phone?" with Forget me, because `DELETE /api/me/keep` deletes the person, its login, nights and
  playlists with no Undo (DL-E-04). A second tap while on is on its way is ignored (#4973). Each answers the whole
  `MeView`, applied as one `me.patch` (DL-E-02); a refusal toasts Too many tries or Couldn't save and the switch stays.
- **Username** is `SettingsFieldRow` with its `proof`: a tap edits the username in its row, with Current password
  under it, and Save sends `PUT /api/me/password { username, currentPassword }` ("Username changed"). Changing a login
  still needs its password (DL-BLD-42). A name that isn't 3-24 letters, numbers or _ is said in the row with nothing
  sent; taken, a wrong password (cleared and focused) and Too many tries are said in the row, which stays open.
- **Sign out other phones** asks "Sign out your other phones?" with Sign them out, then
  `DELETE /api/me/sessions/others` and "Other phones signed out."; a refusal toasts Too many tries or Couldn't save.
- **Offline:** nothing is sent or queued; each tap toasts "Reconnecting… try again in a moment". Keep, Sign out other
  phones, Log out and Delete your history say so before asking: their rows are aria-disabled with that line as their
  description, and a tap opens no ask (#6322; see [Leave, log out, delete history](#leave-log-out-delete-history-g-37)).

### Password (G-32)

`src/lib/client/you/PasswordPage.svelte` at `/you/account/password` (ENC-YOU-132, ENC-NGSET-011, settings.md
`password`), a page under Account; the checks are `password.ts` (unit-tested).

- **The page:** Back and "Password" (focused on arrival), the fields and a full-width Save. Back, and a save, return
  to Account (the entry before when it is Account, else in this one's place), and the fields go with the page. A phone
  that isn't kept has no password to set, so it lands on Account.
- **No login yet:** Username (3-24 letters, numbers or _, with its count), New password and Type it again; Save sends
  `PUT /api/me/password { username, password }` and toasts "Password set. Log in as {username} on any phone.", the
  username just set (the #4980 ruling).
- **With a login:** Current password, then the new one twice; Save sends `{ password, currentPassword }`, the server
  signs out the other phones, and the toast says so. The username is changed in its row on Account. Type it again
  stays, beyond the spec's one field, since a mistyped new password would lock the login out on other phones.
- **Checks first:** under 8 is "That password is too short", two different ones "The two don't match", each on the
  plate, scrolled into view and in New password's description, with it focused; a username that isn't 3-24 letters,
  numbers or _ is said under the field. Nothing is sent for any of them.
- **Refusals:** a taken username (409) under Username; a wrong current password (401 `bad_login`) under Current
  password, which is cleared and focused; `rate_limited` on the plate; anything else Couldn't save, the page kept.
- **Offline**, Save is dimmed and a tap toasts why; a password is never queued or stored.

### Profile (ENC-NGSET-011)

`src/lib/client/you/ProfilePage.svelte` at `/profile` (settings.md `profile`, AT-SET-26), with `LyricPreview.svelte`
and `exits.ts`; its screen id is `profile`. It replaces Phone settings (G-35, `/you/phone`), whose URL now answers
308 to `/profile` (`you/phone/+server.ts`, keeping the query); `pairs.spec.ts` lists G-35 in `REMOVED`, so its
generated pair no longer runs.

- **The page:** a pushed page titled Profile with Back to Home. The hero (an outline ring in your colour on the raised
  surface, with its glow, and your name) is one link to Name and colour, "Edit name and colour". Under it, outside
  the link so a screen reader reads it, "N sung · M nights" (AT-W-28, NEW-06) from `GET /api/me/stats`: "–" for each
  until the first answer, then the last answer for this singer (kept for the session, so a return or a failed read
  shows it); 0 and 0 (a first-time guest, Keep off) shows no line. Then flat groups, a hairline over each row and none
  under the last: Buzz when I'm next, Bigger lyrics (its preview line opens in the
  row, cyan, in the sign face × 1.35, `aria-hidden`), Reduce motion; Account ("Kept on this phone" or "Tonight"),
  Help and about (the version), and on the canvas Home shelves; then Leave the room as an in-row confirm (Stay and
  Leave, no sheet), disabled offline. On the canvas Home shelves comes first in its group (the wide mock's order).
- **Wide, two panes** (ENC-NGSET-015, settings.md §1 Wide, AT-SET-34): on the canvas `profile/+layout.svelte` and
  `you/+layout.svelte` draw `ProfilePage` as `SettingsSplit`'s list, and Home shelves (and a shelf's options under
  it, a deeper page with the small back row), Name and colour, Account and Help and about open on the right
  (`/profile` itself leaves it blank; You and its other pages keep their own column). The open row lights; the hero
  is the list's first row, the avatar at its start, lit while Name and colour is open, and named by its text. The open
  page finds `PushSplitPage`'s context (`shell/push/push-split.ts`): `EncPushPage` and the /you pages drop
  their head and banner and tell the list their title, and Name and colour's Save lands on `/profile`. The two
  layouts mount the list again between `/profile` and `/you/*`, so `ProfilePage` moves focus itself there (the right
  side's first control, or back on the row it left). Under 64em one pane shows at a time: the list's head goes and the
  right side's back row (named Profile, or Esc) returns to `/profile`. Account's Password page (G-32) opens under
  Account's row as a deeper page. The phone under 37.5em is unchanged. Tests: `probe/enc-ngset-015.spec.ts`.
- **The stats line** (AT-W-28, NEW-06): on the canvas the hero's name has "23 sung · 6 nights" under it, read once
  from `GET /api/me/stats`; with nothing sung, or a failed read, there is no line. Tests: `probe/wide-you.spec.ts`.
- **This phone's own:** the switches write the device store (`device.svelte.ts`, `enc-device`) and nothing reaches
  the box (AR-43), so they work offline and add no history entry. Reduce motion sets `html[data-motion]` at once, and
  `app.html`'s pre-paint script has it from a reload's first paint (AR-44).
- **A phone that can't buzz** (no `navigator.vibrate`): Buzz is disabled and off, its helper "Can't buzz here: the
  screen lights up". A fixture build's `?state=no-buzz` (D-32) draws it on any phone.
- **Back** from Account, Name and colour and Help returns to Profile when it opened them; Help's fallback is
  `/profile`.
- shortcut: Account keeps its state plate, its titled Keep group and its Password, Username, Keep-off and Sign out
  sheets until settings.md's `account-username` and `password` pages land.

### Help and about (G-36)

`src/lib/client/you/Help.svelte` at `/you/help` (ENC-YOU-136), with `DisclosureRow.svelte` (a native `<details>` whose
summary reads as a C13 row).

- **The page:** Back and "Help and about" (focused on arrival). **Help:** How it works (three steps), Privacy and
  Credits (what ships from the repo's `CREDITS.md`, a unit test keeps them matched) as disclosure rows with no helper
  lines (R5-48), opening in place. **About:** Version (the release, `release-version.ts`'s `ENCORE_VERSION` or `git describe`, such as `v0.2.0-148-gef83168`,
  through Vite's `define` as `__APP_VERSION__`), Room code (the room's,
  live, spaced for reading) and one quiet "The box's admin" row (AR-38 keeps "server" out of guest copy), whose value is
  `room.boxAdmin`'s first name (R5-49), with no helper line.
- **The admin door:** the row opens a sheet on a shallow entry with no URL (AR-32): "For {name}" when the box knows
  its admin's name (none otherwise), and "Where's my admin link?". Open the admin area is a full load of `/admin` (`data-sveltekit-reload`, AR-03), and Back
  to the party, ×, the scrim, Esc or Back close it, focus back on the row. The row's `href` is `/admin`, so a
  middle-click still works.
- **Guest text** names the box, never the app or its workers (R8, AR-38). Static: no fetch, so it all works offline.
- **Parity:** AT-04's Default pair compares the page above the Now bar (the bar's #3295 exception). The About rows'
  `data-row` hooks are `display: contents`, so the card draws no divider between them, as for every C13 row. The
  door's pair loads `/you/help?state=admin-door` (D-32), which opens it on load, and compares the sheet alone: the
  prototype draws it over Room settings.

### Sung before (NG-044)

`src/lib/client/you/SungBefore.svelte` at `/you/sung` (ENC-NGYOU-003), from G-29's About you row and, on wide, the
canvas's Yours row (`wide/YoursDoors.svelte`, whose Sung before and Your nights counts are one `GET /api/me/stats`).

- **The page:** a pushed page (Back, "Sung before"), then each song sung in a kept night, the latest first
  (`GET /api/me/songs`, NEW-05), as SongRows: "{artist} · key {n} · guide {Off|Low|Full}", the guide part left out
  while the song follows the room's guide. A row swipes or taps + to add (the server adds it at that key and guide),
  pushes the song's own page (below; a song the room can't play opens the song sheet, for its plate and
  alternatives), and its ⋯ has Add, Save, Sing with someone and Report a problem. A failed read shows Try again; none
  sung is one line. On wide it is a centre page.
- **A song you sang** (you-song, ENC-NGBE-004 #5929): `you/SungSong.svelte` at `/you/sung/[mediaId]`. The title and
  artist head it, then the art beside "3:51 · you sang it 3×, last on Fri" (`timesSung`; the weekday within the
  week, else the date, `lastOn`). Your setting is Key (−4 to +4) and Guide (Off / Low / Full, ⋯ for the exact level),
  the ones its next add uses. Each change shows at once and is saved with `PUT /api/me/songs/{mediaId}/prefs`; only
  the latest answer moves the rows, and a failed save puts back the server's value with "Couldn't save". Then Add to
  the line, which waits saying "In the line" while it is already yours there, and is absent for a song the room
  can't play. Back re-reads Sung before, so the row reads the new key (AT-BE-05). A song you never sang says so.
- **Canvas** (#6047, r6 spot-sung and spot-you-song): both titles are in the body face beside Back, and Sung
  before's rows put their art under Back. The song's page has its title alone (the artist line is left out), and
  Your setting is in the body face. r6's "Most recent first" label is left out: the order needs no words.

### Your nights (G-33)

`src/lib/client/you/YourNights.svelte` at `/you/nights` (ENC-RECAP-133), with `NightRow.svelte`.

- **The page:** Back and "Your nights" (focused on arrival), the History group's Keep my nights switch, then the
  nights this person kept, newest first: each row the best song's art, the date (the server's, in the phone's zone),
  and "{place} · {n} songs · {cheers} cheers" ("a party" when the room is gone). The rows are flat, edge to edge with
  hairlines between, as Sung before's (ENC-NGYOU-003). No nights, or Keep off, is the empty block, which says which.
- **One fetch:** `loadNights` (`GET /api/me/nights`, D-35), which also refreshes You's count; a failure shows "Some of
  this didn't load" and Try again, which puts focus back on the title once the list is in. With a list this phone
  already read, any failed load (offline or not) shows that list instead, with no sign of the failure: it is seconds
  old (the #5369 ruling, nit 12). Offline, a row's tap toasts "Reconnecting…" and stays, as G-34 can't load (#5365).
  Keep my nights saves through C13 with `PUT /api/me/nights/keep`, optimistic, rolled
  back with Couldn't save (a second tap retries, no Try again: the #4980 ruling), and disabled offline with "Changes
  wait until you're back." (never queued).
- **Back** (AR-42): the `/you` entry it came from, else `/you` in its place. A row opens the night, G-34.
- shortcut: AT-04's parity pair runs once G-29's switch PR serves `/you` unpreviewed.

### Your night (G-34)

`src/lib/client/you/YourNight.svelte` at `/you/nights/[id]` (ENC-RECAP-134), with `RecapCard.svelte`; the card rules
are `night.ts` (unit-tested).

- **The page:** Back and the night's date, or "Tonight" (focused on arrival; "Your night" until a past night loads,
  ENC-NGYOU-003), the rail of recap cards (each its
  label, the big line in the sign face with its colour's glow, the sub line and the position dots) and Save picture
  pinned above the Now bar, with no "Swipe for more cards." line (less text). The rail snaps a card to the centre, and only it scrolls
  sideways; Tab reaches it, and ← / → move one card (a jump under reduced motion).
- **A past night** (`GET /api/me/nights/{id}`, D-35): who and where, what you sang, the cheers, the duet partner if
  there was one, and the room's top song. The partner's first name comes with `NightRecap.with`, since they are seldom
  in tonight's room. **Tonight** (`GET /api/me/nights/tonight`): the room, what you sang or "Not this time", your
  best, your duet, and the night's loudest; its room numbers are the store's live `recap` (D-17) when it has one.
- **The load** is universal (`+page.ts`): an unknown or deleted night, or one you sang nothing in, is the API's 404 and
  S-03, and so is any night on a phone with no session (`not_joined`); any other failure is the error line with Try
  again under the page's title row, focus on the title on arrival and after Try again (#5368), and no Save picture.
  While it loads, the title row is live (Back works, focus on the title) over one S-04 story card (#5538).
- **Save picture** draws the card in view with `night-picture.ts` (the old page's renderer), in that card's colour,
  then shares or downloads the PNG, named `encore-night-<yyyy-mm-dd>.png` for the night's date (`NightRecap.day`,
  in the phone's zone; today for tonight), and toasts "Saved to your photos."; no server call, so it works offline. A share
  sheet closed without sharing says nothing and leaves the button as it was (§5, #4980).
- **Back** (AR-42): the parent entry it came from (`/you/nights`, or `/you` for tonight), else the parent in its
  place.
- **Canvas** (#6047, r6 spot-night): the title is the body face at title size beside Back. One card fills the
  column at 4:5, capped at the screen's height so Save picture stays in view, and the five still page with the dots
  and ← / →. A past night's G-33 row line (place · songs · cheers) sits under it, then Save picture, plain and not
  pinned.
- shortcut: the page waits on its load (for S-03's 404), so S-04's story card shows only while a fixture room holds
  loads; `tonight` after the night ended isn't redirected to its saved id yet; AT-04's parity pairs run once G-29's
  switch PR serves `/you` unpreviewed.

### Leave, log out, delete history (G-37)

Three in-row confirms (ENC-YOU-137, ENC-NGSET-011, NG-069), each `SettingsConfirmRow` with no sheet and no history
entry: Leave on Profile ("Leave {room}?", Stay / Leave), and on a kept phone's Account, Log out on this phone ("Log out
on this phone?", Cancel / Log out, its row in body ink) and Delete your history ("Delete your history?", Cancel /
Delete). The safe answer takes focus; it or Esc puts the row back, focused. The You tab (G-29) has no exits. The
actions are `exits.ts`'s.

- **Leave:** `POST /api/room/leave`, then `/join` in place of the page (AR-30) and "You left the room" at the
  top, under the code boxes (#5194). A session already over (`not_joined`) counts as left. The browser's Back from
  `/join` meets AR-31's guard, so it never shows a room page again (`/` is a room route); G-02's own Back goes to the
  room just left, its G-01 (`page.state.left`, #5195).
- **Log out on this phone:** `DELETE /api/me/session`, which also unlinks tonight's session from the person (songs
  already sung keep it), so the room's view agrees after a reload. The phone forgets you (its playlist copies,
  `me.patch` kept and hasLogin off): both rows go, Account reads Tonight and its heading takes focus (§6, #4980).
  "Logged out on this phone."
- **Delete your history:** `DELETE /api/me/history`; You's Your nights reads 0. "Your history is deleted." Either one
  refused with `not_joined` goes to `/join` as Leave does (#5369, nit 11).
- **Refused:** the row closes and a toast says Couldn't save, or Too many tries; never queued offline (AR-23).
- **Offline** (S-01 §6, #6267): `SettingsConfirmRow`'s `offline` makes the row, and its act if the ask is already
  open, aria-disabled with "Reconnecting… try again in a moment" as its description; a tap toasts that and asks
  nothing. It stays in the Tab order, as `SettingsRow`'s `offline` does. `SettingsPendingRow` and `SettingsFieldRow`
  take the same `offline`. Room settings, Who's host, Screens, a crate, a person and This box pass `RoomShell`'s
  `ownOffline` (#6335), so every row on them waits offline itself instead of the shell's fieldset disabling the page.
- Account's `?state=confirm-logout|confirm-delhist` (D-32) opens that ask on load once its row can be pressed.
  `pairs.spec.ts` lists S-06's three `/you` pairs in `REMOVED`: no confirm sheet opens there now.

### C8 buttons

`ui/button` holds one set, the Encore one, and `ui/alert` the C12 plates (#2177). A disabled C8 button is a native `disabled` button, so Tab skips it; its
`disabledReason` sits beside it, linked by `aria-describedby` (C-BTN-02). A disabled C4 browse tile is the
opposite on purpose: it keeps `aria-disabled` and stays focusable, so its caption, the reason, can still be
reached (02 C4). The Encore set's weight is written `font-(--enc-font-weight-bold)`: `cn()` is plain tailwind-merge,
which reads a named `font-enc-bold` as a family and drops `font-sign` for it. A label wraps between words
(`overflow-wrap: break-word`), so a button is never narrower than its longest word and a row wraps or the button
grows first; `max-w-full` keeps a word wider than the whole column breaking rather than scrolling the page (#5221).

A phone sheet's footer buttons come from `enc/sheet/SheetActions` (#5852): `primary` (filled by default) then
`secondary` (quiet by default), each action-size and block wide, with any Button prop passed through. Its type asks
for `disabledReason` whenever `disabled` is set, as the C-BTN-02 lint does for a hand-written Button.

### Disclosure kit (lean §3.6b, #3548)

`src/lib/components/enc/disclosure/` holds the lean copy's three disclosure patterns and the countdown chip; the
gallery's Disclosure section shows them all.

- P1 `InfoPop`: a label and its (i), opening one `role="note"` sentence. Tap only; `hover` adds hover and focus
  for admin desktop. Esc, Back, a tap outside or on (i) closes it.
- P2 `DetailsRow`: a native `<details>` row whose panel opens under it.
- P3: C8's `reasonToast` keeps a disabled button `aria-disabled` and focusable, hides its reason (still its
  `aria-describedby`) and toasts it on tap or Enter, at most once per 1.5 s (`reason.ts`). `offline` dims a button
  for the connection: its reason is "Reconnecting… try again in a moment", and its own `disabledReason` wins.
  Plain `disabled` is unchanged. SettingsRow's `offline` does the same for a button row (its helper stays); a
  link, stepper or segmented row shows that reason as its helper.
- `CountdownChip` ticks an invite's `expiresAt` as m:ss and only calls `onexpire` at 0:00, since core expires
  invites. A header's "Reconnecting…" while offline is a warn `Tag` with the wifi icon, not a live region; the
  shell's `conn-status` line reads it (#5253).

A chip's plate comes from `enc/chip/Chip` (#5852): the phone's singer chip and the TV's name, cheer and host chips
draw on it. It owns the outline (`ring`, the TV Ring dimmed by the phase unless `full`; `dashed` for someone away),
the type step (`size`) and the edge spacing (`lead`); `bare` is the row without a plate. What sits inside, and every
word, is the caller's. Its selectors stay at one class, so a screen's `.x > .chip` still places it.

A person's initial disc comes from `enc/avatar/Avatar` (#5852): the phone's bubble and singer chip, and the TV's
chips, bubbles and intro dot. It takes the disc's and the initial's sizes as CSS lengths, `away` rings it in the
colour, and `name` adds the screen-reader name and hides the initial. `structure:count` counts any other component
that calls `personInitial(` as a copy.

### The error page (S-02, S-03)

`src/routes/+error.svelte` renders S-03 for a 404 on a client route and S-02 for every other failure, each as C16's
`MomentShell` with one C8 Back to the room. S-03 has the search disc and "That doesn't exist"; S-02 has the alert disc and
"Something broke". Neither page echoes the URL or the thrown message. It imports no party store, sheet or Now bar, so it
renders when those are what broke. It reads `page.status` and the path only, and the server and client `handleError`
hooks (`src/lib/error-report.ts`) give it `{ message: 'internal', requestId }`, logging one line under that id. That line is
the message's first line and its cause's (`errorLine`), never the stack or the rest of the message, which for a failed
query is its bound values: names and token hashes (AR-27, AR-28, #4631). Every server log that can carry a database error uses it too.

- Back to the room is a link to `/`. With JavaScript on, it replaces the broken entry with a full load
  (`location.replace`), so the broken URL is not one Back away (QA-11). The guards then route a phone that is not joined.
- The page draws the room's glow and ground itself, since no shell is around it. Its styles are inlined by
  `hooks.server.ts` (`data-error-page`), so it is styled with JavaScript off. It preloads the two faces it uses, since they
  are `optional`. If the root layout itself fails, SvelteKit sends `src/error.html`, which has the same title and link.
- The dev fixture door's `?state=error` makes the page's group `load` fail (`src/lib/server/fixture-fault.ts`), with or
  without `?at=`. That is how its parity pair (`/?at=theo&state=error`) and `tests/component/s02.spec.ts` reach it.
  S-03's pairs are plain 404s (`/no-such-page?at=theo`, `/you/nights/nope?at=theo`). The harness lets S-03's 404 and
  S-02's asked-for 500 through to its new-screen check; any other pair whose route 404s is a screen not served yet.
- shortcut: `/tv` and `/admin` keep the old page until their own pages ship. With no party store the page cannot read
  your place, so only `/join` drops S-02's "Your place in the line is safe".

### Loading on new screens (S-04)

A new page, sheet or list whose data comes over HTTP wraps its content in `Loading`
(`src/lib/components/enc/loading/`) with its screen's skeleton shape and loading words (S-04 §8.1). The wrapper
shows nothing for the first 300 ms, then the blocks, and after 5 s the slow line above them. It never shows the slow
line while the phone isn't online, because the S-01 banner already says why. Party data never waits this way: it is
there after the snapshot. Each skeleton group carries `data-skeleton`, has the real component's box so the swap
doesn't shift, and is `aria-hidden`; one `role=status` line reads the words. `?state=loading` (fixtures) holds every
page load open, and the lists the phone reads itself (`GET /api/me/playlists`, `…/playlists/{id}`, `/api/me/nights`,
`…/nights/{id}`, `…/nights/tonight`, through `heldRead`) never answer, so G-12, G-13, G-33 and G-34 show theirs too
(`flow/s04-loading.spec.ts`). G-34 reads the hold from the (client) layout's `held` and then fetches nothing, so it
has no server load of its own. The gallery's Skeletons section times the wait with `?delay=<ms>`.

### Join: room code (G-02)

`/join` (`(moment)`): type the 6-character code from the TV in C5's boxes (4 + 2) and press Find the party. It
is the live join since switch group 1 (ENC-JOIN-090, #2000; see The join screen).

- **Find** is `GET /api/join/{code}` (D-33), read for its status only (`src/lib/client/join/find.ts`):
  - **An answer** opens `/join/{code}` (push). The same goes for a full party (S-11) and for a night in its Undo
    window, which the preview answers `410 room_ended` (#5302): G-01's ended view and S-11 live there (G-01 is #1989).
  - **404 and 400** leave the "No party with that code" plate; **410 `code_expired`** leaves "That code has changed";
    **429** leaves the rate line; **500** leaves Something broke as a plate, so the typed code stays for a retry.
  - The plate mounts as a `role="alert"` with its words. That is the one exception to the toaster's "a region mounted
    with its text is not announced": screen readers do read an inserted alert, and focus stays in the code field
    (kept, #5254).
- **Find waits** until all 6 characters are in. "Type the whole code" isn't drawn under it (the six "ABCD 12" boxes
  show it, #5195): Find is aria-disabled and a tap toasts it (`reasonToast`, lean P3, #5234). Offline it dims, and a tap shows
  "Reconnecting… try again in a moment" (lean P3). Completing the code never submits; Enter does.
- **The plate** is an alert linked to the boxes. Focus goes back into them, and the next edit clears it.
- **Focus** starts in the boxes. Back shows only after an in-app navigation (`afterNavigate`'s `from`), or after
  G-37's Leave, when it goes to the room just left (`/join/{code}`, `page.state.left`, #5195). The box being
  typed into wears the focus ring, since the real input lies under the boxes (#3735). While Find checks, the boxes take
  no edits: the input is `readonly` (an Android keyboard can write past a refused `beforeinput`), and keeps focus. The
  browser scrolls the focused input clear of the keyboard itself, so the page adds no scroll.
- shortcut: G-01 reads the preview again rather than reuse Find's; pass it across when a cold G-01 costs too much.
- **Less text** (owner's rule): no visible "Room code" over the boxes, which the heading already says (it stays their
  accessible name), and no intro: the boxes show "ABCD 12" (R5-04), one dim character in each empty box with the caret
  before it (#3734), and a screen reader hears "4 letters, then 2 numbers" as their description.
- **Dev fixtures:** in a fixture build only, `?state=code-wrong` and `?state=code-expired` show the plates with no
  request, the expired one with empty boxes.

### Join: name and colour (G-01)

`/join/[code]` (`(moment)`, ENC-JOIN-101); the pure parts are `src/lib/client/join/name.ts`.

- **The load picks the view** from the join preview (`GET /api/join/{code}`, D-33) after `parent()`: the name view;
  "That code has changed" or "No party with that code" in place, each with a way back to G-02; the ended view (moon,
  late tone); S-11's full view. A server fault is Still looking (below). A preview refused 429 says "Too many tries"
  with Try again, which reads it again in place, over Type a room code. The preview is read again every 15 s while the
  page shows.
- **The name view:** "You're joining", the party's name as the sign, the live line, the field (16 at most, focused on
  arrival), the preview chip (blank until a name is typed, with no name read either: the field's label says it, #5195) and
  Change colour. With no name, I'm in dims and a tap
  says "Type a name first" (lean P3, R5-02); offline, a tap says "Reconnecting… try again in a moment".
- **A clash** (the name matches one here tonight under the server's own `guestNameKey`: case and runs of spaces
  folded, so "Al Ex" is not "Alex", #5304) shows "Is that you, …?" and holds I'm in;
  the plate is the reason. That's me joins as returning (offline, a tap says "Reconnecting…"); I'm someone else adds
  " B", focused and selected, with the toast.
- **Change colour** is a shallow state of the same URL (`page.state.join`): its title takes focus, the slot picker
  takes any colour (D-27), each named under its swatch with "Alex too" under a taken one (R5-03), and Back or Escape
  returns focus to Change colour. It draws no clash plate, so there a held I'm in says the clash on a tap.
- shortcut: the preview chip truncates a long name (#4598) where §11 says it wraps, until the spec says which.
- **I'm in** posts `/api/join` with one `opId` per page, closes this page's socket, tells the phone's other tabs
  (#996), and replaces the entry with home (AR-30), or with a checked `?next=` (#2947), as That's me does. No toast.
  The name it sends is cut to 16 units on a code-point boundary (`cutName`), so an emoji is never split. Home is the
  Room tab (ENC-NGSH-005, AT-J-01); the next-gen join keeps today's pages and copy (parity F-01..06 "Kept").
- **S-11, the party is full** (ENC-PROB-211), in place with no history entry: from the preview's `full` flag (it
  answers 200 with the cap and the name), or from a join refused `409 room_full` after the form was sent. "It's full
  at {n} phones. Try again in a minute." with the server's cap; Try again re-reads the preview, or re-sends a sent
  form with its `opId`, and a spot opening shows the form with the typed name kept; Back to the start replaces the
  entry with `/join`. Offline, Try again waits with its reason. A sent form's S-11 gives way when its name is taken
  meanwhile (the name view's clash plate asks, #5303), or when a refresh finds the code changed or wrong (§11).
- **That's me refused** (401) opens G-04's log in with the typed name.
- **A join refused as taken** (409 `duplicate`, #4996) counts the server's `detail.name` at once, so the clash plate
  asks with no second error plate, and the names are read again. That's me refused that way opens G-04 too; refused
  again straight after a log in, it is the error plate. G-04's "Logged in as" toast is only for the join its log in
  started. A join with no answer (a dropped request) shows "Couldn't save · Try again"; a tap sends it again with the
  same `opId`. Deviation: §7's finding view for this case is the plate, as G-04's.
- **Finding the party…** (§5): the load streams the preview (`lookup`), and the page (`+page.svelte`) shows nothing
  for 300 ms, then "Finding the party…" with a spinner and no form, then from 5 s "Still looking…", with no line
  under it, and Type the room code as the main button. A read that fails (or a server fault) is Still looking too, and is tried again
  after 3 s, doubling up to 30 s (`retryDelay`), or at once when the connection comes back (S-01's Try again). Once the preview is in, the join itself is `client/join/JoinView.svelte`; a refetch keeps it on screen.
  `?state=join-finding` and `join-slow` hold those views on a fixture build.
- **The party's sign flickers on** once, on a cold load's first render, under the `flicker-on` exception; never with
  reduced motion.
- shortcut: a starting box is S-09's (#1998).

### Join: welcome back (G-03)

The same URL as G-01. When the preview names this phone (`you`, from its own cookies only: a kept person's device,
or tonight's singer), the page greets it first. It shows the party's name (only once the room has one, R5-07), the
chip with your name and colour, the sign "Hi again, …", Start singing, I'm someone else and Log in. Focus starts on
the sign.

- **Start singing** is a returning join (`returning: true`). A device that no longer proves the person (401) or a
  name someone else took tonight (409) drops to G-01's name view with your name and colour kept
  (`returnFallsToName`); the 409 counts its `detail.name` at once and reads the preview again, so the clash plate
  asks on arrival even for a name taken since the load (#5322). Any other refusal (429, a fault) is a plate on
  Welcome back itself, with Start singing one tap away (#5323). Offline it dims, and a tap says why (lean P3). While it is
  on its way, I'm someone else and Log in do nothing: §5 says disabled, but C-BTN-02 wants a reason beside every
  disabled button and Start singing's own loading state is the only one.
- **I'm someone else** opens G-01's name view on the same URL, empty, with the suggested colour, and adds no history
  entry. The device cookie stays until a new join succeeds.
- **Dev fixtures:** `?state=returning` stands in for a recognised phone as Sam in slot 2, in fixture builds only
  (`server/fixture-returning.ts`).
- **Log in** (R5-08) opens G-04's sheet, its name filled with yours.

### Join: log in on this phone (G-04)

A sheet over `/join/[code]` (`src/lib/client/join/LoginSheet.svelte`, the pure parts in `login.ts`), at the shallow
URL `/join/[code]/login`. It opens from G-03's Log in or G-01's refused That's me. A cold load of
that URL renders the join page with the sheet open on the same entry, so closing it leaves `/join/[code]`.

- **The form:** Name (filled in) and Password, with `username` / `current-password` autocomplete and no length rule.
  Log in waits for both, saying why; offline it dims, and a tap says why (lean P3).
- **Log in** posts `/api/account/login`. A wrong name or password is one plate ("Wrong name or password"), and the
  password is cleared and focused. A 429 is "Too many tries. Wait a minute." and Log in stays enabled. A request
  that gets no answer at all is "Couldn't save · Try again". The plate sits right under the password, above Use a
  reset code (§3, §5).
- **Logged in:** the sheet's entry goes first (`closeSheetTo`), then the page makes its returning join. The join
  replaces the moment's entry with home, with the "Logged in as …" toast, so Back reaches neither. A join that
  can't happen any more (full, changed code, ended) shows that view in place.
- **Use a reset code**, a quiet link under the fields (kept from the old join, ENC-JOIN-090; not in the spec yet,
  EncoreUI-Assets issue filed): the sheet's title becomes Use a reset code and the password becomes Reset code and New
  password. Set password posts `/api/account/reset`, which keeps this phone as a login does, then joins the same way.
  A wrong name or code is "Wrong name or code" (ask the host for a new one); a password the server refuses shows its
  own sentence. Log in with a password goes back.
- **Dev fixtures:** in a fixture build only, `?state=login-error` and `?state=login-locked` show the plates with no
  request.
- **Parity:** G-04 Default is a visual pair over Welcome back (`?at=arrive&state=returning`). The prototype's password
  help and the app's Use a reset code leave the layout, and Log in is masked, since the prototype has no off state.
  The Error pair stays behaviour-only: the prototype's plate needs a typed password and a tap.
- shortcut: the Name field takes the server's username length (24), not the spec's 16, so no saved login is cut off;
  a 500 is a plate in the sheet, not S-02.

### The banned-song popup (G-06 §12)

A banned song (D-49) gets a light-hearted popup on the phone that tried, and nowhere else.
`src/lib/client/shame/ShamePopup.svelte` is bits-ui's alert variant of the design system's Dialog, with the patched
scrim. The shell (`EncShell`) mounts it only while `shamePopup` (`shame.svelte.ts`) has something to show.

- **Two ways in.**
  - **A refused Add:** a `line.add` or `line.swap` rejected `song_banned`. The ops queue rolls the tick back and calls
    its sink's `banned` instead of any toast, an offline-queued Add included. The title comes from the op's
    `RunOptions.title`, else the store's copy of the song.
  - **A settled search:** G-06 Search opens it when a query settles (600 ms after the last key, Enter, or `?q=` on
    arrival) on a banned top row (`topRow`: the first row drawn, ready, then online, then can't) whose whole title
    the query names (`namesTitle`, #3583): a pause on "sweet" or "sweet carol" opens nothing, and the row stays,
    so its Add still opens it through the refusal. `QueryShame` keeps that to once per query; settling on another
    query and back reopens it. The banned row then leaves that query's results, and `{n} found` drops by one.
  - **Not covered:** without a `banned` sink, the old phone, `song_banned` is the plain "Couldn't save" toast.
- **Headline:**
  - **Built in:** `shame.builtin.headline` and the struck-through "BA BA BAA".
  - **Custom:** a random line from `GET /api/songs/shame-phrases`, fetched on the first custom popup of the session,
    never the line shown last (kept in `sessionStorage` `enc.shame.last`). A failed fetch is `shame.custom.fallback`
    and tries again next time. The body is `shame.body`, with the title in `<i>`.
- **Closing:**
  - **Pick something else:** runs the asker's `onPick`; a search clears `q` and focuses its field.
  - **Fine..., Esc or a scrim tap:** close, and focus goes back to what had it when the popup opened, the Add, or the
    asker's `returnTo` (Search's field, which Enter blurs).
  - Focus opens on Pick something else and stays inside until then.
- **Look:**
  - **Size and edge:** centred, at most 320 wide, a cheer-orange tube edge with its glow, a flat scrim.
  - **Motion:** a 360 ms flicker while it scales from 0.96; with reduced motion a plain fade.
- **Wired:** the Adds of G-05 Discover, G-07 See all and the G-08 crate pass `title`, so a banned song's reject opens
  the popup there (`tests/playwright/specs/probe/shame-crate.spec.ts`); the crate keeps listing the song. Search's
  trigger is `tests/playwright/specs/probe/shame-search.spec.ts`.
- **From the G-10 sheet:** its Add closes the sheet, except for a banned song. That sheet stays open, so the popup
  opens over it and closes back to its Add. `shame-frames.spec.ts` covers this, G-06-AT-15, and `quality(page)` on
  Search and over the sheet at p320/p390.

### Room is waking up (S-09)

While the box is starting, both layouts (`(client)` and `(moment)`) render `src/lib/client/moment/WakingRoom.svelte`
in the page's place, at the requested URL. There's no Now bar or drawer, and no history entry.

- **The layout loads** answer `{ starting: true }` before AR-31's guard reads the room (`roomStarting`,
  `server/fixture-fault.ts`).
- **Page loads** run beside the layout's, so each one that reads an API stops at
  `if ((await parent()).starting) return whileStarting()` (`client/moment/starting.ts`). It fetches nothing, so a
  `503 starting` or a 404 can't become S-02 or S-03 in S-09's place (#2539).
- **Mid-session (AT-11):** a socket answered `{ t: 'error', code: 'starting' }` on hello sets `party.starting` until
  the next snapshot. Both layouts show S-09 for it, and the redials on AR-25's backoff raise no S-01 banner unless the
  phone is really offline (`EncShell`). The backoff grows through the `starting` answers: it resets on the server's
  first other frame, not on the socket's open, so a box still starting is asked at 0.5/1/2/4/8 s, not every 0.5 s
  (#4840).
- **Retrying:** each try is `invalidateAll()`, so the layout's load runs again, on AR-25's schedule (`RetryLoop`,
  `client/state/useRetry.svelte.ts`). The page's own load was the first try, so the next waits 0.5 s, then 1 s, 2 s,
  4 s, then 8 s, ±20 %. No request is sent while the tab is hidden; one goes at once on `online` and when the tab is
  shown again. Once the load stops saying starting, the page renders and focus goes to its heading.
- **What it shows:** MomentShell's spinner, "The box is starting", "The party opens in a moment.", a visually hidden
  "Waiting for the box", and two skeleton shelves of three tiles. Nothing is focusable except the heading
  (`tabindex=-1`, focused on arrival).
- **Look:** the spinner is a bare ring in `accent.add`, its right side open, with no disc behind it (the prototype's
  `.fullmo .spin`); the two shelves stack with no gap between them.
- **Less text** (owner's rule): no "This page tries again by itself.", which the spinner already says, as the lean
  copy rules (#3548).
- **Dev fixtures:** `?state=waking`. A fixture room stays starting while the URL keeps the state.
- **Not yet:** the server never reports starting on its own, because it boots its room synchronously before it
  answers anything, so the phone's handling of the socket's `{ t: 'error', code: 'starting' }` on `hello` (AT-11,
  `party/client.ts`) is never reached outside a fixture.

### End the night (H-09)

The Room sheet's and the C-01 hub's End the night rows open S-06's confirm (no history entry, AR-34), or C-24 when
`night` is locked. `src/lib/client/room/end-night.ts` has both ops; a refusal throws its code, so the confirm stays.

- **End now** posts `/api/room/night/end` and replaces this entry with `/ended`, where the ender sees Night saved, which
  says who ended it, with the minute's Undo (S-07, below). No toast: it would cover the sign. Every other phone goes to
  Party's over on `room.ended`. While it sends, End now keeps its label, as every confirm does (DL-BLD-102).
- **End after this song** (only with songs waiting) posts `{ when: 'after-next' }`: "Next song is the last." The
  page under the confirm stays.
- shortcut: nothing offers cancelling a pending End after this song yet (`DELETE` does it, D-39).

### Party's over (S-07)

`/ended` (`(moment)`) says who ended the night, thanks you, shows your night inline (`EndFacts`: what you sang or
"You cheered everyone on", the night line, the loudest song) and offers Keep my songs with a See your night link. Kept,
See your night is the button. The phone that ended it reads Night saved, with the night line (or "You ended the night. Thanks
for coming." when nobody sang, DL-BLD-320) and End now's Undo for the minute. The words come from `endedCopy` (`src/lib/client/moment/ended.ts`); every number is the server's recap (D-17).

- **Getting there:** `room.ended` takes the phone to `/ended` from any page of either group, replacing that entry
  (`useNightEnded`, mounted by `EncShell`). A page opened after the end stays put (See your night on `/you`) unless
  it is a room page. Inside the window the guard (AR-31) sends every room route to `/ended`, and Back to a room page
  stays on `/ended` (a redirect on Back would leave the room page's URL in the bar), so Back can't reopen the party.
- **The source:** the live room while End the night's window is open; otherwise the night record from the page's
  load (`endedViewOf`, the same view as `GET /api/room/ended`). The guard lets `/ended` render after the close for a
  night you were in, and sends it home otherwise.
- **Undo:** the ender's Undo sends `DELETE /api/room/night/end`, then goes home with "The party's back on". When the live end goes away on any other phone, the page asks `/api/room/ended`: a night record means the
  window closed and the page stays; none means someone undid it, so it goes home with the same toast.
- **Dev fixtures:** `?state=ended` (the host, else Alex, ended it a moment ago), `ended-kept` and `ended-by-me`. At
  `finale` the fixture also fills `MeView.tonight` from the same songs as its recap.
- See your night is G-34's `/you/nights/tonight`. A cold load knows no
  name of yours, so with no live room it reads "Thanks for coming".

### The turn: You're up (G-24)

`/turn` (`(moment)`) is one route for every turn screen. Which one shows is state, never the URL:
`resolveTurnScreen` (`src/lib/client/turn/turnState.ts`) reads the store in G-24 §1.2's order. The first rule that
holds wins: your song failed, your song in its intro (You're up, or partner not ready), your song playing (Singing),
a yielded turn held for a new pick, the after-song, a turn the box can't make, On deck, Waiting, else none.

- **The Now bar on `/turn`** (G-18 R10): On deck, Waiting and none dock `PartyNowBar` with `onTurn`, the tab bar
  under it, Discover lit; every other turn screen is full screen, Singing included. `/turn` has no drawer, so the pill
  goes to `/line` or `/now`, which draw it; and it has no Get ready, since this is where that goes, so You're next
  keeps Clap. Each screen's bottom padding and sticky actions sit above the bar's `--dock-h`.

- **Getting there:** `turn.you-up` reaches only the turn's singer and joined partner (D-37). `connectParty`'s
  `onYouUp` buzzes once and, on a phone, shows the You're up banner (ENC-NGSH-003, `UpBanner.svelte` in the (client)
  layout, its timer in `up-banner.ts`) over whatever tab you're on, with no move: a `role="status"` bar under the
  status bar, "You're up" in the sign face and the song with its intro count, above the sheets and the dock. It goes
  after 5 s (`UP_BANNER_MS`), or at once on a tap, which opens Now on your turn (its name says so: "Open Now"), or
  when Now or `/turn` opens any other way; it doesn't show over either. Your song already playing, the tap opens the
  Singing sheet instead, as the mini-player's row does, until Now has lyrics (#6264). A turn told up after the song
  playing (#6237) gets its banner in that song's last 30 s, once (NG-037 rule 3). On the wide canvas the band
  is the turn, so there's no banner (ENC-NGW-004). AR-31's guard keeps `/turn` only for a phone with a turn queued or
  on stage. The banner shows once per start: a phone that redials during its intro is told again as a `turn.you-up`
  event (#4628); the tab acts on each turn's first telling only, kept in `sessionStorage` (`you-up-told.ts`), so a
  reload in the same intro shows nothing (#4761). The server tells a turn only once it is on stage, so the banner
  can't show while another song plays, and there's no "You're up after this" yet (#6237).
- **You're up** (`YoureUp.svelte`): the bloom, your chip (and a joined partner's), "You're up, Sam!", the song (no artist line
  for a song with none and no partner; "with Priya" alone when only the partner is known), and what's set
  ("Key +2 (D) · guide full"), only when the key isn't 0 or the stage's guide (`now.guideLevel`) isn't the room's
  default (#5195, #5232: the turn has left `party.turns` by You're up, so it is read off `now`). Start sends `play.resume` and shows as loading until the `playback`
  delta changes the screen. Focus starts on the sign.
- **The count** (`countdown.ts`): the room's `autoStartSec` (5 unless set, 0 for none), kept per turn so Back and
  Forward find it. Under Start it reads "Starts by itself in **5**", the number counting down; screen readers hear
  "Starts by itself in 5 seconds" once, when it starts (R5-32). It holds while offline, hidden or asking, comes back
  at 3 after a reconnect (AR-25), and at 0 sends Start once. A new `introUntil` (the intro re-armed) resets it to the
  server's count, even upward (#4980). It never shows more than the server has left: `now`
  carries the intro's `introUntil`, and the server starts the song then whatever the phone saw (§1.3, #5139).
- **The lead-in** (DL-OWN-22): a song whose first sung line is 3 s in or more already plays from the intro's start
  (`now.firstLineSec`, see [T-03](#t-03-singer-intro-enc-tvs-603)). You're up has no Start and no count; its line reads
  "Sing in **7**", whole seconds to the first line on the song clock (`leadInLeft`, `turnState.ts`), and the screen
  turns to Singing 2 s before the line, with the TV. Nothing is sent (G-24-AT-17).
- **Partner not ready:** a duet whose other phone is away or gone. A warn plate, "Priya isn't ready." alone (the song
  card drops " · with Priya" there, R5-34), and Sing it solo (`duet.leave`) or Move us later (`line.let-others-first`, then home with the toast). Nothing starts by itself, and there's no bloom. When the plate comes or goes,
  focus moves to the heading (#5136).
- **Stale ops** (#5135): Start, End my song and Restart pass `refusalCopy` that drops `stale` (the stage already
  moved on), so the next screen shows with no error toast.
- **Offline:** Start reads "Waiting for the connection…" and dims, as Sing it solo and Move us later do (C8's
  `offline`, lean P3, #3706): a tap says "Reconnecting… try again in a moment".
- **Motion:** the ignition (bloom, chip, sign flicker-on, Start rising) runs under the one `youre-up` motion
  exception, once per turn per phone (`sessionStorage` `enc-ignited:<turnId>`), never on a return, a reload or
  with reduced motion. At 64em and up Start never rises.
- **Singing** (`Singing.svelte`, the pure parts in `singing.ts`; #5495, DL-BLD-202): a full-screen sheet over the
  app. The head is its drag handle (`SheetDrag`, as C9's): a grab, your chip, "Paused by …" while paused, ⋯ and ✕.
  On `/turn` (the banner's tap) your turn's start opens it once, where ✕, the grab or a swipe down replace the entry with
  home, the sheet falling in a view transition over the navigation (`shell/sheet-move.ts`). The bar opens it again
  as an overlay of the (client) page it is on (#5515: `SingingOverlay` in the layout, on the shallow `singing`
  entry; the page and the bar's pill under it are inert): the real page is under it the whole time, a swipe shows
  it under the finger, and ✕, the grab, a swipe or the browser's Back take the entry back. The overlay stops above
  the tabs (`--tabs-h`, which NowBar publishes; beside the rail on wide), which stay live: a tab replaces the
  overlay's entry with that place (`goToPlace`), so Back never reopens it (#5615). It rises over the
  page and goes back down into the bar, from where it stood (a swipe's let-go, or mid-rise), in
  `--enc-motion-duration-ui`; reduced motion is a cut. Focus goes back to the bar's handle. Its sheets (Key and
  guide, Report) keep the `singing` mark, so closing one lands on the sheet. When your song leaves the stage under
  the overlay, the after-song shows in its place (`AfterHost`, shared with `/turn`, which sends a finished turn
  home); another turn screen (your next You're up, a song that didn't play) moves to `/turn` on the overlay's
  entry. `SingingHost` holds the sheet with its confirm, Restart and sheets for both. "You're singing" is the `h1`,
  read but not drawn (#5195).
  Then the song, the lyric card, the progress, the cheers and one icon row: End song, Pause (Resume while paused,
  the singer's own as on the drawer's card; a duet partner's is the room's, as Restart; #5615), Key and guide, Restart (48 px
  circles, each named). Search is the tabs' now: there's no search icon here.
  - **⋯** holds Report lyrics (RowMenu, DL-BLD-97).
  - **End song** opens the shared confirm with no history entry (AR-34); End my song sends `play.end-mine`. Its
    body, "The next singer starts.", shows only when someone is next (`party.nextUp`, #5195).
  - **Restart** asks in place ("Start Valerie again from the top?"), sends `play.restart`, and toasts. Escape in
    the ask is Keep going (§6, #4980).
  - **The lyric card** follows the server's playhead (`positionSec` at `positionAt`, read at the next line's start or
    the time's next second, and four times a second under reduced motion). It
    reads the turn's `LyricDoc` from `/api/tv/turns/{turnId}/lyrics`, the lines the TV shows, and only when the song
    has lyrics. It fills the height left (a size container), in the phone's display face: the line being sung, with
    its pink fill, its `romanization` under it when the line has one, and the next one dimmed (hidden once the card
    is under 12rem tall). With no lyrics it says so.
    - **A break (#5676):** in a lyric gap of 8 s or more (`turn/breaks.ts`, the TV's rule; the server never sends
      `instrumental` live), the sung line's place is "Instrumental" and the count to the next line, with that line
      under it. In the outro the count is to the song's end, under the last sung line. In a gap of 12 s or more,
      while more than 7 s are left, Skip intro / solo / outro sits under the count, inside the card, so nothing
      outside it moves. It sends `play.seek` or, for the outro, `play.skip`, each with `fromGap`
      (`shell/skip-gap.ts`); an intro or solo skip's Undo is the seek back, marked `undo` so it rides the Skip lock
      too. A joined partner gets no Skip outro. You're up's lead-in shows Skip intro in Start's
      place when the lead-in is 12 s or more. Someone else's skip toasts "Jo skipped the solo", without Undo for now.
    - **Motion (#3694, as the TV's #3684):** `TurnLyric.svelte` wipes each word over its own time, with a WAAPI
      wipe-and-mirror pair on the word's own box (`fillWords` in `turn/singing.ts`). So a line starts unlit at its
      first word, keeps the words' pace, and a sung word stays lit until the line changes. The pairs are set from
      the playhead and corrected past 50 ms of drift. A line change glides the sung line up from the next line's
      place and size, and the new next line fades in: transform and opacity only, `--enc-motion-duration-ui`, none
      under reduced motion. The glide's distance is read before the change, so nothing lays out the new words
      inside the clock's task. Where the next line isn't drawn (a box under 12rem tall, R4A-05), the line rises one
      line-height into place and fades in instead. A new line's pairs are made in the frame after the change, so
      the change's frame only lays out the words. Under reduced motion (`motion.reduced`: the OS setting or
      `html[data-motion=reduce]`) the wipe counts as motion too: no pairs run, and each word's fill is set at each read
      of the clock (G-24-AT-11). `probe/g24-lyric-motion.spec.ts` samples it every frame, at 390 and 320.
  - **Then:** the progress bar and times, who's cheering (`cheer.ripple`, its count bold; no words before the first
    cheer, #5195, but the row keeps its height so the icon row never moves mid-song, #5234). The report
    is G-10's sheet as a shallow state of `/turn` (`openReportHere`), with no URL of its own, drawn by
    `ReportOver` (on `/turn` and in the overlay) so it outlives the singing screen. When the song ends while it's
    open, it stays over the after-song with what you typed, and closing it leaves the after-song; on any other
    screen change its entry goes, as the sound sheet's does (DL-BLD-194, #4980).
  - Nothing is optimistic: the screen moves on the `playback` delta. Beat data is never read here (AR-41).
- **After-song** (`AfterSong.svelte`, the memo in `afterSong.ts`): while your song plays the page keeps its title,
  the count and the two newest cheerers. When the stage moves off it, the after-song shows: your chip, "Nice one,
  Sam" in cheer orange (or "Thanks for singing, Sam" with no cheers), "7 people cheered Valerie" (or "Valerie is
  done" / "ended early" after End my song), and the names. The title and count come from `me.tonight` once the
  server has the song. With a turn still in the line, the next song card ("Your next song · you're 3rd") and See
  the line; then Find a song (#4656). It replaces the entry (AR-30).
  - The memo is page memory only, so Back, Forward or a reload never reopens it (AR-31). Your next turn on stage
    closes it. The sign hums, steady with reduced motion.
- **Dev fixtures:** `?state=youre-up`, `youre-up-duet` and `partner-missing` put the phone's next turn on stage in
  its intro (the last with Priya's phone away); `singing` puts it on stage a minute in. `after-song` and
  `after-song-none` take the phone's song off the stage into `me.tonight`, cheered or not, and `/turn` opens its
  after-song on load (fixture builds only). The fixture door also tells the guard the phone has a turn
  (`server/fixture-turn.ts`). `tests/playwright/specs/flow/youre-up.spec.ts`, `singing.spec.ts` and
  `after-song.spec.ts` run them on a fixture build.
- **Key and guide** (G-26, `SoundSheet.svelte`, writes in `sound.ts`): Singing's middle button opens the Key and guide sheet
  (its title, no subtitle, R5-35) as a shallow state of `/turn` (`openSheet('', 'sound')`), loaded on open. It holds
  the song, the key stepper (±4) and the guide switch, "We'll use these next time you sing Valerie." (R5-37), then
  Done. Key has no hint beside it (R5-31); Guide voice's sentence is the kit's (i) popover, `InfoPop` (R5-36).
  - Off / Low / Full are the quick choices; the ⋯ beside them ("More guide levels") opens a Guide level slider,
    0–100 %, that sends the exact level once the guest settles (#5489, an owner ruling past the kit's three steps).
  - Each change sends `play.key` or `play.guide` at once, shows at once and rolls back on a refusal. A landed key
    change toasts "Key +1 on the TV now" for 2 s.
  - Key waits while the TV can't change it (`party.canKey`) and the guide while the song has none, each saying why. A
    waiting Key shows the key heard, `now.bakedKey` (or 0), the key the box made the song in (#5645). In `made`
    mode Key doesn't wait: see You're up's Key below.
    Offline both are aria-disabled and a tap toasts "Reconnecting… try again in a moment" (#5130); Done always
    closes.
  - When the song leaves the stage, the sheet goes and its entry is emptied (`dropSheet`), so Back or Forward never
    reopens it. `flow/sound-sheet.spec.ts` runs it on a fixture build.
- Singing has no Now bar: its pill would repeat the tag, the song and the time above it (less text).
- shortcut: Singing has no duet part labels on the lyric lines.

### The turn: Waiting (G-22)

`/turn` while your turn waits in the line and isn't next (G-24 §1.2 row 8). `Waiting.svelte`, the pure part in
`turn/waiting.ts`; the rows are `BeforeYouRow.svelte` (read-only, so not C6).

- **The place:** "Your song: **Valerie**" (" with Priya" in a duet), the place in big neon ("3rd", the hum steady
  with reduced motion) and "in line · about 10 min" (the server's `etaMin`, D-25; no estimate, no minutes). Focus
  lands on the place, and on each change between Waiting and its empty states.
- **The coach mark** (R5-28), the first time on this phone only: "We'll buzz you. Put your phone down." and Got it, in
  Discover's dashed hint box. Got it, Escape or leaving the screen puts it away for good (device hint `wait-coach`).
  The prototype's bell isn't in its icon sprite, so the box has no icon (DS-20).
- **Before you:** the song on stage (a mic, "Now singing" for screen readers), then each waiting turn before yours
  with its place, title and singer or "A + B". See the line goes to `/line`. Only whole rows show above
  the actions, then "+{n} more before you" (DL-BLD-81, `fitRows`). No row is ever cut under the actions (#4427).
  Only the rows that fit stay, and when none does, just the more line: the floor is 0
  (DL-BLD-316), as at 320 × 700 or under the S-01 banner. The fit keeps room for the more line's
  own height only (a line of text, not a tap-min), and the actions never move off their pinned place.
- **Actions,** pinned to the bottom so they stay in view at 320: Add another song (`/`) and
  Wait a turn. That is G-21's rule: with nobody behind you it says so and sends nothing; otherwise
  `line.let-others-first`, not optimistic, and the toast reads your new place on the ack, with Undo from its
  move token (`line-undo.ts`, #5131), which puts the turn back where it was.
  Offline it is aria-disabled and still focusable, and a tap toasts "Reconnecting… try again in a moment"; the S-01
  banner says why, so there is no reason line (S-01 §6, #5130).
- **Before the first snapshot** (§5 loading, #5137): the room isn't known yet, so `/turn` shows S-04's row skeleton
  after 300 ms, not a stand-in.
- **Empty states, in place:** out of the line (every song of yours stepped out, kept) offers Get back in line
  (`line.step-in`); no turn left, Find a song. Both have Back to Discover. A load with no turn goes home on the
  server's guard (AR-31).
- **Dev fixtures:** `?at=theo` (3rd), `?at=jo` (2nd), `?state=waiting-duet` (Priya joined) and `out-of-line`.
  `tests/playwright/specs/flow/waiting.spec.ts` runs them on a fixture build.
- shortcut: `/turn` has no line drawer, so See the line navigates to `/line` rather than opening it over the page.

### The turn: On deck (G-23)

`/turn` while your turn is the TV's Up next (G-24 §1.2 row 7). `Deck.svelte`, the When line in `turn/deck.ts`.

- **The page title** is "On deck" (R5-29): `/now/deck`'s own entry in `shell/screen-title.ts`. `/turn` hands On
  deck to that route (DL-BLD-205) and keeps "Your turn".
- **The card** (the pink tube): "You're next" (no eyebrow, R5-29; it flickers on once per turn under the `flicker-on`
  exception, `sessionStorage` `enc-deck-lit:<turnId>`, never with reduced motion; then it hums), "After Shallow ·
  about 4 min" (the song alone: its singers are on the Now bar, R5-30; nobody on stage, "As soon as the TV is ready"),
  your song, and a joined duet's chips ("sing it together").
- **Key and guide** are set here (C8's `KeyStepper` and `GuideSwitch`): each change sends `turn.prefs` with both,
  shows at once and rolls back on a refusal (AR-22). The guide's ⋯ opens the same fine level slider as G-26 (#5489).
  Once the box has made the song in that key (`Turn.madeKey`, #4514), an ok tag "+2 ready" shows under the stepper;
  it hides as soon as the key shown differs, before the server answers. How the key is heard is `party.keyChange`
  (#5645). `live`: the TV shifts it, so only the ready tag shows. `made`: the TV can't, but the box makes the key ahead,
  so Key stays on and the tag says how that's going: "+2 · making" (neutral) until it's made, "+2 ready" once it is,
  "Can't make +2" (warn, `Turn.keyUnmade`) when the box tried and couldn't. `off`: Key waits with G-26's reason at the
  key the TV will play: a made key with its tag, else 0. You're up and G-26 show the key heard: the turn's own on a TV that shifts, else `now.bakedKey` (or 0).
  On G-26 in `made` mode Key stays on mid-song too (SingingHost): the stepper shows the key asked for, with "+2 ·
  making" under it until `now.bakedKey` catches up. A run of taps sends one `play.key`, 600 ms after the last
  (`settledKey`), so a step through a key already made (0) never swaps the TV to it. The key isn't applied until the
  server says so (the stepper shows the tapped key meanwhile), so a refused one toasts nothing. No ack toast goes out, but "Key +2 in about 10 s" does
  (`keyLanding`, `sound.ts`), then "Key +2 on the TV now" when the TV starts playing it. On `now.keyUnmade` the
  stepper falls back to the key heard, with "Can't make +2" (warn) under it.
- **I'm ready** sends `turn.ready` (toast "Ready"), then the tag "Ready. Waiting for Priya" (the
  lead on stage, or the TV) and I'm not ready after all. Under it: Wait a turn (G-22's rule) and Leave the
  line (`line.step-out`, Undo steps back in). The footer is sticky inside the card at every width.
  The key stepper wraps its value above − and + once the row can't fit (#5419).
- **An open duet nobody claimed:** a warn plate, Sing it solo (`duet.leave`) and Wait a turn. A song still being
  made: a plate with Sing another (Swap); Wait a turn is the actions' own link under it (#4656).
- **The joined partner** (D-07, #5132): the key is the lead's, so the partner's card has no Key and no Wait a turn;
  the guide and I'm ready are theirs too.
- Offline, every control is aria-disabled and still focusable (C8's `offline`, S-01 §6, #5130): a tap toasts
  "Reconnecting… try again in a moment", nothing is sent, and there is no reason line. When I'm ready or Not ready
  had focus, it stays on the footer's button as it changes (#5136).
- **Dev fixtures:** `?at=duet`, `?at=late`, `?state=deck-ready`, `deck-duet`, `deck-open`, `deck-key-ready` and `deck-no-guide` (made with no guide mix, so Guide is Off and greyed out).
  `tests/playwright/specs/flow/deck.spec.ts` runs them on a fixture build.

### The turn: Song didn't play (G-25)

`/turn` when your song fails on stage, or your turn yielded while picking and is still first (G-24 §1.2 rows 1 and
6; D-11: you keep your spot). `Failed.svelte`, the pure part in `turn/failed.ts`.

- **The screen:** your chip, "Hold on, Sam" in lilac (no bloom, no ignition, nothing moves, R4A-13), the failed
  song, and the error plate (`role="alert"`): "**Your song couldn’t play.** You keep your spot."
  (`turn.fail.plateLead` in bold, then `turn.fail.plateBody`). No admin line: the admin hears on A-06 (R5-33).
- **Sing Jolene instead** when another of your turns has a ready song (never the failed one, `cant` for the night):
  one `line.swap` whose `dropTurnId` takes that later turn out with it, not optimistic, and the screen moves on the
  server's answer. Else **Pick another song**, which pushes
  Discover in swap mode (`startTurnSwap`) under its own plate, "**Pick a ready song instead**", and no toast (the plate says it once); the pick sends `line.swap`
  and, once it lands, toasts "Swapped in {title}. Same spot." with no Undo (the failed song is `cant` tonight, so the
  server signs no token, #5139) and replaces Discover with `/turn`. The plate's Cancel pushes `/turn`; Back from Discover returns
  here. While the failed song is on stage the Now bar says "Nobody's singing" (G-18).
- **Try this one again** sends `turn.retry`, until the turn's one retry is spent (`Turn.retries`). In a joined duet
  either singer may Try again or Pick another (G-25 §5, #5132); the first op wins. One op is in flight at a time,
  and the button that sent it shows its loading state until the ack (§4, #5170).
- Offline, the swap and the retry are aria-disabled and a tap toasts "Reconnecting… try again in a moment" (S-01 §6,
  #5130); Pick another song still works (navigation only).
- **Dev fixtures:** `?state=failed`, `failed-has-next` (Jolene in the line) and `failed-yielded`.
  `tests/playwright/specs/flow/failed.spec.ts` runs them on a fixture build.
- **Your next song can't be made** (No dead ends, D-11/D-12): when the turn at the front of the line is yours and
  `failed` (its song `cant`) or `held`, `/turn` shows this screen in On deck's place (`cant`, `cantTurnOf`), with
  `cause` setting the plate: "**Can’t make your song.** You keep your spot." (held: "Can’t make songs right now.").
  Sing … instead or Pick another song (`startSwap`), and for `cant` **Try again**, which makes it again
  (`client/song/remake.ts`, `POST /api/process`). The same turn reads "Can't make your song" (or "Held · can't make
  songs now") on the Now bar, with no I'm ready, and its line row (C-ROW-08) has Try again · Pick another, Remove in
  ⋯; a held row has Pick another. Search lists a `cant` song apart with its Add off, and an add of a held song says
  "held for now". `cant-make-new-screens.spec.ts` drives it with a worker that fails the stems.

### Removed from the room (S-08)

`/removed` (`(moment)`) says who took you out of the room and that your playlists are still on the phone,
and offers Back to the start (`/join`) and a quiet Join again (`/join/{code}`). Both replace the entry.

- `room.removed-you {by}` reaches the phone from any page, `/turn` included. `connectParty`'s `onRemovedYou` reads
  the remover's first name, the room code and your own singer id from the store at once, then goes to `/removed` with
  them in `page.state.removed`, replacing the page it was on (AR-30). A cold load has none, so it reads "Someone" and
  Join again goes to `/join`. Opened while joined, the guard sends `/removed` home.
- The removal closes the phone's socket for good. For the remover's 10-second Undo (D-24, plus the server's 2 s grace),
  the page asks `/api/me` once a second (`restoreCheck`, `src/lib/client/moment/restored.ts`). Only your own singer id
  back is the Undo: it toasts "You're back in the room." and replaces itself with `/`. A joined answer for someone
  else (a rejoin in another tab, #2471) stops the asking and says nothing. Who was removed, and until when, are kept
  in `sessionStorage` (`enc.removed`) from the removal itself, so a reload inside the window still asks. shortcut: polling, until a removed phone keeps a socket
  and a push can replace it.
- The dev fixture door's `?state=removed` stands in for `page.state` (`src/lib/server/fixture-removed.ts`): the host,
  else Alex, and the moment's code. Its parity pairs are `/removed?at=theo&state=removed` and `?at=duet`.

### Can't make songs right now (S-10)

`src/lib/client/cantmake/CantMake.svelte` draws it from props, `PartyCantMake.svelte` feeds it the party store, and
the pure parts are in `cantmake.ts`. The C16 gallery (MomentShell) shows it off (with and without an admin) and Made again. A full page over whichever `(client)` page
it was opened on, as a shallow state of that URL (`page.state.sheet === 'cantmake'`, AR-33), so Back or Escape pops
it and leaves the page as it was. The `(client)` layout mounts it, loaded the first time it opens (AR-08), and makes
the page beneath `inert` while it shows. The Now bar stays above it.

- **It reads only the party store** (through PartyCantMake). The box can't make songs while `room.boxWarnings` carries the maker warning: the
  server's `make` check arrives as `{ id: 'make', key: 'maker' }`, and the fixture door's `maker=off` sends the same.
  The rows are the line's `held` turns, in line order, "Your song" or "{name}'s song" (both
  names for a duet). When the warning clears it turns to Made again in place: the title reads "Songs can be made
  again" (R5-91), "Being made" heads every turn still being made, held or preparing (#5323), with no tag on each
  (R5-92), and no admin note.
- **The admin note** names `room.boxAdmin` when the box has an admin account, else "The box's admin was told."
- **Ready songs** goes to `/browse/room?f=ready` (G-07 with Ready now).
- **`?state=cantmake`** (D-32, a fixture build only) opens it on a page's first load, on that same entry; its close then replaces the page
  with Discover, as a cold drawer does.
- **Look:** the prototype's `page()`: the room's ground and glow, the body's `lg` gap, no plate (the title says it,
  #4653), and each held row a `.librow` (title, owner and tag on their own lines). Tablet: a column of
  1.8 phones, centred. Wide: beside the rail (the layout sets its `left`), the column at the content's left edge, the
  title at display size.
- **The way in** (AT-03): your held pick's "Held" line on The line (G-20, Everyone and Mine) is a button that
  pushes it as a shallow state (`pushState('', { sheet: 'cantmake' })`), so Back returns to The line (#5144).
- **Offline:** S-01's banner sits under the title (`ScreenBanner over`), since the page covers the shell's own slot.

## The television surface

The TV is a ten-foot, gesture-poor, unattended surface. It is not a wide phone, and the rules below are
the ones an innocent edit breaks.

### The new TV (ENC-TVF-001)

`/tv` is the redesign's TV for everyone, previewed or not, since the switch (ENC-TVC-090, which deleted the old page
and its `?ui=next` reroute, with no redirect). Its page renders `src/lib/tv/TvApp.svelte`.

- **Its own stylesheet (#2598, TV-13/TV-14):** `src/routes/tv/+layout.svelte` imports `lib/tv/next.css` and never
  `app.css`, whose global Tailwind rules (blurs, filters, `transition: all`) the TV denylist forbids: the design
  tokens and faces, `glow-tv.css`, and the base rules it had from `app.css` (no margin on the page, `border-box`, the
  body face), scoped to `[data-tv-root]`. Its CSS has 0 denylist findings (`css-baseline.mjs --tv` over the files it
  loads).

- **First paint (TV-41):** the load sets the TV cookie (minted once, then kept) and returns `app.outbox.tvPageSnapshot`, the `TvSnapshot` this screen's socket would be sent
  (built by the room channel's own `tvSnapshotOf`, with no socket), with the ring's epoch and rev. The right scene
  and the room's real data paint before the socket connects.
- **The store** (`tv-store.svelte.ts`) holds that snapshot. The socket's snapshot of a newer moment replaces it; one of
  the same moment writes only the fields that differ (this screen's seat and its own state), so nothing flashes.
  Deltas apply through `applyTvDelta` (`tv-apply.ts`, the inverse of the server's `diffTv`) after the coalescer:
  at most 4 batches a second, `tv.now` at once, two `tv.patch` in a batch merged in the first one's place. The TV's
  coalescer is leading: a frame after a quiet 250 ms applies at once and opens the window (tap to first slide <= 300 ms).
- **The socket** is the page's one PartyClient with `role: 'tv'` and the store as its `tv` sink, dialled at
  `location.origin` (TV-46).
- **The shell (TV-47):** `?shell=android` is read once into `tvEnv().shell` (`env.ts`).
- **The frame (ENC-TVF-002):** while the new TV is up, `html` is `font-size: min(100vw / 60, 100vh / 33.75)`, so
  `1rem` is 16 px at 960 × 540 and every length is rem (TV-01, TV-02). The root is `position: absolute`, not fixed: a
  fixed root is promoted itself as soon as anything inside it is (a hum), one layer more on every screen (TV-71). It
  holds the phase backdrop (opaque, never a promoted layer) and the one scene, inset by `size.tv-safe-x/y` (48 / 27 px, TV-05). Type uses the
  `font.size.tv960.*` tokens, never under 20 px (24 px for sentences, TV-06).
- **Which screen (TVS-06):** `screenOf(snapshot, local)` in `screen-of.ts`, in the table's order: offline over 3 s and
  not mid-song is T-16, then shut out (T-15), blocked sound on the main screen (T-07), a copy's board or words role
  (T-13, T-14), then the scene. It is on the scene as `data-screen`. TVS-06 names the file `$lib/tv/screen.ts`;
  that name held the old TV's lobby wording when the chooser was written, so the chooser is `screen-of.ts`.
- **One loop, one clock (TV-29–31, TVS-25/26, ENC-TVF-003):** `frame.ts` owns the page's one `requestAnimationFrame`
  chain. Register with `onFrame(fn, { fps?, once? })` (it returns the unsubscribe); a lower `fps` is throttled off that
  chain, and the chain stops when nothing is registered, so an idle screen requests no frames. A callback writes the
  DOM, a canvas or a WAAPI `currentTime`, never `$state`. Everything else timed is `rotation-clock.ts`'s `tvClock`:
  one 6 s `setTimeout` chain advancing one rotator a tick, alternating slot `a` (ideas, Up for grabs, crate) and `b`
  (the ticker), plus deadline holds (`holdUntil(expiresAt)` for a notice, `hold(TV_HOLD_MS.codeRefresh)` and the
  rest). `lifecycle.ts` stops both on hidden or `pagehide`, with the audio clock (`audioClock.hidden()`: the wake lock
  let go, the context suspended only between songs, never under one, #3585), and restarts them on visible, holds to
  their own deadlines. Back from a hide it asks
  the server for the room whole (`PartyClient.resync()`, `{t:'resync'}`; offline, a redial), so the screen repaints
  from that snapshot (TV-43, TVS-34). A reload rebuilds every screen from the server's first paint and snapshot (TV-44).
  ESLint (`config/eslint-surfaces.mjs`) rejects `requestAnimationFrame`, `setInterval` and `requestIdleCallback`
  under `src/lib/tv/**` and `src/routes/tv/**` except in `frame.ts`.
- **D-pad, focus and Back (TV-37–40, TVS-30–33, ENC-TVF-006):** `focus.ts` is mounted once by `TvApp` on the scene.
  `focusPlanOf(screen)` is each screen's `{ primary, fallback }`; only T-07 has a primary, its button
  (`[data-tv-primary]`). The first arrow or Enter with nothing focused focuses that primary; a focused node that
  leaves the scene hands focus to `body`. Back, Escape and media keys are never handled (no `history.back()`, no
  `preventDefault()`), and a screen with no control has no focusable element (TVS-33). The ring is
  `0.1875rem solid var(--enc-color-accent-focus-tv)` with the same offset, in rem so it scales with the root
  (DL-BLD-70).
- shortcut: the T- screens, the band, the cheer lane and the host chip mount in the frame as their tasks land; the
  page's sound is unknown until the audio clock (ENC-TVF-004).

### T-02 Lobby / between songs (ENC-TVL-602)

`src/lib/tv/lobby/`: who's here, who's next, a song idea and the night's facts, between songs. `T02Lobby.svelte` lays
it out at 960 × 540 in rem; every rule it shows by is a pure function of the `TvSnapshot` in `lobby.ts` (unit-tested):
the phase look (warm-up, peak, late, last call), the sign (UP NEXT with someone next, else OPEN; late none; LAST CALL),
"Nice one" only after a song that ended normally (R4C-11; `scenePayload.last`, the hub's last turn off the stage,
#5354), the line card's title, the phase card, the box line and the
open duet.

- **Two columns over Who's here,** in a `minmax(0, 1fr)` row so they never push it out of the safe frame. Each fits by
  its own overflow once per change on `frame.ts` (`watchFit`): the left drops the ticker, then "Nice one", then the "Up next" label (drawn only with no lit UP NEXT sign, R5-94),
  then folds the song line to one line, then drops the phase card, so it never cuts a box (#2734);
  the right folds line rows from the bottom into "+ n more", one row kept (under a T-06 band, which takes
  60 px, none: the card may fold to its title and "+ n more", #2761), and drops Up for grabs songs from the
  bottom the same way, so the list is never cut. Text clamped at two lines
  (the hero, the song line) is clamped on its own box, so a hidden line never reads as cut or overlapping.
- **The warm-up join card:** the QR plate is 120 (`min(7.5rem, 12.5vw)`, a frame box), beside
  "Join at …" and the code, which wrap inside the column.
- **The parts:** `LineCard` (C6 on the TV, keyed rows, each one line "{n} {name} · {song}" with the song cut first,
  DL-BLD-74, and left out under 3 em, #4218; "Picking another song" and the quiet On hold tag, always whole: the
  chip and song share what it leaves, #4533; on T-02 it is "Then" and starts after the hero, `skip`, each row keeping
  its place number and "+ n more" counting the rest, DL-BLD-168, and its rows names only, `titles={false}` (a
  picking row still says so), DL-BLD-175; the tag is `HeldTag`, which a held hero's song line draws too, after the
  title and on its last line when it wraps, DL-BLD-173),
  `IdeaCard` (the `.tcard` 1 px `border.subtle` edge, DL-BLD-177), `Rotator` (one child at a time on `tvClock`'s
  slot, a 420 ms crossfade of two: the old child fades out over the new, out of the flow and `data-leaving`, so the
  fit pass skips it; a swap under reduced motion; while it rotates, new items show at the next tick, never swapping
  the card on show, #5271 nit 6) and `WhosHere`
  (the bubbles and "n here" at every headcount, DL-OWN-23; the host chip last; the newest arrival, as T-01 reads it,
  lit for the join flourish, #5259; a live notice takes the row, TVS-17).
- **The snapshot's turns** carry their song, a `picking` or `held` state and an open duet (`TvTurn`), and
  `boxWarnings` is always a list. A turn whose song can't be made is `picking` (T-05 §1, #5005).
- **The open duet card:** "Open: anyone?" and "{a} needs a partner for {song}. Say yes on your phone.", the owner's
  words (#5006 ruling 3). The icon sits on the title's row; the name's line, the song and "Say yes on your phone."
  each take lines of their own; the name is one line (then "...") and the song 2 lines (then "..."). The card grows inside the right
  column: the line card folds its rows under it, then goes, and a column still short folds the song to 1 line, so
  the instruction is never cut and the border never runs past the column (#5040; `?state=T-02/open-long` is
  "Maximiliana" and "Bohemian Rhapsody (Remastered 2011)", `T-02/open-wide` the same with 16 wide letters). It shows at
  every phase, last call included: the turn is already in line (DL-BLD-177).
- **Empty room by phase (DL-BLD-177):** warm-up hides "Pick a song on your phone" (its card says it); the lilac late
  card shows only with a turn in line, as it counts the songs left; last call hides the subline too (no new songs).
- **Fixtures:** `?state=T-02` puts any moment between songs (the song on stage just ended, so "Nice one" names it);
  `T-02/open`, `T-02/join` and `T-02/held` add an open duet, a newcomer, and a held hero plus the held row after it; `T-02/surprise` makes
  the next song a surprise, so the TV names it "Surprise song" (the stand-in every viewer but its singer gets).
- **The ideas** are the room's Up for grabs (SERVER.md, `tvIdeasOf`): the same pick the phones are offered, three at
  most. With none (the host's switch off, or nothing made) the section, heading and all, is not drawn: owner ruling,
  less text, so no "Ideas empty" row. A fixture room offers its own ready songs nobody has (`fixtureIdeasOf`, #3855).
- **The ticker** (R4C-06, #3855) is the server's `tvTickerOf`: the loudest song so far (D-17's recap), the
  newest person in (with more than one here) and the last song unless skipped; a fact with no data is not sent. The
  ideas and the facts take turns in the one rotating slot, the right column's (`rotationOf`, DL-OWN-23).
- **Room notices** take the Who's here row, except the host's own notices the host chip already says (that they are
  host, a lock it lists; #4447). `T-02/notice` holds two such notices, so its row stays Who's here; `T-02/notices`
  adds a song taken out and a newcomer, so one holds the row with "+ 1 more", which wraps under it when it doesn't fit.

### TV component variants (ENC-TVF-008)

The TV's own versions of the shared parts, under `src/lib/tv/`, with TV copy from `en-tv.ts` (never the phone
catalogue) and no `qrcode`. They are shown together in the gallery's `TV-parts` section, at 960 × 540.

- **`chips/TvChip`** (C7): first name only, each name a `<bdi>` capped at 7.5 em then "…" (180 px on a 24 px chip,
  TV-09); a duet is two avatars and "&"; `showHost` adds HOST; `lit` is the Ring in the singer colour, dimmed by the
  phase (TV-19); `arriving` is the Ring at full strength. The stage uses it in place of its old stand-in.
- **`chips/TvBubbles`**: up to 8 newest, 40 px, overlapped 12 %; one image labelled with the count, each colour with
  its name beside it for the colour-name rule; a newcomer is Ringed and named.
- **`qr/TvQr`** (C14): draws `snapshot.room.qrSvg` by reading its viewBox and path back (`tv-qr.ts`), on a cyan-Ringed
  plate whose squares never glow (TV-18); the attract, mid and corner sizes are frame boxes; the corner plate keeps 2
  of the server's 4 quiet modules (`withQuiet`) on a 3 px paper pad, so a module is 2 px at 720p; overlays for success,
  expired, waiting and full. **`qr/TvCorner`** is the corner QR plate: the "Join" / code label column beside the
  `tv-corner` plate, on a bordered booth plate (about 170 x 77), top-right in the safe frame, on T-02, T-03, T-05,
  T-09 and T-11 (#3721). T-03's and T-05's fit passes fold the word "Join" (`fitCorner`'s `keepCode`) where a
  long duet's or "Everyone's up!" sign, or a long hero, runs under it; the room code stays with the plate, since guests without a
  camera join by it, and where it still meets the text the corner closes its gap and sets the code at
  the plate's top rather than drop it. The plate never folds, so on T-03 a sign line still under it moves the column's
  content down past it (`clearCorner`), or, where that no longer fits, steps the sign down to 80 % until it clears.
- **`signs/SignPlate`** and **`signs/NeonWord`**: a lit sign is the Ring in its colour, an unlit one its dim border.
  NeonWord's static 4 px text glow is only at `sign` size, never `lyric` (T-02, T-14), so no lyric computes a
  text-shadow (TV-70).
- **`notices/HostChip`** (TVS-19): nothing with no host; the house, avatar, name and "is host", a padlock when any
  of the 10 controls is locked, `sound` included, and with `sayLocks` the locks in words (`lockWords`, DL-BLD-318):
  1 or 2 by label ("Skip, Line locked"), 3 to 9 as "{n} of 10 locked", all 10 "Everything locked". Lock everything
  reaches the TV as every control (#5743). From 3 locks the chip gives a count, so the host's notice naming one lock
  stays beside it.
- shortcut: the arriving and catching flickers are the `glow-flicker` extra's (`tv/glow-flicker.ts`, ENC-TVX-102:
  NeonWord's `flicker` and WhosHere's `flicker` props); NeonWord's halo is its
  `::before`, whose opacity `hum` breathes, left unpainted (no gradient or blur on the TV) until the glow atlas's
  sprite lands (ENC-TVF-012), so it requests no image.

### The TV's audio clock (TVF-004)

`createClock()` (`src/lib/tv/clock.ts`) is the new TV's one AudioContext and the song clock (04 §5). The page makes
one and keeps it. It keeps `playhead-sync`'s jump rule, `audio-latency`'s hint and delay, and `wake-lock` behind one
module, and it is unit-tested against a fake context, lock and timer (`clock.test.ts`).

- **One context (TV-32):** made on the first song (or T-07's tap) with `latencyHint: 'playback'`, unless
  `?audioLatency=` asks for another. It is resumed when suspended and never remade per song; only a context someone
  closed is made again, and a song playing then carries its position over to the new one. UI sounds play through
  `context()` (TV-35): T-08's tone is the first.
- **The clock (TV-33):** `songSec()` is what the room hears: the song's position at `play(fromSec)` or `sync()`, plus
  the context's raw `currentTime` since then, less `outputLatency` and `baseLatency` (a missing one counts as 0). It
  holds at `fromSec` until the room hears the start, then stays that delay behind the context. `pause()` holds it and
  `play()` goes on from there. `sync(reported)` moves it only on a real jump or a restart to 0 (`seekPlan`).
- **The key (TV-34):** `setKey()` changes what the screen shows at once; the audio graph follows on its own.
- **Wake lock (TV-45):** held while a song plays, released a minute into a pause (`PAUSE_RELEASE_MS`) and at once by
  `stop()`. A hidden page loses it, and `keepScreenAwake` takes it again when visible while still held.
- **Hidden (TV-43):** `hidden()` lets the lock go, and suspends the context (if one was made) only while no song plays:
  the song plays through it, so a TV tab in the background plays on (#3585). `shown()` resumes a suspended one and
  takes the lock back if a song still plays. The page's one clock is `audioClock`, which `lifecycle.ts` drives.
- **Readers:** T-04's player, lyrics and bottom band read `songSec()`, not an `<audio>` element's `currentTime`.

### The TV debug contract (#2204)

For the Android shell's debug builds (performance work on TV boxes). Everything below needs **both**
`?shell=android` and `debug=1` (`tvDebug()`, `tv/debug.ts`); without them, `tvHints()` is empty and the page behaves,
loads and times as before. With them, `/tv`'s `+page.ts` loads the hints' parser (`extras/debug-snapshot/hints.ts`)
before TvApp mounts.

- **Snapshot:** `window.__encoreDebug = { version: 1, snapshot() }`, from `tv/extras/debug-snapshot/snapshot.ts`, a
  dynamic import (tv-bundle denies a static one), defined at mount and removed at unmount. `snapshot()` is plain JSON:
  `state` (`attract`, `lobby`, `song`, `paused`, `ended`, `other`), `audio` (the clock's one context, read with
  `audioClock.peek()`, which never makes one), `clockDriftMs` (the rolling 10 s max of |lyric wipe − song clock|,
  sampled in the lyric engine's `sync`), `viz`, `lyricRenders`, `ws` (`reconnects` is opens − 1), `uiUpdates` (the
  store's snapshots and deltas), `layers`, `reactionsOnScreen` (`[data-cheer]`) and `hints`, the hints in effect.
  Counters are monotonic; a field the page can't fill is left out. `layers` counts inline `will-change` only (the TV's
  CSS sets none).
- **Hints**, read once at load and dropped when out of range: `dbg.latencyHint` (the AudioContext's, over
  `?audioLatency=`), `dbg.vizFps` (0 keeps the still band), `dbg.vizScale` (the canvas's backing scale), `dbg.reduceMotion`
  (`data-motion="reduce"`, so only what reads `motion.reduced`), `dbg.uiHz` (the coalescer's rate, 4 by default) and
  `dbg.reactionsCap` (the fountain's in-flight cap; 0 also stops the base chip).
- **Ready mark:** `performance.mark('encore:ready')` on every load, in the frame after the first real screen.

### The TV's lyric engine (TVF-010)

`src/lib/tv/stage/lyricsEngine.ts` (04 §4.2) drives C11's lyric rows from the song clock. `buildLines(doc, duet)`
turns a `LyricsDoc` into the stage's built lines once per song, and `createLyricsEngine({ clock, lines, onLine,
onCount })` animates them. `LyricStage`/`LyricRow` take it as `engine`; without one they draw a still `sung` frame.

- **Rows (TV-08):** a line over 38 width units (31 in a duet, beside its chip) splits into as many rows as it needs, cut
  evenly by width at word boundaries: two near its middle, three near each third (#5641: a row has one wipe, so a row
  the stage had to wrap lit all its visual lines at once). `widthOf` counts a full-width character (CJK, kana, Hangul, full-width
  punctuation) 3 and anything else 1 (DL-BLD-182), so 12 CJK characters fit a row (10 in a duet) and Latin lines split
  as before. The split never starts a row with a closing mark or small kana, or ends one with an opening mark (TV-79).
  38 is the owner's ruling (#3590): lines run about two thirds of the screen, where 04's
  28 split them at about a third. Both are for the default look. The TV has one text size (#5857), so the column is
  always T-04's 43.625 rem (less a duet chip), and `rowCap` divides by the room's lyric size. T-04 reads it once, as the song's lines are built. Each row keeps its words' times and letter ranges. A unit wider than a row (unspaced Thai, one long word) is cut
  inside it first (#5655): at its words by `Intl.Segmenter` (Thai by its dictionary), a word still too wide at its
  graphemes; each piece takes its share of the unit's time by letters and runs on into the next with no gap. A row
  that still overflows (a lyric size changed mid-song) is the stage's fit: it steps down to the dim size, then wraps,
  balanced, never clips. The fit clears every fold before it measures, so a line folded away as next is measured as it
  shows. A line too
  tall for the region on its own once every other line has folded shrinks below the dim size,
  by the measured ratio (`data-shrink`, `--ly-fit`), until it fits.
- **Shape corpus (#5737):** `lyric-shapes.spec.ts` puts 40 generated shapes (`world/lyric-shapes.ts`: scripts, a long
  word, cues with breaks, word or line timing, a reading) on T-04 at 1280×720 and 1920×1080 and reads the
  drawn rows: one line box and one wipe per row, a cue's break ends a row, never "No lyrics", the reading drawn.
- **Line-timed lines (#5514):** a line with a start and an end but no word times (the worker's line-sync rung, an
  authored caption track) gets its text's words timed by their letters across the line's span, so its wipe sweeps
  the line evenly, as the phone's one-span fill does; its reading fills over the same span whole. Only a line with no
  time at all is left out. Its units are its words, and each character where two join with no gap (`wordGap`: Han,
  kana, full-width punctuation), so a CJK line sweeps by character and can split (TV-79, #5528). Hangul splits at
  its spaces like Latin and breaks a row only at a space, each syllable still 3 wide (DL-BLD-183).
- **One pair, on the lit row only (TV-20, TV-21, 04 §4):** as `LyricRow` mounts a line (one line ahead), each row
  hands its `.ly-wipe`, `.ly-fill` and base text node to the engine, which measures each word's edges once (one
  `Range` per word) and keeps the row's keyframes: the clip's `translateX` reaches each word's left edge at its start
  and its right edge at its end, and the fill mirrors it. The keyframes are in % of the row, and a row is as wide as
  its words, because the row is measured at the dim size one line ahead and wiped at the sung size. A word's share of
  the row is the same at both sizes. In px, a line started a third or more lit and the wipe ran behind its words
  (#3678). A row the stage's fit hid in the frame it was to be measured (a tall next line) is not rendered, so the
  engine waits for it to show rather than read every edge as 0 (#5641). The pair itself exists only while its row is lit: a line's
  first row from when the line is current, a later row from one check before its first word, each to its last word.
  Chrome composites a paused or delayed animation too, so this is what keeps a two-row line to one wipe. Out of its
  time a row rests by its own style (`.row[data-live]`): a first row sung, a later row unsung, unless the engine marks
  it `data-sung` as past its turn on the sung line (a middle row of three, #5641). Fill is `backwards`
  only, so nothing lingers (TV-73). A pair runs `HOLD_SEC` (0.5 s) past its last word, wiped through, so it is the
  check's cancel that ends it, in the line change's frame; a pair that ended on its own dropped its layer and
  repainted the row a frame or two before the swap (#3611). A line's last row is held at its end, wiped through and
  paused, until the line ends. Its pair is then cancelled in the same task that moves the rows. A later row rests
  unlit, so without this hold a two-row line's second row dropped back unlit for up to a check before the change
  (#3678). The lit line is painted after its siblings and a line's
  rows sit a hairline apart, so a running wipe promotes no other row for overlap.
- **The glide (#3678):** a line change moves the stack in one layout, and the rows keep their elements. In the fit's
  observer report, after that layout and before the paint, `LyricStage` FLIPs each kept row from its old layout box:
  a `translateY` and a `scale` (dim to sung size) easing to none over `--enc-motion-duration-ui` with
  `--enc-motion-easing-out`. A row new to the stack fades in with the same shift. Only transform and opacity move.
  There is no glide under reduced motion, and none for a stack that is all new (first mount, or a look re-make). A
  panel resize snaps (#3796): it refits with no glide, and a glide still running from a line change ends at once. When
  the glide ends, its layers go and the stack lays out and paints once, so tvDamage counts the end as part of the
  change.
- **The clock (TV-22, TV-23):** one `frame.ts` callback at 10 fps reads `clock.songSec()`. It moves `onLine` at most
  once per line, the moment a line's last word ends (in a gap the next line is current), so a sung line never rests
  on show. It corrects an animation only past 50 ms of drift. Pause and play pause and play the same animations;
  `resync()` (a seek or a key change, so each room update) puts every pair back on the clock. A playing wipe never
  jumps for it (#4331): within a frame (`FRAME_MS`) it is left alone, and under `JUMP_MS` (250 ms) it eases back by
  its `playbackRate` over `EASE_MS` (or over the checks' own gap, when a jank spaces them further apart), under 14 ms
  a frame off the clock's pace. Only a seek's gap, a new pair or a
  stopped one is set where the clock is. Nothing runs per word: no class, attribute or custom-property write while a
  line plays.
- **Parts and the countdown (TV-24, TV-25):** a duet's lines take the document's parts when every line has one, else
  party.js's pattern (`DEFAULT_PARTS`, as `parts()` reads it). `onCount` hears the seconds to the next line, at most
  once a second.
- **Tests:** `tests/unit/lib/tv/lyrics-engine.test.ts` (the build, the keyframes, the driver on a fake clock and fake
  animations) and `tests/component/c11-engine.spec.ts`, on the C11 gallery's live case (`?case=live`, a clock driven
  through `window.encLyricClock`).
- T-04 (`screens/T04Stage.svelte`) mounts it on `/tv`, with the §8 perf traces on the build. The room's lyric look
  (TV-49) and the nudge are T-04's too.

### The mid-song lyric stage (T-04)

`src/lib/tv/screens/T04Stage.svelte` mounts C11's `LyricStage` for scene `singing` on `/tv`.
The views it reads off the TV snapshot, the LyricDoc conversion and the song clock are in `screens/t04.ts`.

- **Lyrics:** once per turn the screen reads `now.lyricsUrl` (D-47's `LyricDoc`), builds the lines (`buildLines`) and
  starts the TVF-010 engine on them. The previous turn's engine and lines go with it. While the doc is on its way
  the region is empty; "No lyrics" is only for a turn with none. Its title is the top band's, and shows
  in the middle only while a room notice takes that title's place (#4788). A lyrics fix mid-song moves
  the URL's `?v=` (the words' version, `lyricsVersionOf`), so the screen reads it again; the words on stage stay until
  the fixed ones land, then the running engine takes them (`swap`). Each unchanged line stays the same object
  (`keepSame`), so its row keeps its node and its wipe, and only the rewritten rows change, as a cut (#2154). A fix
  re-times the whole
  song; the line being sung keeps its old times while its words are unchanged, so its wipe isn't re-made.
- **The lyric look (D-44 `tvLyrics`, #2558):** `stage/lyric-look.ts`. T04Stage takes `room.settings.tvLyrics` at the
  next line change, or at once while no line is being sung (no lyrics yet, an instrumental gap), so words never jump
  mid-line. `lines` sets the rows around the sung one: `0` it alone, `1` one each side, `2` one behind and two
  ahead (the default: T-04's owner decision). `size` (Big 80 %, Bigger, Huge 125 %), `font` (Sign or Plain) and `caps` reach LyricRow as
  `--ly-scale`, `--ly-face` and `--ly-case`, and the rows are re-made on a change so each is measured again. `line`
  lights the sung line whole with no wipe. `nudge` moves only the lyrics' clock (`nudgedClock`), never the progress.
  shortcut: `bounce` draws as `fill` until the ball is built. Tests: `tests/playwright/specs/probe/tv-lyrics-look.spec.ts`
  and `tests/unit/lib/tv/lyric-look.test.ts`.
- **Paused:** "Paused by [Sam]" is T-06's band over the scene only, over the top band; the stage draws no line of its
  own and keeps no row for one. The Paused band wins over room notices: the top band shows none while paused, and a
  notice live then waits and shows on resume for its whole window from then (`stage/pausedNotices.ts`), so none is lost
  under the band; the re-timed copy replaces the server's own, and a later pause holds it again. Paused, the lines sit a little closer, and if current and next still overflow the current line steps down to the dim size. The first fold
  runs from the stack's ResizeObserver, whose first report comes after the frame's layout and before its paint, so
  the mount's task forces no layout (#3077); a re-run (a line change, a pause) folds at once, so no frame paints
  unfolded.
- **Instrumental (#5004):** the server says only playing or paused. A playing song in a lyric gap of 8 s or more before
  the next line (`longGap`, from the song's start for the first) is drawn `instrumental`, with the engine's countdown.
  The countdown is `text.primary`, and the lines waiting under it take `text.secondary` (DL-BLD-171's duet step), so
  both clear TV-77's 4.5 : 1 over the stage. The time is a fixed-width box (its characters at tabular `1ch`), so a
  tick repaints it and lays nothing out (TV-74). Outside a gap, T-04's solo lines before and after the current one take
  `text.secondary` too (#6253, as DL-BLD-332), because `text.dim` measured 4.47 : 1 there. T-14's words stay `text.dim`.
- **Outro and skips (#5676, DL-BLD-196, DL-BLD-197):** past the last line, an outro of 8 s or more to the song's
  `durationSec` (`gapsOf`, lyric-gaps.ts) is Instrumental too: the engine's `current` moves past the last line and its
  count runs to the end, so the row follows the last sung line, with no next row. The row reads the same whether or
  not the phones offer Skip. A skip is the usual seek, and `notice.skipGap` ("Jo skipped the solo") takes the top
  band's title place, or the Then row on T-03, as any notice does. Fixtures: `T-04/break`, `T-04/break-short`,
  `T-04/outro` (with `T-04/soon` for its last 15 s) and `T-04/skipped` serve the breaks doc (a solo, a 9.5 s break,
  a 32 s outro).
- **Sung colour (TV-77, DL-BLD-174, DL-BLD-180):** a solo song's sung words, and a duet's slot 1 parts, are
  `text.sung` (the sign pink one step lighter); slot 7's are `text.sung-7`; every other slot keeps its singer colour.
- **Next up in the fixtures (DL-BLD-176):** a fixture state renders what the app renders, so the pill shows only in
  the last 20 s (`T-04/soon`). A spec that needs it at any time opens the state with `&next=always`.
- **Top band:** the title is `flex: 1 1 0; min-width: 12em` (T-04 §3).
- **Last song:** "Last song of the night" appears by opacity alone; with nobody next it has no brighten, so it takes
  no flourish slot (DL-BLD-177).
- **Cheers under reduced motion:** a chip appears and goes as a static update, held for the flight's 1.44 s (#5006).
- Rows the fold hides are `display: none`, not TVS-25c's `content-visibility: auto` with their measured
  `contain-intrinsic-size`: a row that kept its size would free no room, so the fold could never fit (DL-BLD-204, #5006).
- **Beat dots:** their `animation-duration` is set once per song from `beat.bpm` (`beatMsOf` in `$lib/beat.ts`, the
  phone's beat ring's too, #5004). A song with no tempo has no dots (spec §8, #5040 ruling); the
  fixtures' song on stage has 120 bpm, so the parity frames keep them (`?state=T-04/no-tempo` has none). The phone's ring keeps its token's 500 ms.
- **Nobody next:** the band shows no pill (#4304; kept against the spec's "Next up: nobody yet", #5006 ruling 2).
- **Reading and English (proposals 46, 49):** off `room.settings.lyricsRomanization` and `lyricsTranslation` and the
  `LyricDoc` line's `romanization` and `translation`. Each row but the far one shows its reading under the words.
  The sung line's reading fills with its words (#5492, DL-BLD-200): a second wipe pair on the engine's clock
  (`READING`), from each word's slice of the reading (the worker's `readings`, or `guessReadings` for a document
  without them). It stays still with no slices, when it would wrap, and while any extra is live (§8's budget);
  `tests/component/c11-reading.spec.ts`. With Translation on, the sung line's English is a bar under the lyrics, and
  with no readings it takes the reading's place. No labels. The fold (§3), on a line change, a pause or either
  switch: hide far, then prev, then the next line's reading; dim the current line; then hide the next line, and
  last the current line's reading, so the sung words never clip. Test: `tests/playwright/specs/tv/t04-reading.spec.ts`.
- **The player (TV-32, `stage/stageAudio.ts`):** the page has one `<audio>` element (and a spare for a key swap, below) and one TVF-004 clock, made on
  the first song and kept for every song after it (`stage/page-audio.ts`). T-03 builds the graph during the intro,
  a task after its first frame (`prepareStageAudio`, #3077), so T-04's arrival doesn't; nothing plays until T-04's
  `update`, which asks for the context again so a suspended one resumes. With the intro off, T-04's first `update`
  builds it. A room that drains, or skips onto the next song's intro, takes T-04 down before it sees the change, so
  `TvApp` stops the player itself (`stopStageAudio`) whenever the room's song is no longer the one it plays. The graph
  is built once: element source,
  instrumental and guide gains, the pitch worklet (TV-34, the key at the same tempo), an analyser tap, the output.
  The room's `now` drives it: the file (the song's guide mix whenever it has one, so a guide toggle moves only its gain, #5483; else the stems), play, pause, a
  real jump, the key and the guide level. A new file seeks to the room's playhead once its metadata is in. The old
  TV's player is untouched.
- **A made key swapped in mid-song (#5645):** the player keeps a second `<audio>` element, each with its own gain
  into the splitter. When the file changes under the same turn while it plays (a key made for the song on stage),
  the spare loads it, seeks to the room's playhead, plays, and the two cross-fade over `SWAP_FADE_MS` (150 ms);
  then the spare becomes the element the clock reads and the old one is paused and emptied. A pause, a jump or a
  room move during the swap drops it; a spare that hasn't played within `STALL_FAIL_MS` is given up and the file
  loads the plain way (a gap, not a stall). `t04-audio.spec.ts` checks the level never dips below 0.6 of the
  median through the swap.
- **The clock:** the lyrics and the progress read the audio clock, so they follow what the room hears. A new song's
  clock stands still at the room's playhead (`hold()`) until the room hears it, so a TV loaded mid-song with no sound
  yet shows that moment (its progress, and Get ready in the last 20 s, #2890), and a song replacing one still playing
  (a skip straight to the next turn) doesn't run its progress before its sound starts. The server
  render has no Audio and reads the server's playhead (`playheadClock`). A quiet stage (a copy, not the room's TV)
  plays nothing and follows the main TV's relayed `tv:clock` over that playhead, as T-14 does (`stage/followClock.ts`,
  re-read at 10 fps, re-anchored on a jump over 100 ms), so its lit line keeps the TV's (`p34-copy-drift.spec.ts`).
  All of them anchor on core's time, the page's
  `serverClock` (`positionAt` is stamped on core's clock), and when its offset moves the player goes back to the
  room's playhead if the song is off it, so a TV whose own clock is off still plays in place.
- **The song's end:** a stopped clock holds where the song stopped, and past the song's length the stage stays in
  its outro, so no line is lit again in the power-down before T-03. Before #6086 the clock went to 0 and the stage lit
  the first line for a frame, then the last line again until T-03. That was up to a quarter of the copy probe's line
  gap. The probe allows a copy at 4x CPU 150 ms to T-03, not 100: it gets the scene in the same delta as the TV, but
  renders the swap at a quarter speed.
- **Stalls:** a wait over 1 s shows Catching up (cleared after 1 s of play). At the shared watchdog's retry time the
  file is reloaded at the room's playhead; only at its fail time is the song reported `failed`. Telemetry goes out
  as `tv:telemetry` frames. A `play()` the browser refuses while the page's AudioContext is suspended (no gesture
  yet) is not a stall: no Catching up and no reload. It is asked again once the context runs; until something unlocks
  the page, T-07 shows (#4505). Refused with the context already running (a gesture per element), it stays a stall.
- **Bottom band, live:** with a `clock`, the progress is one linear WAAPI `scaleX` per segment (re-made only on a
  resume or seek; no transition, no style write, TV-69). Paused, it has no animation, so no layer: one inline `scaleX`
  holds it where it stopped until the resume removes it (#3800). Get ready comes from one 1 Hz `frame.ts` callback
  that writes one attribute, only when it changes. So T-04 has 2 frame users: the engine's 10 fps check and this (and
  a quiet stage a third, its 10 fps clock check).
- **T-04 shows only the song (DL-OWN-24):** the top band is the singer and the title, no artist; the bottom band has
  no time text, Up next only in the last 20 s (D-44 `next: 'end'`, the default), and the join mark is the code alone.
- **Cheer lane (DL-BLD-51):** `CheerLayer`, 150 px right of the lyrics (which are 698 wide), always present, a static
  foot icon. The top band no longer has a cheer pill. The TV snapshot's `cheers` (D-06) feeds it: `stage/cheerQueue.ts`
  keeps the bursts not yet shown (8 at most, TVS-24; the ones the screen first painted with are history, so a reload
  floats none), and the lane floats one chip at a time, reaction icon and first name, over 1.44 s, the next carrying
  the ones that waited as "+N". Late at night, or with `cheers` off on screen, no chips.
- **`hype-meter` (D-48, ENC-TVX-105):** with the extra on, the lane carries `tv/extras/hype-meter/` (loaded only then,
  see TV extras below): a thin meter on its inner edge, each new cheer adding 1/12 and the level falling back over
  ~4 s (`level.ts`), its `scaleY` step-written by a 4 fps `frame.ts` callback (no animation, no layer of its own);
  and, once the meter has been full, "The room loves this!" (`tv.cheer.peak`) at the top of the lane, `scale` +
  `opacity` over 1.5 s on a solid plate, then not again for 20 s. The flare takes the flourish slot, so a chip waits;
  under reduced motion it just appears. Tests: `tests/playwright/specs/tv/hype-meter.spec.ts`,
  `tests/unit/lib/tv/hype-meter.test.ts`, `tests/playwright/specs/tv-perf/extras/hype-meter.perf.ts`.
- **`dense-cheers` (D-48, ENC-TVX-103):** with the extra on (and motion allowed), the lane's one chip in flight is
  replaced by the fountain in `tv/extras/dense-cheers/` (loaded only then). It flies up to 6 chips in at most 2 groups.
  Each group is one element carrying up to 4 chips (`stage/CheerChip.svelte`, the same plate as the base chip) and
  rises as one piece, `transform` + `opacity`, linear, 1.44 s. A group leaves once the last has cleared its own height
  (`fountain.ts`); with no cheer slot left, what still waits rides on the last chip as "+N". A group holds one of the
  lane's two cheer slots: the flourish slot (which Get ready's brighten or the hype-meter's flare may take, ending
  that group) or `frame.ts`'s `laneSlot`, the lane's own, which no brighten waits for. Under reduced motion and late
  at night the lane is as base. With `hype-meter` also on: ≤ 5 layers, ≤ 6 animations, ≤ 2 cheer slots, the flare
  taking one. Tests: `tests/playwright/specs/tv/dense-cheers.spec.ts`, the "with dense-cheers" case in
  `hype-meter.spec.ts`, `tests/unit/lib/tv/dense-cheers.test.ts`, `tests/playwright/specs/tv-perf/extras/dense-cheers.perf.ts`.
- **`glow-flicker` (D-48, ENC-TVX-102, #3073):** with the extra on (and motion allowed), the top band's lit ring (the
  singer's `TvChip`, in `[data-band-chip]`) flickers once as the band mounts, the extra's 1.2 s opacity steps
  (`tv/glow-flicker.ts`). T-04 is at its 4 layers, so it takes the flourish slot (TVS-28c): a cheer already in flight
  keeps it lit and still, and chips wait behind it. Off, it is lit and still at full strength. Tests: the T-04 cases
  in `tests/playwright/specs/tv/glow-flicker.spec.ts`, and T-04's in `tv-perf/extras/glow-flicker.perf.ts`.
- **One flourish at a time (TVS-28a/b):** `frame.ts`'s `flourish` slot. Get ready's brighten takes it (ending a chip in
  flight); a chip asks for it and waits while another holds it. `dense-cheers` adds the lane's second slot. Under
  reduced motion (the media query or `data-motion="reduce"`) Get ready swaps at once with no brighten (#4757) and
  doesn't take the slot, so a chip never waits on it.
- **On screen (D-44 `tvOnScreen`, #2558):** read from `room.settings` (snapshot and `room.patch`), applied at once.
  `progress` off drops the track; `next` is `always`, `off` (no slot) or `end`, which keeps the slot's box hidden until
  the last 20 s; `cheers` off empties the lane but keeps its box. The join mark is `joinShow` (`src/lib/tv/on-screen.ts`):
  mid-song the QR only with `qr: always`, else the code alone when `code` is on. Between songs the corner QR
  (`TvCorner` on T-02, T-03, T-05, T-09 and T-11; `TvQr`'s `show` on T-08) hides only with `qr: off`. The join panels of T-01,
  T-02's warm-up join card, T-10, T-13 and T-16 always show. Tests: `tests/playwright/specs/probe/tv-onscreen.spec.ts` (a
  phone's save redraws the stage), `tests/playwright/specs/tv/tv-onscreen.spec.ts` (the defaults) and
  `tests/unit/lib/tv/on-screen.test.ts`.
- **Layers:** the lit line and the lyric stack paint above the bands, the lane above them (so a chip promotes nothing),
  the Next up pill above the stage's middle (so its brighten does not), the progress track above its band, and
  SvelteKit's announcer under the frame. A row's clip-and-mirror pair counts as one layer (04 §4.2, TVS-28a), so T-04
  stays within 4 through a two-row line with the progress, a cheer wave, a notice and Get ready in the same second.
- **Dev fixtures:** a fixture's song on stage plays on from when it loaded (`FixtureTvFacts.loadedAt`), and the door
  serves its turn's lyrics (`fixtureLyricDoc`: party.js's invented lines, one every 4.5 s). Its song is
  `/media/fixture/stage.wav`, which the tests route to a known tone (`serveAudio`, with byte ranges so a seek holds).
  `?state=T-04/paused`, `T-04/soon` (15 s left), `T-04/key-up` (+2), `T-04/notice` (a host lock notice for its 5 s)
  and `T-04/nolyrics`; `T-04/line-timed` and `T-04/line-timed-cjk` serve a line-timed doc (no word times, 16 s lines,
  its Latin and CJK lines in turn) 40 % through the Latin line or 30 % through the CJK one (T-04 AT-21,
  `t04-line-timed.spec.ts`); `reactions=30` (TVS-40) sends a cheer wave.
- **Tests:** `tests/playwright/specs/tv/t04-stage.spec.ts` (layout, text fit over every state, crowd and host, rows,
  the engine's mutations and pairs, Next up, the cheer lane, paused, D-pad, budgets through a wave, progress, no
  lyrics, and first lyric-ready: a warm second load's `enc:first-lyric` mark, which the engine sets once a page as
  its first lit wipe plays, under 1.5 s, TVS-44), `tests/playwright/specs/tv/t04-audio.spec.ts` (the audio is real: decoded bytes climb, not silent, 440 Hz
  in key and two semitones up at +2 at the same tempo, a stall recovers), `tests/playwright/specs/tv-perf/t04.perf.ts`
  (the §8 traces at both rates), `tests/unit/lib/tv/t04.test.ts` and `tests/unit/lib/tv/cheer-queue.test.ts`.

### The TV's server clock (#2771)

`serverClock` (`src/lib/tv/server-clock.svelte.ts`) is the new TV page's view of core's clock, so a screen timed off a
server time shows the same moment on every TV (T-12's reel; T-03's countdown and T-04's line next). On each socket
open, the page's socket (`tv-socket.ts`, which TvApp opens; #5463) sends a burst of 5 `tv:ping`s a quarter-second apart, then one every 30 s; each `tv:pong`'s `wallAt` (core's wall clock,
the one its deadlines are on, not the monotonic `serverAt`) adds a sample to `ClockOffset` (`copy-clock.ts`, the old TV's copies use the same one), and the least-queued of the last 8 sets
`offsetMs`. `serverClock.now()` is this page's `Date.now()` plus that offset (none until the first pong), and
`offsetMs` is reactive, so a screen re-reads once it lands. Unit-tested against a fake clock (`server-clock.test.ts`).
T-06's bands and the room notices (`RoomNotice`, `TopBand`) expire on it too, as their `expiresAt` is core's (#5262).

### The measured fit (ENC-TVF-005)

`src/lib/tv/fit.ts` (TV-10, SHARED §5); the gallery's `TV-fit` section shows a Who's here row of 20.

- **`fitRow` / `fitCol`** show every item that fits and hide whole items from the oldest end, at least one and never
  the `keep` (the host chip, last), writing "+ n more" into `more`. Text is never shrunk. A pass reads every size
  first and writes after, so it forces no layout between them. A hidden item keeps the size it was last shown at.
- **Once per change (TVS-15):** `watchFit(row, pass)` runs `pass` once just after the next frame (`frame.ts`
  `once`, then a 0 ms timeout, so its reads never force a layout inside rAF), and again when the row's parent
  resizes, the visual viewport changes size or the faces load (`loadingdone`, and
  `fonts.ready` only when it mounts mid-load: Chrome updates style for that getter, #3067); membership and name
  changes call its `refit`. Nothing runs while nothing changes. The parent must be sized by the frame, not by the row.
  The passes due after one frame run in one task: every pass reads, then the writes each one gave `afterReads` run,
  only where they change something, so one pass's hides never force the next one's layout (#3798). A column fit by
  its own overflow (T-02, T-13) reads `overflowOf` and each hide's `shortening` in that one read and works out what
  to hide (`cutsToFit`, `foldRows`).
- **Text measured once (TVS-15a):** `textWidth(text, font)` measures on one offscreen canvas and keeps up to 500
  widths. `clearMeasured()` (faces, root size) also marks element sizes stale, so the next pass shows and measures
  the hidden items again: one layout then, never on an ordinary pass.
- **Who's here (DL-OWN-23):** the bubbles and "n here" at every headcount; `fitBubbles` drops the last bubbles when
  the host chip leaves less room.
- A fitted row's CSS needs `> :global([hidden]) { display: none }`, since an item's own `display` beats the browser's
  `[hidden]` rule.
- `fitLys` (the lyric stack's fold) is in `stage/LyricStage.svelte`.

### TV room notices and the band (ENC-TVF-009)

The server holds the TV's notices (`server/tv/tv-notices.ts`, D-21), so a reload inside a notice's 5 s shows it again
until its `expiresAt`. Each carries `name` (`{b}`), and the snapshot's `people` carries every live notice's actor.
The rules are pure, in `src/lib/tv/notices/queue.ts`, and the screens read them rather than keeping their own queue.

- **Where:** `noticeSlot`: T-04 shows it in its top band, in the title's place. T-07, T-08 and T-13 to T-16 show none.
  Every other screen shows it in its own bottom row.
- **What:** `noticeAt` gives the newest live notice and how many others are live. Two never overlap: the row shows
  "+n more", and the top band shows the newest only. Skip, pause and `fail.tv` are bands, never notices.
- **The sentence** (`NoticeSentence`): the actor's `TvChip` inside it (`sm` on top, `md` in a row), `{b}` as a plain
  `<bdi>`, from the `en-tv.ts` sentence split where the nodes go. `release` and `open` lead with the host icon and
  name the actor on a second line.
- **Read aloud (#4835):** the row and the top band are not live regions. `RoomNotice` and `TopBand` tell `TvApp` the
  notice they show (`tellShown`, after each screen's own filters, so a notice T-02's host chip already says isn't
  read), and `TvApp` says it on a second always-mounted `role="status"` line (`data-region="notice-status"`) as plain
  text (`noticeText`: the chip as its first name, the second line after the first, no "+n more"). It is empty with
  no notice; each new notice clears it and says its sentence on the next frame, as the band's line does (`statusLine`).
- **Leaving:** `RoomNotice` (a row) and `TopBand` each hold the TV's one clock to the next `expiresAt`, so a notice
  leaves on time with no frame from the server, and the hold stops while the page is hidden.
- **The band** (`bandAt`, for T-06): one at a time. Paused holds until the pause ends. The song held behind a
  failure's notice reads `paused` too but is no pause (`now.heldUntil`, SERVER.md "A hold is not a pause on the
  wire", #5231), so its Couldn't play shows. Otherwise the newest live
  timed band wins, and Couldn't play > Skipped > Connected again breaks a tie. None shows on T-07, T-08,
  T-13 to T-16, and Couldn't play waits while T-05 is up (R4C-12). One that lands then is held (`holdFailed`) and
  gets its whole 5 s from when T-05 goes, once per notice (#2795). Only one is held: a second couldn't-play during
  the same T-05 is dropped (it shows by its own `expiresAt` if any of it is left). T-06 below draws it.
- **In the gallery:** `TV-notices` shows each form. `tests/component/tv-notices.spec.ts` checks them, the expiry and
  the budget; `specs/tv-perf/notices.perf.ts` runs the throttled trace at both CPU rates.

### T-06 Notice band (ENC-TVS-606)

`src/lib/tv/notices/NoticeBand.svelte`, mounted by `TvApp` over whichever screen is up, never a screen of its own.
Which band shows is `bandAt` (above).

- **Layout:** a flat plate 0 → 75 across the whole frame with a 3 px edge in its kind's colour, no blur and no
  shadow; the row (icon, then the sentence with the actor's `sm` chip inside it) sits in the safe frame, one line, the
  sentence ending in "…" only as a last resort. It never takes focus. Its words are read from one `role="status"`
  line (`data-region="band-status"`), mounted for the TV's whole life, first in the frame, whose text alone changes
  (`bandText`, #4756): a region mounted with its words isn't reliably read. Each new band event (its kind, `at` and
  actor) clears the line and says its sentence on the next frame, so a second band with the same words is read
  again. The plate itself has no role. A band with no actor says its sentence whole: "Song skipped", "Paused", "The
  song couldn't play".
- **The scene under it:** while a band is up the scene starts at y 87 (`.scene[data-band-space]`, one write per band,
  no transition), so every screen refits to what is left. T-02 drops its sign plate and its left column takes that row.
  While a scene powers down (below) it keeps the space it had, and the new one lands with its own.
- **Scene changes (SHARED §9, #3857):** the screen going powers down (`power-down`, 240 ms, opacity and a slight
  scaleY) with the snapshot and band it had (its views, Next up and people too, and T-04 its own playhead, #4149;
  the band stays the old screen's until the new one lands, #5261),
  then the new one flickers on (`flicker-tv`, 1.2 s). Reduced motion, and
  any change to or from T-07 (which flickers itself), swap at once.
- **Kinds:** Skipped (`notice.skip`, one chip, no "Up next"), Paused (while `now.state` is `paused` and the song
  isn't held for a failure's notice, `pausedOnStage`; naming `now.pausedBy` when known, else "Paused" whole, #4949),
  Couldn't play (`fail.tv`, plain first names in a `<bdi>`,
  capped as a chip's, SERVER.md "The failed-song band"), Connected again (the socket back after T-16,
  2 s). Last call has no band: T-03's last-song plate says it on the same intro (#4830).
- **Lifetimes:** one `tvClock` deadline at the next band's end (the server's `expiresAt`, or a local window's), so a
  band leaves on time with no frame; nothing schedules frames.
- **Motion:** one 320 ms opacity fade in (`ui`), none under reduced motion; it unmounts with no exit. The fade takes
  the screen's one flourish (TVS-28b, #4953), so a cheer in flight gives way and T-04 stays at 4 layers. Each new
  band event fades in again, a second skip by the same person included.
- **Fixtures:** `T-06/skipped` and `T-06/failed` (E2E.md); Paused is `paused`.

### T-01 Attract (ENC-TVL-601)

`src/lib/tv/screens/T01Attract.svelte` on `/tv` for scenes `attract` and `waiting`; its states and words are
`screens/attract.ts`, pure.

- **Layout:** the 288 px QR plate (a frame box, `min(18rem, 30vw)`) and the copy column 48 px apart, centred in the
  safe frame; the host chip in its bottom-right corner, with the column kept clear of it.
- **States:** the box starting (`waiting`, fixture-only: a live snapshot's `boxReady` is always true, since a TV
  gets no snapshot before core is up, `T-01/waiting`, #5271) wins, then the room full (`room.full`, the join's own rule: every held
  seat, away ones too, and a cap of 0 is none, #5257, #5258), then a code change (the old code struck for 4 s),
  then a newcomer ("Joined" and their chip for 2 s, restarted by the next; only someone who wasn't among the newest
  before, so the newest leaving greets nobody, `arrival`, #5002). Both holds are timeouts started by a
  change while T-01 is up, never by the first paint. The OPEN sign is lit and the hero's halo hums only while the
  door is open (default, joined); otherwise the hero takes the dim cyan and the live row a spinner. Full says so once,
  in the hero (#4830): no sign, and the plate shows its icon with no word. AT-03,
  self-ruled: the hum follows §4/§5, so it runs only while the door is open, not in every state as AT-03's text says.
- **Fit (TVS-14):** `fitCol` on the column drops the live row, then the address, then the sign; the hero, the code,
  the newcomer chip and the QR stay.
- **Fixtures:** `?state=T-01` makes any moment the doors (not started, nothing on stage), so every state runs at every
  crowd (`TV_SCREENS`); `T-01/joined` brings Theo in (where he's here already, the moment's newest), and each repeat
  adds one more newcomer.
- **Notices:** a live room notice takes the live row's place (`RoomNotice`, row mode), fading in over 320 ms (`ui`), as
  it does on every screen's row.
- **Names (TVS-12):** each name in the live line is its own `<bdi>` (`names.ts`, `Named.svelte`). A person missing from
  `people` drops their clause: no singer named reads as the pick line, no partner as a solo (DL-BLD-177).
- **The plate:** a 3 px `sign.cyan.glow` edge round the 16 px `text.primary` quiet zone (DL-BLD-177).
- shortcut: with `glow-flicker` on (ENC-TVX-102) the Joined plate and the chip each flicker once (`tv/glow-flicker.ts`;
  the plate whole, its ring being its border); at base, or under reduced motion, both simply show.

### T-08 Test screen (ENC-TVL-608)

`src/lib/tv/screens/T08Test.svelte` on `/tv` for scene `test`: from a test sound on Ready for tonight until
the room answers "Did you hear it?" or 30 s pass (SERVER.md "Setup checks").

- **Layout:** two columns, .7fr / 1.6fr, from y 120 under the corner QR. Left, the sound ring (120, a 3 px
  `accent.add` ring, no glow), the title and the ask; right, a dashed box with the kicker, a current lyric sample at
  48 px with its first words sung (`LyricRow`, static), a dim one at 32 and the smallest sentence at 24. The samples
  are `tv.t08.sample`, party.js's first two lines. The box is held to its own width
  (`minmax(max-content, 16fr)`), never narrower than its lines (the kicker on one line, the rows inside its 19 px
  padding); the left column takes what is left and wraps (#4444).
- **The tone (TV-35):** TvApp plays it on entering T-08, and again for a `tv:chime` while T-08 shows (a second test).
  `tone.ts` renders the chime's two bells once on an `OfflineAudioContext` and plays the buffer through `audioClock`'s
  context with one `AudioBufferSourceNode`; no `<audio>`. A context that won't resume reports `tv:audio` blocked, so
  the server shows T-07.
- **Motion:** the ring's `::before` pulses (scale 1 → 1.45 and opacity, 1000 ms) only while the tone plays, painted
  above its neighbours so it promotes nothing else; at rest nothing runs. Reduced motion: no pulse.
- **Fit (§3):** where the page runs short, the box drops the dim sample, then the kicker; the left column rises into the
  free space beside the QR rather than past the safe frame (a shrinking spacer).
- **No notices, band or host chip; nothing to focus.**
- **Fixtures:** `T-08` (E2E.md "Fixture moments").

### T-09 Phase change (ENC-TVL-609)

`src/lib/tv/screens/T09Phase.svelte` on `/tv` for scene `phase`, the server's 8 s card between songs (D-22);
its words are `screens/phase.ts`, pure.

- **Layout:** one centred column, 16 apart: the sign, the phase word (96 px, a static halo in orange, pink or lilac),
  the sub-line and Up next (the singer's chip and the turn's own `song.title`, 2 lines then "…"; a live room notice
  takes its place); the corner QR top-right, the host chip bottom-right.
- **Signs (R4C-10):** OPEN at warm-up and LAST CALL late at last call, each lit and catching once (`SignPlate
catching`, 1.2 s of opacity steps, painted over its neighbours so nothing is promoted with it); none at peak.
- **The change, at base (TVS-07, TV-26):** the backdrop is the root's own solid phase colour, so it repaints at once
  with the accents (`data-phase` on the root). `PhaseVeil`, over the scene, fades the old phase's colour out over
  320 ms and unmounts on a timeout: one promoted layer for a third of a second, none on the first paint.
- **Dim at late night (D-44 `tvDimLate`, #2558):** on (the default), late night is dimmer and slower on every screen:
  its tokens' glow strength, hum, room spill and back wall. Off, `TvApp`'s root carries `data-dim-late="off"`,
  which sets those four late tokens to peak's, so late night keeps its colours but not its dim. Set on the tokens
  themselves, so PhaseVeil's fade out of late night agrees. From `room.settings` (snapshot and `room.patch`),
  applied at once. Test: `tests/playwright/specs/probe/tv-dim-late.spec.ts` (a phone's save, in a real room).
- **Behind the lyrics (D-44 `tvBehind`, #2558):** `src/lib/tv/behind.ts`, applied at once from `room.settings`.
  - `one`: the night's colour alone, the backdrop as it is.
  - `beat` (Song colours, the default): while T-04 is up and the song has a picture, the backdrop's image is
    `songWash` of `Now.beat.palette`, three soft linear gradients (never radial, RoT §3.2.3) scaled by the phase's
    glow strength, so Dim at late night dims it too. A song with no picture shows the night's colour. No animation is
    added: the beat dots already pulse in the stage's flourish slot. The `theo` fixture's song has a palette, so
    T-04's budget and paint checks at Theo's run under the wash.
  - `viz` (Visualizer): T-04's band behind the lyrics (`stage/StageViz.svelte`; T-14 has none). With the box's
    `beat-visualizer` extra on (D-48) it is the extra's canvas of the song's level on one `{ fps: 30 }` frame user
    (`extras/beat-visualizer/VizCanvas.svelte`, loaded only then: see TV extras below); off (the default) or while
    it loads, the still fallback: 24 bars painted once at the song's mean level, no canvas, no frame user, no layer.
  - Tests: `tests/playwright/specs/probe/tv-behind.spec.ts` (a phone's save, in a real room) and
    `tests/unit/lib/tv/behind.test.ts`.
- **TV lazy screens (#3799):** the screens a night shows once or never (T-03, T-05, T-08, T-11, T-12, T-15, T-16),
  the lobby's hand-overs (T-09, T-10), and a second screen's roles the room's TV never shows (T-13, T-14; a role TV's
  first paint awaits the chunk, below), are one chunk (`tv/lazy-screens.ts`; eleven would be eleven stylesheets in the
  head) that `tv/screens-load.svelte.ts` loads with a dynamic `import()`, so the `/tv` boot path carries none of their
  JS. Their words (`copy/en-tv-screens.ts`) and T-08's test tone come with them. T-04, the stage, is lazy too (#4289),
  with the page's player (`stage/page-audio.ts`), in a chunk of its own (`tv/lazy-stage.ts`): it was a third of the
  route's chunk, and apart from the others a boot mid-song waits for it alone. Both are fetched before any of them
  can show: while the lobby is up (the intro follows it) and two seconds after the first paint (so T-16 is in before a
  drop: an offline TV can't fetch it), the stage's once the others' is in, so each lands in a task of its own; the
  stage's also while T-03 is up, which T-04 always follows, so a TV that boots on an intro has it before the song. The
  cost is a mid-song reload: its first lyric waits for the stage's chunk after the route's, about 170 ms later at 6×
  CPU. A screen draws once its chunk is in; until then T-02 stands in for it, and
  `tv/screens-retry.ts` tries again after 2, 5 and 15 s, then reloads the page if the socket is up (the chunk went with
  an old build); offline it keeps trying every 15 s. At most 2 reloads in 5 minutes (counted in sessionStorage); past
  that, or with no sessionStorage, it stays on the lobby and tries every 60 s. Chromium keeps a failed `import()`
  failed until the page reloads, so there the reload (about 22 s after the first failure) is what recovers.
  `/tv`'s `+page.ts` awaits the module of the screen the first paint shows, on the server and before hydration, so a
  reload onto one paints as it did. The client's route nodes may export more than SvelteKit's names
  (`config/tv-chunks.ts`'s `entryExtensionPlugin`), so the route's modules the screens share stay in the route's chunk
  instead of about 20 chunks of their own. `scripts/tv-bundle.mjs` lists a lazy screen's JS apart from the budget's
  total (its CSS, which SvelteKit links in the head, still counts), and fails a static import of one from the boot
  path (the lobby's warm-up takes T-03, T-04, T-05, T-10 and T-11 from the chunks once they are in). The phone's PartyStore
  stays off `/tv` too, about 2.5 KB gz: the TV's socket writes `tv/link.svelte.ts`, the stores' `patch` is
  `party/patch.ts`, and the root error page's banner takes its route check from EncShell (`client/shell/own-banner.ts`)
  instead of importing the store. tv-bundle fails the store reached from the TV's own route. Tests:
  `tests/unit/scripts/tv-bundle.test.ts`, `tests/unit/lib/tv/screens-load.test.ts` (each screen waits for its own
  chunk only), `tests/unit/lib/tv/screens-retry.test.ts` and `tests/unit/lib/tv/on-screen.test.ts` (the TV's settings default, a literal so the settings contract stays off
  `/tv`).
- **TV extras (D-48, ENC-TVX-005):** the screen reads only its effective map, `TvSnapshot.extras` and each
  `tv.extras` delta (whole), which the party client also keeps in `party.tvExtras` (AR-47). Each extra's render path
  lives under `src/lib/tv/extras/<key>/` and is reached only through `tv/extras-load.ts`'s dynamic `import()` while
  it is on, so the base `/tv` chunks carry none of it (`scripts/tv-bundle.mjs` denylists `src/lib/tv/extras/**`,
  walking the new TV's route files too). The base fallback shows until the module is in and again the moment the
  extra goes off. `?extras=<key,key>|all|none` is a fixture override (D-32: `ENCORE_FIXTURES=1` and loopback only,
  AR-49). Tests: `tests/playwright/specs/probe/tv-extras.spec.ts`, `tests/unit/server/tv/tv-diff.test.ts`,
  `tests/unit/lib/tv/extras-feed.test.ts` and `tests/unit/scripts/tv-bundle.test.ts`.
  - **Auto-off (ENC-TVX-002, TV-66, AR-48):** while any extra is on (and the socket is online), `frame.ts`'s ticks
    feed `frame-guard.ts`'s rolling 10 s window off the wall clock (a rAF timestamp is backdated to vsync, so it
    under-reads a long frame). The sampler is no frame user (`frameStats().users`), but while it is set it keeps the one
    chain running with nothing registered, so a screen with no frame callbacks (T-09) is sampled too (the ruling on
    #3062); extras off, the chain stops as before. D-48's rule: median fps < 55,
    or 3 or more frames > 50 ms in the window (`LONG_FRAMES`, DL-OWN-17: a lone hitch is common on a healthy TV), turns the most recently enabled extra still on off for this session
    (`extras-guard.svelte.ts`), at once and quietly (no toast, band or notice), and sends `tv:extra-off` with the
    numbers. A burst extra (`glow-flicker`'s flicker, `phase-crossfade`'s fade) is blamed only while it draws
    (`drawing()`): a slow frame between bursts is the screen's, not the extra's (T-04's row change, #4345), and turning
    it off then saves nothing, so the verdict is spent and nothing goes off; a mounted extra (`beat-visualizer`,
    `hype-meter`, `dense-cheers`) is blamed while it is on, drawing or not. The guard skips the first `SETTLE_MS` (2 s) after it arms, and it re-arms on every screen change (#3555),
    so the page's own load, or a screen mounting an extra (T-04's canvas and media), is not counted. Screens read an extra through `extraOn`; one the box turns on again (after the server
    said off) is tried again, and a reload (`fresh=1`) tries them all. Tests:
    `tests/playwright/specs/tv/extras-auto-off.spec.ts`, the auto-off and on-from-the-start cases in `tv-extras.spec.ts`,
    `tests/unit/lib/tv/frame-guard.test.ts`, `frame.test.ts` and `tests/unit/server/ws/tv-extra-off.test.ts`.
- **Fixtures:** `T-09/warmup`, `T-09/peak`, `T-09/late` (E2E.md "Fixture moments").
- **`phase-crossfade` (D-48, ENC-TVX-104, TV-52):** with the extra on and motion allowed, `TvApp` mounts
  `extras/phase-crossfade/PhaseCrossfade.svelte` (loaded only then) in place of `PhaseVeil`, between the backdrop and
  the scene. At a change the accents switch at once, the backdrop holds the old phase's colour (the old layer), and the
  new phase's layer fades in over it by `opacity` over `motion.duration.phase` (8 s); then the backdrop takes the new
  colour as the layer goes. Two `[data-phase-layer]` during the fade, one (the backdrop) after; off, none. A room
  notice that arrives during the fade is held (the TV keeps its own copy), then shown when the fade ends with its
  life left (`heldThroughFade`, #5266); one already up as the fade starts keeps showing, and one in the same
  broadcast as the change may not be held. Tests:
  `tests/playwright/specs/tv/phase-crossfade.spec.ts` (TV-66 on T-09 included), `tests/playwright/specs/tv-perf/extras/phase-crossfade.perf.ts`.
- shortcut: the room-glow atlas cell waits for ENC-TVF-012.

### T-11 So far (ENC-TVR-611)

`src/lib/tv/screens/T11SoFar.svelte` on `/tv` for scene `so-far`, the server's 10 s card between songs after
Show the night (D-17, D-21); the server has no peak trigger (kept against the spec's "or the server's own peak
moment", #4954 ruling). Every number is the snapshot's `recap` (`RecapTotals`, the
one `recapOf()`), never counted on the TV; the card words are `screens/so-far.ts`, pure.

- **Layout:** "The night so far" (48 px, the phase accent, the screen's one hum) from the safe frame's top; three
  `RecapCard`s (`tv/recap/`, 277 wide, from y 120 under the corner QR, each `contain: layout paint`): Songs sung (the
  stat, "by n singers" or "The first is still to come"), Loudest so far (Ringed in the cheer accent: the song, 2 lines
  then "…", the singer's chip and "n people cheered", or "No cheers yet"), Cheers tonight (the number alone); then the
  bottom row: Up next (the singer's chip and the turn's own `song.title`, 1 line then "…"; a live room notice takes its
  place) and the host chip at its end. Nothing takes focus.
- **Privacy (OD-12):** the TV names only who the snapshot names; a loudest singer it doesn't name gets no chip, and the
  song still shows. `recapOf()` already never makes an opted-out singer's song the loudest.
- **Motion:** the title's halo hums (opacity on `::before`); under reduced motion it is still. The title paints over
  its neighbours, so only the hum and the word over it are promoted (2 layers). `NeonWord`'s halo and hum light at any
  size off the stage: TV-70 rules out a text glow at lyric size, not the halo.
- **Fixtures:** `T-11` at any moment (E2E.md "Fixture moments").
- shortcut: with `glow-flicker` on (ENC-TVX-102) the sign's halo flickers once as the screen arrives, over its hum; the
  halo is unpainted until the glow atlas (ENC-TVF-012), so the flicker runs but can't be seen until then.

### T-16 The TV can't reach the box (ENC-TVC-616)

`src/lib/tv/screens/T16Offline.svelte` on `/tv` once the socket has been off for over 3 s between songs, on
any screen role, a copy too (`screenOf`, TVS-06 order 1; `TvApp`'s `offlineMs`, from `watchOutage` in `tv-timers.ts`, timed from the first down state so a
flip between connecting and offline doesn't restart the 3 s). Mid-song the room's main TV keeps its stage up until its
own player ends or fails the song (`TvLocal.ended`, from the player's `onStop`, #4952; a stall offline that it doesn't
report counts, and the turn playing again clears it, #5025), as the stale snapshot still
says `playing`; a copy (T-13, T-14, or a second main) has no sound of its own and shows T-16 after the 3 s mid-song
too (#4954 ruling 1).

- **Layout:** the state on the left (616 at 960 × 540): the wifi icon, "Can't reach the box", the retry line and
  "Still stuck?…" (no body, R5-93); the last known join QR on the right (a 160 plate as a frame box, "Join at …" and the code),
  still valid for phones that can reach the box. No button (R4C-18), no host chip; nothing takes focus.
- **The retry line:** "Trying again in {n} s" to the next attempt, else "Trying again now...". `PartyClient` writes
  `link.retryAt` (`tv/link.svelte.ts`) when it arms a retry on the AR-25 backoff and clears it as it dials; the line reads it on
  `frame.ts`'s one 1 Hz tick (`screens/offline.ts`, pure), which writes only its text. It is `aria-hidden` (#4838):
  T-16 tells `TvApp`'s screen status line (`data-region="screen-status"`, `tellScreen`) the hero and the line as it
  was on entry, then "Trying again now..." once per attempt, so the seconds are never read. Each attempt is read on
  purpose: the backoff slows them, and a room with a screen reader hears that the box is still being tried (#5254). The spinner is a compositor
  `rotate`, a static arc under reduced motion.
- **Back online:** the window's `online` dials at once. T-16 leaves (and Connected again shows) once the hello is
  answered, the snapshot or core's "nothing missed", not when the socket opens: `link.catchingUp` holds the outage
  until then, so the room's screen never paints stale (§5, #4954).
- **Hidden (TV-43, §12):** a drop while the page is hidden arms no retry; showing the page dials at once (#4954).
- **A dial that hangs** (a box gone from the LAN) is dropped after `DIAL_TIMEOUT_MS`, 5 s, every time, so a cycle stays
  the 8 s backoff plus 5 s at most (#5269 ruling a).
- **Reload while offline (DL-TV-22):** a Reload sent while the screen's socket has been silent past one ping and a
  half (the server drops it only at 6 s) goes to that socket and is queued for its next connect too; the page skips a
  reload it already did (`reloadFor`, by the order's id), so it reloads once (#5268).
- **Fixtures:** a fixture build's `?offline=1` holds the link offline from the start, so T-16, and T-04's
  "Reconnecting...", load by URL after the 3 s (#5270).
- The "Connected again" band on return is T-06's (`TvApp.svelte`), shown only when T-16 was up (#4954 ruling 2): a
  mid-song outage the stage rode out gets none. shortcut: TVS-42's 10-minute
  heap hold waits for the heap harness.
- Testing note: `tvBudget`'s CDP session, once detached, clears Chromium's offline emulation, so a spec samples the
  budget after its other offline checks.

### T-15 Copy: shut out (ENC-TVC-615)

`src/lib/tv/screens/T15ShutOut.svelte` on `/tv` whenever this screen's `screen.status` is `removed` or
`too-many` (D-28), whatever the room's scene. Hands off: the fix is on a phone, Room › Screens (R4C-18).

- **Layout:** one centred column: the screen icon (secondary; the warn colour for too many), the hero and the body
  (at most 44ch, its lines balanced so no word sits alone). No button, QR, corner, host chip or notice; nothing moves and nothing takes focus.
- **Removed:** "This screen was taken out" over "{a} took it out. Let it back in from a phone: Room > Screens.",
  `{a}` the first name of `screen.removedBy`, never "the host"
  (R4C-15), isolated in a `<bdi>`. The TV snapshot names that person whatever else it shows (`tv-snapshot.ts`), so the
  name is always there. Let back in (`status: 'ok'`), the page shows its role's screen.
- **Too many:** the server's `screen.limit`: "Too many screens are open" over "Limit: {n}. Close one from a phone…". The client lets that socket go once told and
  asks again every 8 s (`FULL_RETRY_MS`), staying `full`, which `TvApp` does not count as offline, so the screen
  stays T-15 and never becomes T-16. Once a slot frees, the next ask is let in and the screen leaves T-15 by itself,
  as its copy says (#2755).
- **Fixtures:** the `screen=removed|too-many` override, taken out by the host, else Sam (E2E.md "Fixture moments").

### T-05 Song being made (ENC-TVL-605)

`src/lib/tv/screens/T05Making.svelte` on `/tv` for scene `making`: with nothing on stage, the first turn in
line while its song is being made, or for 3 s after it failed (SERVER.md, D-47 `making`). Its words are
`screens/making.ts`, pure, read off the scene's `TvMaking`.

- **Layout:** one centred column: the singer's lit chip (both singers for a duet), "Getting the song ready", the
  song line in one line with "…", the steps 480 px wide, and the footer. The corner QR is top-right, and the host
  chip has a row of its own below the column, so the two never meet.
- **Steps:** the shared `steps/TvSteps` (SHARED §3): each row is an icon and a word (Done, Working, Next, Didn't
  work), in job order, keyed by job. A step changing state swaps a class with no animation, and the panel's `contain:
  layout paint` repaints only that row. A step is failed when its job failed, whichever job failed last
  (`makingSteps`, #5006); after it nothing is listed, and the hero and footer say the singer keeps their spot. The chip names
  the singer, so the hero and footer don't (#4830). When the 3 s hold ends the server raises T-06's Couldn't play for
  the turn's singer (`fail.tv`, `holdEnds` in `ws/room-tv.ts`, #5005), and the turn is the line's "Picking another
  song".
- **Footer:** "About 7 minutes" from `readyMin`, the song's own wait that its singer's phone reads too (#5160), then
  ". If longer, {who} goes first" for the next turn by someone else that can go (not picking or on hold, #5005). With
  no figure (the box can't tell), no number. Once `overdue`, no estimate: the next turn's line, or with none the
  phone's "Taking longer than usual." (never both, "longer" twice). Two lines, then "…"; each name a `<bdi>` (TVS-12).
  Spec: `probe/tv-making-overdue`. A live room notice takes its place.
- **Fit (TVS-14):** the column's gaps and the steps' padding are frame boxes, and the footer (the wait line) stays. Where a column is still too tall, `fitCol` drops the footer, then the
  song line; the chip, the hero and the steps stay.
  Where the shown lines of the hero still run under the corner, "Join" folds and the room code stays with the plate
  (`fitCorner`'s `keepCode`, #4566): guests without a camera join by the code.
- **Motion:** the Working pill's spinner is the only loop, a CSS `rotate`, still under reduced motion. Nothing
  schedules frames and nothing is focusable.
- **Fixtures:** `?state=T-05` makes the song on stage at any moment still being made (stems working), and
  `T-05/error` has its vocals step failed, so both run at every crowd (`TV_SCREENS`).

### T-10 Featured crate (ENC-TVL-610)

`src/lib/tv/screens/T10Featured.svelte` on `/tv` for scene `featured`, the server's 10 s card between songs
when a crate becomes featured (D-09), by hand or by its phase starting; a phase crate that takes over from an
unfeatured or deleted hand pick gets no card (#4954). A second crate featured while the card is up restarts it for the
new one, still behind a phase card waiting (`server/tv/holds.ts`, #5023). The snapshot's `people` always carries the kicker's one name (#4951). It shows `featuredCrate` as the server sends it: at most 3 songs, each ready and
not sung tonight; a crate with none ready is not sent, so the card never shows (`server/tv/featured.ts`).

- **Layout:** the left column (616 at 960 × 540): the kicker ("Picked by Alex"; who featured it, else
  the maker, else "Tonight's crate"; one line, a long name cut with "…", #4567), the crate's name (96 px, orange,
  `NeonWord lines={2}` so it clamps at 2 lines inside its halo), 3 `IdeaCard variant="row"` rows (56 tall, the flame in the song's colour; no Ready tag, as every row is ready; the
  title and then " - {artist}" in what it leaves, each cut with "…", the artist left out under 3 em) and
  the footer, whose place a live room notice takes. The right column (a 200 px frame box): the QR plate at 160, "Join
  at …" and the code. The host chip bottom-right. Nothing takes focus.
- **Fit:** once per change on `frame.ts`, a name its 2 lines can't hold steps down 5% at
  a time, to 80 % at most, then the column drops the footer first, then songs from the end, one always kept. The
  kicker never shrinks (#4749), so its line is never squeezed under the name.
  While a live room notice holds the footer's place, songs go first and the notice last (TVS-17). The first fit runs
  in the mount's own task, so a long name's column is already folded in the first frame (#3084: fitted a frame later,
  or from a ResizeObserver's first report, the centred column painted overflowing and then re-centred). A song row
  that replaces its held box mounts with the box's fold (`songsShown`).
- **Motion:** the name's halo hums (the screen's one loop, opacity on `::before`); under reduced motion it is still.
  The name paints over its neighbours, so only the hum and the word over it are promoted (2 layers).
- **Arrival (#3067):** the song rows mount one task after the first frame (`tv/first-paint.svelte.ts`), into empty
  boxes of the row's own size (`.hold`), so the arrival is two short tasks at 6× and nothing moves (CLS 0, checked in
  `T-10.spec.ts`).
- **Fixtures:** `T-10`, `T-10/long` (E2E.md "Fixture moments").
- shortcut: with `glow-flicker` on (ENC-TVX-102) the sign's halo flickers once as the screen arrives, over its hum; the
  halo is unpainted until the glow atlas (ENC-TVF-012), so the flicker runs but can't be seen until then.

### T-13 Up next board (ENC-TVC-613)

`screens/T13Board.svelte` mounts for any screen whose `screen.role` is `board`, whatever the room's scene
(`screenOf`). `screens/board.ts` holds the rules, unit-tested.

- **Layout:** the copy chip ("Kitchen", or "Board" for an unnamed screen: the Up next card says what it is), then two 421 px
  columns: the now card over the join row (the `tv-mid` QR, "Join at", the code), and the Up next card: T-02's
  `LineCard` with the first 5 turns and md chips (each turn's `song`, On hold, "Picking another song"), "Nobody
  yet." for an empty line, and T-02's box line under it. Rows are `contain: layout paint`.
- **Now card:** "Now singing", the lit chip (both for a duet), the title in 2 lines then "...", the artist, and the
  progress fill, in the Ring in the singer's colour (a duet's lead's, as the chip's; static, so no frame user, #5405).
  The mic-free card has no Ring. Nobody on stage, or a song the snapshot doesn't carry, is the mic-free card instead.
- **Progress fill:** one WAAPI `scaleX` from the copy clock's place to the end: T-14's `followClock`, so the main
  TV's relayed `tv:clock` over the room's playhead (#2863). It is made again only when `now` changes (pause, resume,
  seek, a new song) or the clock jumps past 100 ms or starts or ends its hold, which one `onFrame({ fps: 1 })` check
  reads (§12.1a's one rAF user, #5271 nit 40); paused unless the playhead runs (`playheadRuns`: playing or an
  instrumental, nit 41) and the clock isn't holding. No per-frame writes (TVS-25b).
- **Fit (TVS-14):** where it runs short, the left column drops the artist, then the "Join at" line; the title, the QR
  and the code stay. The right column folds rows from the bottom into "+ n more", one row kept; "+ n more" shows only when rows fold,
  never for turns past the 5 (#4954 ruling 3). It refits when the rows' turns, songs, partners or tags change, not on
  every snapshot (#5024).
- **Never shown here:** notices, the band, the host chip; nothing takes focus.
- **Fixtures:** `role=board` makes the fixture's screen the board, named "Kitchen" (`fixture-tv.ts`); `drift=` as T-14.

### T-14 Copy: Words only (ENC-TVC-614)

`src/lib/tv/screens/T14Words.svelte` on `/tv` whenever this screen's role is `words`, whatever the scene: a
second screen with just the lyrics, e.g. a tablet facing the singer.

- **Layout:** the "Words only" copy chip at the safe frame's top, then T-04's turn and engine (`T04Stage
variant="words"`, LyricStage's own variant): three centred lines, prev, current at 48, next, with T-04's duet labels
  and no far-ahead line. No bands, cheers, notices, host chip or QR; nothing takes focus.
- **States:** instrumental and no lyrics as T-04; paused holds the lines (no band on copies). Between songs, "Up next"
  and the next singer's names, else "The mic is free".
- **Muted:** it never makes an AudioContext (`TvApp` makes one only on the main screen).
- **The copy clock** (`src/lib/tv/stage/followClock.ts`, D-21): the seated TV's `tv:telemetry` comes back to this
  screen as `tv:clock` ([the relay](SERVER.md#the-tv-clock-relay)), timed on core's monotonic clock (`serverClock.core`,
  from each `tv:pong`'s `serverAt`). The words follow it over the room's playhead, jumping when they are more than
  100 ms off and staying put under that (no audio to trim); a new jump re-anchors the wipes. With no clock for 5 s
  (the main TV went) the line holds and the drift is unknown.
- **Catching up...:** at the top right, beside the copy chip, while the room's playhead and the TV's
  clock stay more than 300 ms apart: on after 800 ms over, off after 600 ms under (shorter than §4's "1 s", so §11's
  1.2 s and 1 s budgets hold with a relayed frame and a check on top), gone at once when the drift is unknown. One
  read-only fps-10 check drives both, and writes only the chip's state.
- **Fixtures:** `role=words` at any moment (`fixture-tv.ts`); `drift=<ms>` (client-only) stands in for a main TV that
  far behind the room, since a fixture turn is never the room's current entry and so is never relayed.
- **Drift report (#5267):** while it follows the clock, the copy sends `tv:drift { ms }` at most every 2 s, the same
  drift its chip reads, so Room › Screens can show "Out of sync".

### T-12 Finale (ENC-TVR-612)

`src/lib/tv/screens/T12Finale.svelte` on `/tv` for scene `finale`, from End the night (D-23). Its cards are
the server's `scenePayload.cards` (only cards with something true to say, R4C-14: the cards drop 0 counts, so no Songs sung or
Cheers tonight card at 0, kept against the spec's "always" by #4954's ruling), each drawn from the recap's own
`RecapSong` and names (`screens/finale.ts`, pure, and `recap/FinaleCard.svelte`: T-11's `RecapCard` is the three-card
grid's, and the reel's card is centred, wider and has three more kinds; it takes T-11's type, a sign-face title and a
black stat at .9, #4954).

- **Layout:** "What a night" (48), one card at a time (595 wide, centred, opaque, `contain: layout paint`), then the
  pips and "2 of 6", whose place a live room notice takes. No corner QR and no host chip.
- **Cards:** Songs sung (the stat, "by 7 singers, 8 people here"), Loudest moment (the song, its singer's chip, "7
  people cheered"), Best duet (the most cheered; both chips), First time on the mic (the chips that fit, then "+ n
  more"), Cheers tonight, Thanks for singing. Pink ring on the songs and thanks cards, the cheer colour on the loudest,
  the late colour on the duet. Someone who opted out is counted and never named: the server leaves them out of the
  recap, and a card draws only the people the snapshot names. Leaving is not opting out: the snapshot names
  tonight's singers whose phone has gone too (`TvFacts.named`, #5356), and First time on the mic with nobody it can
  name is dropped from `cards`, never drawn empty. `recapOf()` drops opted-out duets (a duet with an
  opted-out singer) altogether, so Best duet never shows a song without its names (kept against the spec, #4954).
  Thanks for singing says "Private guests aren't named."
  only on a night that had one (`privateCount`, #4830).
- **Timing (TV-44):** card k shows from `reelStartedAt + k × reelCardMs` (5 s), held on the last; `reelStartedAt` is
  the night's `ended.at`, read on core's clock (`serverClock`), so a reload or a second TV shows the same card. A song
  with under 30 s left plays out after End now (D-23): the stage (T-04) stays up until it ends, and the reel starts
  then, the later of `ended.at` and that song's end (#5355). One timeout per card, no rAF.
- **Sound:** the finale plays none, so a browser TV whose sound is blocked shows the reel, never T-07 (#5361).
- **Motion:** the incoming card fades in over 420 ms (`sheet`) over the outgoing one, which goes after; reduced motion
  swaps. Nothing runs between changes.
- **Fixtures:** `T-12`, `T-12/end`, `T-12/private`, and `card=k` (E2E.md "Fixture moments").
- shortcut: the title's halo is unpainted until the glow atlas (ENC-TVF-012), and `NeonWord` keeps lyric-size words
  without a text glow (TV-70), so the title and "Thanks for singing" are plain until then.

### T-07 Tap for sound (ENC-TVS-607)

The TV's browser needs one press before it can play sound. `TvApp` resumes the page's one AudioContext
(`audioClock`, the one T-08's tone plays through) once the screen's role is `main` (a muted copy, T-13 or T-14,
never makes one); `watchSound` (`src/lib/tv/sound.ts`) calls the page's sound `blocked` when the
context is still suspended a second later, and `ok` the moment it runs. The same check runs again each time the
page is shown (TV-43 resumes the context then), so a resume refused after a hide brings T-07 back; none runs while the
page is hidden, since a hide between songs suspends the context on purpose. A context suspended while the page stays
shown is checked again the same way (§12). A test tone that couldn't start (T-08) marks the page's sound blocked too,
so the press that clears T-07 says `blocked: false` (#4950). `screenOf` then puts T-07 over whatever the
scene is, on the main screen only (copies are muted). The TV reports it as `tv:audio { blocked }` on each change and
again on each connect, so the server's scene becomes `tap-for-sound` (a mirror, D-47) and Ready for tonight's `sound`
check says so.

- **The screen** (`screens/T07TapForSound.svelte`): icon, "Sound is off" (#4657), one line, and the TV's one control, Turn on
  sound, 480 × 56, focused on mount so OK works with no arrow first. No hover, no shadow, no transition; the ring is
  the scene's `:focus-visible` rule.
- **The press:** the button, OK, or a click anywhere on the page runs `unlock`: it resumes the context inside the
  gesture and plays 50 ms of silence through it (TV-35). If the context runs, T-07 leaves at once, before the server
  clears its flag and even offline (`screenOf` shows the intro, the stage or the room until the next snapshot, #5263;
  a song still in its intro is T-03's, counting to its `introUntil`, and the stage never plays one, #5352), and focus falls to
  `body` (`focus.ts`); a WebView that still refuses leaves it up with the button focused for another press.
- **Motion:** the screen flickers on (`flicker-tv`), on the scenes' stepped curve (`TvApp`'s global
  `tv-flicker-on`, #4954); reduced motion swaps it in. Nothing else moves, and it schedules
  no frames.
- **Fixture:** on a fixtures build, `/tv?at=doors&state=T-07` holds the page's sound blocked until a press
  that lets it run; the room is unchanged. Specs: `tests/playwright/specs/tv/T-07.spec.ts` (its real-path test uses
  `world/autoplay.ts`'s in-page policy, with no hold), `tv-perf/T-07.perf.ts`.
- **Other screens' specs:** in the pinned image the context resumes on load only when a Playwright CDP call granted
  the frame activation first (`docs/E2E.md#autoplay`), so a new-TV spec now and then sees T-07. `openTvRoom` installs
  `soundOn` (`world/tv-room.ts`), which reads the context as `running`, unless `sound: 'as-is'`; a spec that opens the
  page itself adds it with `addInitScript`.
- T-07 comes and goes at once: the shared scene change (T-06, "Scene changes") skips it, as it flickers on itself.

### T-03 Singer intro (ENC-TVS-603)

`src/lib/tv/screens/T03Intro.svelte` on `/tv` for scene `intro`: a song in its countdown, while the singer's
phone shows You're up (SERVER.md "The intro"). Its words are `screens/intro.ts`, pure.

- **Layout:** one centred column, 12.8 apart: the singer's 104 dot in a 3 px ring of their colour (two 68 dots for
  a duet, none for a room song), "Now singing" or "Singing together", the 96 px sign in the singer's colour, the song
  line (2 lines then "…"), the count pill, and the Then row. A duet's sign breaks to "{a} &" / "{b}" only when one line
  doesn't fit. The corner QR is top-right; the last song's plate sits above the column.
- **Then (R4C-19):** the line after this turn, minus every turn with someone from the stage in it, 3 chips at most,
  as many as fit, then "+ n more" (with the server's `line.more`). The label and the host chip, last, never shrink. A
  live room notice takes the row. A room song shows the people here instead (the 7 newest, newest first, fitted,
  #5003); the last song has no Then row.
- **Count:** "Starting in 5" … "Starting in 1", then "Here we go", from `ceil((introEndsAt - now) / 1000)` on core's
  clock (`serverClock`, #2771: `tv:ping` / `tv:pong`, the page's own clock until the first pong), re-read when its
  offset moves. One `tvClock` deadline steps it at each whole second: no frames, no animation, and a socket stall
  doesn't hold it. A pause in the intro ends it, so the TV shows T-04 paused (SERVER.md "The intro", #4641; kept
  against the spec's held count, #5006 ruling 1).
- **The music is the countdown (DL-OWN-22, TV-78):** when the song's first sung line is 3 s in or more (`now`'s
  `firstLineSec`, the lyric doc's first timed line plus the song's offset), the count is on (`autoStartSec` > 0) and
  nothing holds the intro (a partner not ready, the night ending), the server starts the song at the intro's start
  and the scene stays `intro` until 2 s before that line (`introEndsAt`, `leadInEndsAt` in `player.ts`). T-03 then
  shows no count pill and plays the song itself on the page's one player (`pageAudio`), and T-04 takes over at
  `introEndsAt` on the same clock and the same AudioContext, with no new playback and no power-down gap (TvApp's
  `instant`). A Start sent then is stale. The lead-in is the server's memory only: a restart in it plays on as a song.
  The first line's time is read once per song, as the turn nears the stage (`warmLeadIn`, `lead-in.ts`).
- **Calling (§5, DL-BLD-315, #5161):** while `now.calling` is set (the singer is called, SERVER.md "The intro"),
  the kicker reads "Calling" (`tv.t03.calling`) in place of "Now singing" or "Singing together", and the dot (both on a
  duet) dims to `opacity` 0.4 with its ring (`.ring.away`). Nothing else changes, the count included; no icon, no
  notice, no animation, so when a phone shows Start the kicker and dot are back in the same update (T-03-AT-12).
- **Fit (TVS-14):** `fitCol` drops the Then row, then the dots; the kicker, sign, song and count stay.
- **Fixtures:** `T-03` puts the first turn in line on stage in its 5 s intro, `T-03/duet` a duet (Bartholomew &
  Anne-Marie at a crowd moment, else Priya & Mina), `T-03/room` a room song, `T-03/last` Sam's as the night's last,
  `T-03/lead-in` a song whose first line is 8 s in, playing (T-04 at 6 s), `T-03/calling` the first turn called. The
  phone's is `youre-up-leadin`.
- **Handoff silence** (`specs/tv-perf/handoff.perf.ts`, 04 §9): T-02 → T-03 → T-04 over a lead-in, from T-03's first
  frame to the first frame the stage's analyser is above −50 dBFS; target median at most 1.5 s, report-only.
- **Ahead of T-04:** a task after the first frame, T-03 reads the stage's lyrics (`readAhead`) and warms its templates
  (`warmStage`), which T-04 takes for the same turn and song.
- **Then row with nobody after:** with a host, the row is the host chip alone, with no "Then"; with neither, no row.
- shortcut: `glow-flicker`'s spill flicker waits for the glow atlas (ENC-TVF-012). With the extra on, only the ring
  flickers as the screen arrives: its 3 px edge is its own layer (`::before`), so the dot inside stays lit (#5006).

### The chorus

Proposal 38: when the chorus comes round, the TV tells the room it's their turn. Nothing is stored; the TV finds the
chorus in the words it already has (`chorusLines`, `src/lib/tv/lyrics.ts`), so it reaches every song at once with no
worker change.

- **Which lines.** Each line is matched by its words alone: lowercase, letters and digits, an apostrophe joining,
  ad-libs in brackets dropped unless the line is only one. A line with no words (a music note) breaks a run. The
  chorus is the repeated run of 2+ lines that scores most as lines times non-overlapping times sung, the later one
  on a tie. Only that run is marked (a hook is not marked as well), and nothing when it covers over 60% of the
  song (a chant). When the run's first line is also sung elsewhere right after the same line as here, it ends a
  passage that repeats on its own (a verse's last line) and is dropped.
- **Known reading.** A build that always leads into the chorus repeats with it, so it is marked with it: Fly Away's
  "Don't you be afraid" through "A thousand views". A chorus whose words change each time is found only from the
  runs that did repeat. Audio sections (the proposal's option A2) are the upgrade if that misses often.
  `tests/unit/lib/tv/chorus.test.ts` holds the three benchmark songs' truth sheets and the false-positive shapes.
- **On the TV.** shortcut: the T-04 stage draws no chorus treatment yet. The old TV's gold rows and "Chorus" cue went
  with it at the switch (ENC-TVC-090); the finder stays for the stage to read. The room's `tvChorus` switch went
  with them (#3563): a treatment that comes back brings its own setting. If it does, ship it off: the chorus is found
  in the words of every song, a solo included, so a third to a half of a solo's lines went gold (Chosen 38%, Fly
  Away 53%, Mayday 35%).

The old TV's probe for it went with the old TV (#3170); the stage's treatment brings its own.

### The pitch-shift worklet

The TV's song player (`src/lib/tv/stage/stageAudio.ts`) builds its own graph and takes from
`src/lib/tv/pitch-shift.ts` the worklet's source (`PITCH_WORKLET_SOURCE`), its load bound
(`WORKLET_LOAD_MS`, 10 s, #1293), the key's settle (`SHIFT_SETTLE_MS`) and the shifter's delay (`shifterDelaySec`). shortcut: `PitchShiftGraph`, the old player's graph, is left in that file only
for two probe specs, and goes with their port (ENC-TVC-090).

Inside the worklet there is ONE read pointer, ONE write head and ONE grain schedule for all channels, and
ONE alignment offset, searched on the channels' SUM (a mono history ring and accumulator kept beside the
per-channel ones). Per-channel offsets would drift the channels apart by up to ±256 samples. The search
is most of a grain's cost on a low-end TV box (#2546), so it reads every 4th sample of its 200-sample
window, at a coarse stride of 8; `tests/unit/lib/tv/pitch-shift-search.test.ts` pins it to the offset an
exhaustive per-channel search picks. A shorter window is cheaper but picks markedly worse offsets.
The read pointer advances one hop a grain from where it was, not from the grain's chosen offset: absorbing
the offsets drifted it out of its band and it hard re-anchored by up to a grain, tens of times a second at
negative keys (#2546). The song is the same `SHIFTER_DELAY` (1800 samples, 37.5 ms at 48 kHz) late at every
key (#4274): key 0 plays the input that late, bit-exact, and each key's read lag adds to its own delay up to it,
so a key change neither repeats nor skips any of the song. Into and out of key 0 the two cross over 256
samples; going out, the grains run on through it and then drop their tails, so the next key starts clean. The
player posts the key through `keySender` (`stageAudio.ts`): the first change at once, a burst after it as one
change `SHIFT_SETTLE_MS` (100 ms) later, key 0 at once. With a worklet in the path the clock is also
`shifterDelaySec` behind, so the lyrics follow what the room hears; `pitch-shift-splice.test.ts` measures it.
Per-channel state holds content only — the history ring and the output accumulator — because sharing those
is cross-talk. The analysis hop EQUALS the synthesis hop; the pitch change lives entirely in the intra-grain
stride, and scaling the hop too makes the read pointer diverge without bound.

A song may arrive already in its key (#4514, docs/SERVER.md "Keys made ahead"): `now.audio.bakedKey` names the key
its files were made in, and the player posts only `keyShift - bakedKey` (`liveShiftOf`). A turn kept at its preset
key plays through the bypass, so the audio thread does no shifting at all (#2546); a change on stage shifts from the
made key, by no more than the shifter's ±7.

#### Output latency on TV boxes

The TV's one AudioContext (`src/lib/tv/clock.ts`) takes its options from
`src/lib/tv/audio-latency.ts` (#1768). Low-end Google TV and Fire TV boxes often get no fast audio path, and
the default `'interactive'` hint then sizes the WebAudio buffer below one hardware period (1920 frames against a
2048-frame period on an onn. 4K), so it underruns on nearly every cycle: a constant, even stutter. So:

- `/tv?shell=android`, or any Android WebView (`; wv)` in the user agent), asks for `latencyHint: 'playback'`.
  Since TV-32 every other browser asks for it too (`latencyHintNow`, `src/lib/tv/clock.ts`).
- `?audioLatency=` overrides it on any browser, for tuning a box without a rebuild: `interactive`, `balanced`,
  `playback`, or seconds in (0, 1], e.g. `/tv?shell=android&audioLatency=0.15`. Anything else is ignored.
  On a shell, load the URL from remote DevTools (`chrome://inspect`).
- A routed graph plays BEHIND the element's `currentTime` by `baseLatency + outputLatency` (a missing value
  counts as 0; Safari has no `outputLatency`). The song clock reads that heard position (`outputDelaySec`), so the
  lyrics, the progress and the visualizer follow what the room hears. A ±key change is heard that much later.

To check a box: `adb shell dumpsys media.audio_flinger` twice, ~20 s apart, during a song. The active track's
`Underruns` must not grow, and its `FrmCnt` should be at least the output thread's HAL period.

### Wake lock and the restart rule

`keepScreenAwake()` (`src/lib/tv/wake-lock.ts`) takes the lock and returns the teardown that releases it; the
audio clock (`src/lib/tv/clock.ts`) holds it while a song plays and lets it go on hide.
`navigator.wakeLock` is SECURE-CONTEXT ONLY, so on a plain-HTTP LAN room it is `undefined` and the
feature-detect makes the whole thing inert. The platform DROPS the lock whenever the document hides and
never restores it, so it must be re-acquired on `visibilitychange` or it works once and quietly stops. A
request in flight leaves the sentinel null, so a `visibilitychange` arriving mid-flight needs its own guard
or it issues a second request and leaks the first held lock past the song's end — and a sentinel that
resolves AFTER the teardown has to be released on arrival rather than stored.
`tests/unit/lib/tv/wake-lock.test.ts` pins all of it, behaviourally.

`seekPlan` (`src/lib/tv/playhead-sync.ts`) admits a target of exactly 0 as a rewind when the master is past the alignment tolerance,
because `restart` writes the integer literal 0 while the song plays on and would otherwise read as
sub-threshold telemetry. The equality is load-bearing: a future writer COMPUTING a near-zero restart
target falls outside the clause and needs its own reason to seek.

### A copy on the TV's clock

A copy shows the words, never plays the song, and follows the TV's clock as core relays it (`tv:clock`,
`docs/SERVER.md#the-tv-clock-relay`). The rules are in `src/lib/tv/copy-clock.ts`; how T-14 reads them is
[T-14 Copy: Words only](#t-14-copy-words-only-enc-tvc-614).

1. **Offset to core.** The page sends a short burst of `tv:ping`s on connect and then one every 30 s
   (`server-clock.svelte.ts`). It keeps the minimum-RTT sample of the last 8 (NTP's rule): offset =
   `serverAt - (t0 + rtt / 2)`.
2. **Target.** The TV is at `positionSec + (now + offset - serverAt)`, re-read on each `tv:clock` frame.

### The room's screens and people, from the room's side

The old `/settings/screens` and `/settings/people` pages went with the Room settings switch (ENC-ROOM-090, #2821):
C-08 Screens (`/room/screens`) and C-10 People / C-11 Person (`/room/people`) are the pages now. The probes that
drove the old pages now drive the routes, and check the screens and the room: `p34-screens.spec.ts` (the API,
Make this the TV between songs only, a removed screen and its Undo, the cookieless cap, a script minting cookies, and
C-08's cold load holding still), `p34-words.spec.ts` (Words only) and `p34-board.spec.ts` (Up next), both set from
C-08's sheet, and `people-remove.spec.ts` (a removal's turns and name, Undo, the phone let go, the `people` lock).

A copy's **Words only** and **Up next** roles are T-14 and T-13 (see their sections above).

### A song that won't play

ONE rule, in `src/lib/tv/stall-watchdog.ts`, run by the song player (`stage/stageAudio.ts`): **the song isn't
moving.** A media error fails it at once. Otherwise, while the room plays this turn, a playhead that has not moved
for 1 s shows Catching up, at `STALL_RETRY_MS` (4 s) the source is reloaded once, and still not moving at
`STALL_FAIL_MS` (8 s) the song has failed: the player sends `tv:telemetry` `failed` (never `ended`, which would mark
the turn sung) and the room moves on. Both the media error and the 8 s count only while the TV can reach core
(`navigator.onLine` and the socket `online`, the player's `linkUp`): with the link down the song holds under Catching
up and nothing is sent (#4629). When the socket opens again, or the browser's `online` fires, a song stopped since is
loaded again at the room's playhead and watched afresh (`relinked`). A `failed` still unsent for the song on stage is
dropped first, since a lost route can read as online until the socket's liveness trips; a song that truly can't play
fails again after a full watch. Timeouts only, nothing per frame. A TV whose sound the browser blocked is T-07's,
not a failed song.

**The failed singer's phone, and only theirs, says so**, on `/turn`'s G-25 Song didn't play (ENC-TURN-090; the old
`SongDidntPlay` sheet, `$lib/song-didnt-play` and the held /queue row are deleted); other phones see nothing.

### Ready for tonight, from the room's side

The old `/settings/ready` page and its legacy-adapter rows went with the Room settings switch (ENC-ROOM-090, #2821):
the checks are H-04's rows on `/room` (C-01). `probe/ready-for-tonight.spec.ts` drives D-13's check routes and reads
their answers: nothing running, a maker that can't download from YouTube (the admin reads the worker's own words), a
TV whose sound is locked (the test sound's tap hint on the TV, then heard), a lyrics check that never answers, and a
guest's copy without details.

- **The test sound** opens the TV's T-08 Test screen, which plays the tone (`$lib/tv/tone.ts`) through the page's
  one AudioContext.

### Show the night

Anyone joined taps **Show the night** in the C-01 hub's Tonight's moments. It is offered only
when nothing is playing or queued (else "Between songs only", or "After the first song"), and the server checks that again (docs/SERVER.md#tonight). The TV shows T-11 So
far for the scene's `soFarMs` (see [T-11 So far](#t-11-so-far-enc-tvr-611)). The phone toasts "On the TV now", or
"Couldn't show it · Try again" on a refusal.

### An unroutable join address

**An unroutable join address is the host's to fix** (redesign T6, P09). The host is told by D-13's "Phones can join",
which reads not ready for a loopback, unspecified (0.0.0.0, ::) or single-label address (`isUnreachableJoinOrigin` in
`server/loopback.ts`), and A-14's reach checks tell the admin. The one exception is a box whose only address is
loopback (#5273): a QR there goes nowhere, so `TvSnapshot.room`'s `qrSvg`, `joinUrl` and `address` are `null`. The plate keeps
its frame with the loading icon alone, no word (TVS-52, DL-BLD-170), and the room code shows once, beside it; T-01 drops
its "go to" line and its hero
reads "Almost ready"; the stage's lyric join keeps its code with no QR. `tv-stage-words` holds that no TV screen
otherwise talks about the address; `probe/loopback-tv.spec.ts` holds the exception.

### Up for grabs

Proposal 42. Songs the box has already made, offered when nobody's queued. Which songs, and when the sync carries
them, is docs/SERVER.md#up-for-grabs. On the TV, T-02's lobby rotates them (see
[T-02](#t-02-lobby--between-songs-enc-tvl-602)).

- **On the phone, the line's empty state (`PartyLine`) lists up to 3 of them** under "Up for grabs" (#1535): the
  title and artist, and a + that adds it as your turn, so rotation, the per-singer cap and On deck apply as for any
  add. With none, it says "No one in line yet." The room store keeps `upForGrabs` from each `queue:sync`. The sync carries the songs whenever nothing is queued; the playing song is an entry, so it is
  never offered, and the stage still draws no row.

### Behind the lyrics

D-44's three `tvBehind` choices are C-05's (`/room/tv/behind`) since the old `/settings/behind` went with #2821. The
TV draws them by `src/lib/tv/behind.ts`. The colour, Darken and Shape controls went with their columns (D-44).

### Reading a lyrics artifact

`src/lib/tv/lyrics.ts` treats model output as UNTRUSTED: every accessor is defensive, and a missing or NaN
bound reads as "not yet sung" rather than throwing. Whisper returns VAD/decoder SEGMENTS of up to ~30s
rather than lyric lines, and after forced alignment every word has timings, so the PAUSES are where lines
break. That resegmentation lives in the DISPLAY layer rather than the worker, so it fixes artifacts already
on disk with no re-process.

Two refusals in it are load-bearing. It only splits a line that is ALREADY too long, because applied
unconditionally a pause splits on any held note and turns a correct short line into two rows that flash
past. And it REFUSES to split at all when the timed words do not cover the line's text (`COVERAGE_MIN`),
because `normalize_lyrics` drops un-timed words and rebuilding from `words` would silently DELETE lyrics
from the screen — one badly-wrapped line beats a line with words missing. An orphan merges into whichever
neighbour it is closer to IN TIME, because both directions occur in real lyrics and always appending
backwards produces "I want to have control. I". A duet `part` is carried onto every row a source line splits
into, or a long duet line loses its colour. A word-timed line can carry `romanization` too (#1555); a split
keeps the whole line's reading on its first row only, because a reading per row would need one per word.
A word line may also carry `backing` (its bracketed groups as `{text, start, end, timing}`) and `voice` (the
sheet's own singer tag). Nothing here reads them yet, so `parseLyricsDoc` drops them and the phone and TV show
the document they always did. The bracketed words are still in the line's `words`. Drawing backing as its own
row is #5819 phase 3, and goes through design review first (docs/arch/04-alignment.md §11.3).

**TWO LEADS, TWO JOBS, AND BOTH ARE APPLIED AT DISPLAY TIME** so the artifact stays a faithful record of
where the words are.

`LYRICS_LEAD_SEC` (`lib/tv/lyrics.ts`) is 0 and stays 0: it is the overlay's default when NO room settings
reach it, and the bench's TV port reads that constant, so every recorded `highlight` number measures the
artifact's own accuracy rather than a room's display compensation.

`DEFAULT_LYRICS_LEAD_MS` — the ROOM setting's default, which is what a real TV runs with — is **40 ms**
since W5 (PLAN-alignment-v3). ITU-R BT.1359's lip-sync tolerance is ASYMMETRIC (video late of audio is
noticed at about −45 ms, early at about +125 ms), a karaoke highlight has the same asymmetry — a word that
lights after it is sung reads as broken, one that lights a hair early reads as correct — and over the 5693
hand-timed word onsets of the bench corpus a +40 ms display lead moves the share inside that band from
**73.2% to 78.6%**, which is also the swept ARGMAX (5 ms steps, same peak on a claim-anchored document, on a
blind decode and on a jittered claim; the review's 66.0% → 75.0% is the same measurement on the pre-W4 clock
and the base bundle and still reproduces there — W4's clock and W5's bundle flip moved the distribution, not
the physics). **EXISTING ROOMS WERE BACKFILLED TO IT**, because a changed column default reaches none of them
— `setRoom` writes every column and `getRoom` returns the stored value, so nothing reads a default at runtime
— and the 5.4 points would otherwise have gone to rooms created after the upgrade only (a pre-release
migration did it once: the knob shipped at 0, so a stored 0 and the old default could not be told apart;
since the [migration reset](SERVER.md#schema-and-migrations) every database starts from the 40 ms default). It is a DISPLAY
compensation, not a timing correction: the worker's acoustic
`generate.ONSET_LEAD_SEC` (30 ms, re-fitted on the exact frame grid) did not move and must not, or the
published artifact lies to every consumer. The exact value is still owed a measurement of the TV's own
video latency (compositor + HDMI + panel processing, commonly 20–100 ms on a consumer TV outside game
mode), which eats into the same budget; `lyricsLeadMs` is the per-room knob until then.
