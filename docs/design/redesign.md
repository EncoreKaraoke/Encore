# Encore redesign: single-focus, modern, fast

The owner's brief: *"I want a single-focus UI that looks modern and is fast."* It should also be fun and easy to
understand, and fast comes first. Every judgement below is made against the UI tenets, T1–T7
([UI-TENETS.md](../UI-TENETS.md)). The owner picked **Spotlight** (§3). How the built screens work is in
[FRONTEND.md](../FRONTEND.md); this file is the spec they are measured against.

Contents: 0. Where it stands · 1. Screen inventory · 2. Design directions · 3. Recommendation · 4. Rollout plan.

---

## 0. Where it stands (main `98484cb9`, Nov 29)

Done before this table: the tokens and the Spotlight primitive, Sing, the dock, the On deck card, You're up and Didn't
play, join, the TV's Now singing band and singer pill, and Tonight. The table lists the rest; all ten have merged.

| Screen | What's missing | Issue | PR |
|---|---|---|---|
| TV lobby and attract | Done | #1427 | #1461, merged |
| TV notice: wouldn't play | Done | #1430 | #1458, merged |
| Library | Done | #1434 | #1457, merged |
| Phone header (every tab but Sing) | Done | #1428 | #1454, merged |
| Queue, Later rows and empty state | Done | #1429 | #1462, merged |
| Sing while on deck | Done | #1431 | #1456, merged |
| Settings section headings | Done | #1432 | #1452, merged |
| Song page | Done | #1433 | #1450, merged |
| Host page | Done | #1435 | #1451, merged |
| Stats | Done | #1436 | #1449, merged |

---

## 1. Screen inventory (main `91865dfe`, before the redesign)

**How it was captured.** One scripted party on a scratch checkout: Theo, Ana and Maya join, and the fake worker makes
three songs. Maya sings. Theo's file is served as a 404, so the "didn't play" path runs. Then Ana gets her turn. Phone
frames are at **390×844** and **320×568**, the tenets' smallest phone, so the fold is honest. TV frames are at
**1920×1080**. The capture spec and its frames are not committed.

**Caveats.**
- The capture host has no Inter or Apple fonts, so the system stack fell back to DejaVu Sans. Layout and proportions
  match a real phone; the letterforms don't.
- The Sing results include live YouTube hits, because the resolver reached the network.
- Proposals 21 (one search box), 22 and 23 were approved but not merged at the time. So the Music menu was still on
  Sing, and the TV still named the singer twice.

### Phone

| Screen | Its one job | What competes for attention | Tenets broken |
|---|---|---|---|
| Join: room code (`/` cold) | Type the six letters on the TV | Little competes: a wordmark, a sub-line and a two-dot pager. 600 px of empty space sits between the boxes and a dimmed Continue. | T4 (weak): the CTA sits at the bottom of the screen, far from the boxes it acts on |
| Join: name (`/?room=`) | Type a name, tap Start singing | A 220 px colour wheel with an explainer line, given more room than the name field. "Theo and Ana are here." is nice. | T4: at 320 the CTA cuts the wheel and hides its label. T5 (principle 5): the colour is pre-picked, yet the wheel asks for attention |
| Sing: empty | Search for a song | The **Music** menu (P21 removes it). A hero "What do you want to sing?", a sub-line, and a second "Search for a song" button that does the same thing as the box: three ways to start one action. | T4 (one obvious next step, ≤25 words): two search affordances, ~22 words |
| Sing: results | Tap + on the song you want | The Music menu, uppercase section eyebrows, and a green "Karaoke ready" pill per row. Video thumbnails with a duration badge, view counts, keys ("A minor"). At 320 titles and artists are **ellipsised** ("TheFatRat · A mi…") and the pill wraps to two lines. | T4/G2: ellipsis at 320, too many facts per row. T2: the "Searching…" skeleton flashes for 12–74 ms |
| Queue: someone else singing | See where I am | The Now singing card is a full control panel: key ±, the Guide slider, range bars, C2/C6 and a details link. These are **someone else's** controls (P22 fixes who may use them). My own row is the 2nd row, set apart only by "You". | T4: my turn isn't the focus. T6 (phone variant): the room's controls crowd my view |
| Queue: I'm singing | Get my key and guide right | The card is right: it is the job. But the dock repeats the title, and there are four transport icons plus a cheer key. At 320 the dock title ellipsises ("Fly…"). | T4/G2: ellipsis |
| Queue: On deck | Get ready: preset key and guide, or Not yet | The previous singer's full control card sits **above** mine. At 320×568 the On deck card is **entirely below the fold**. | **T4/G1 fails**: the primary action isn't above the dock at 320 |
| Sing while on deck | (Still: pick a song) | Nothing on this tab says I'm next. You only find out from the Queue tab. | T5 (weak): one tab knows, another doesn't |
| You're up | Know it's my turn, get the mic | A small sheet over the Sing hero, with an OK button. "You're up" is 17 px, the weight of a toast, so the biggest moment on the phone reads like a notification. | T7: the delight moment is undersized. T4: an OK button with no job (P04 asked for a moment) |
| Your song didn't play | Try again or Pick another | Two equal grey buttons, so neither is primary. At 320 the sheet covers the hero, with "What do you" left showing. | T4: no single primary action (UI-DESIGN §4: one accent fill) |
| Your turn, Queue | Key and guide | Same as "I'm singing". A held "Didn't play" row shows a warning icon. | ok |
| Settings: the party | Host: turns and sound | Cards in cards ("Turns" > "Who sings next" > select). "Skip a quiet phone after · 1 hr 30 min" uses a slider for a time. | T4: jargon-adjacent copy. Host-only, lower priority |
| Settings: you | Change my name or colour | An "ONLY YOU SEE THIS" eyebrow on each card, under a subtitle that already says "Only you see this." | T4: the same fact three times |

**Phone-wide patterns.**
1. **Everything is a card in a card.** The bordered `--card` surface, an eyebrow, a title and a control stack repeat
   on every screen, so nothing reads as *the* thing. That is the core single-focus failure.
2. **The dock is three layers**: the strip (who, title, transport, cheer), the tab bar, and on Sing a menu above the
   box. That's ~140 px of chrome at 568 tall, a quarter of the screen.
3. **Eyebrows everywhere**: NOW SINGING, QUEUED, ON DECK, READY TO SING, NEEDS KARAOKE, ONLY YOU SEE THIS. Uppercase
   letterspaced labels add words and weight without adding a next step.
4. **The accent purple is spent on everything**: the + on every row, play/pause, focus rings, the slider thumb, the
   tab underline. Sing (one fill per row) and the dock break "one accent fill per screen" (UI-DESIGN §4).
5. **The type ladder tops out at 24 px** for reading (`--ph-text-2xl`), so no screen has a hero size for "You're up"
   or "On deck".

### TV

| Screen | Its one job | What competes | Tenets broken |
|---|---|---|---|
| Attract (empty room) | Get the first phone in | Two panes: a "KARAOKE / You know all the words." phrase against a QR, an address, a room code and a red operator warning ("Phones can't open this address"). Two headlines fight, and the code (purple, 90 px) out-shouts the QR. | T6: setup text on the stage (the warning is for the host, P09). T4: three join methods given equal weight |
| Lobby (people, no song) | Get someone to pick | Good bones: a centred column. But it says everything twice: "Waiting for someone to pick a song..." and "3 in the room - search on your phone and pick a song". The QR, address and code come next, then IN THE ROOM. | T6: one copy of each fact (V2) |
| Now singing card | Announce whose turn it is | The card names **Maya** at hero size and again in the lower third ("Maya / Fly Away"). The left accent bar and the scan-to-join block are also on screen. | **T6/V2: the singer is named twice** (P23) |
| Mid-song | Lyrics under the moving ball | Close to right: lyrics in the centre, Up next top right, the singer bottom left, the QR bottom right. Four corners and the centre all carry weight. The uppercase letterspaced "UP NEXT" and "SCAN TO JOIN" eyebrows are chrome. The progress bar is 5 px at the very bottom edge, inside overscan. | T6: the progress bar is outside the safe area. Otherwise mostly holds |
| Notice: won't play | Tell the room and move on | A red bar, a warning triangle, "SKIPPED", "Theo's song wouldn't play", "Up next - Ana - The Chosen", plus the join block: an alarm look for a non-event at a party. | T7 (tone): a party moment drawn as an error dialog |

**TV-wide patterns.** The TV is already the closest to single focus. Its problems are duplication (P23), chrome
eyebrows, and host and setup text on the stage. Its two headline sizes are good (lyric 91 px, the card name about
150 px); the redesign keeps its tokens and changes little.

---

## 2. Design directions

Each direction was built as five self-contained prototype screens: join, Sing, Queue (Theo on deck), your turn, and
the TV (the Now singing card, then the lyrics after it). They used no network, framework, fonts or images. The
prototypes are not committed. Spotlight's overview frames are, under [`redesign/`](redesign/).

**What all three share (the speed floor).**
- The system font stack only. One variable font was considered and rejected: 30–100 KB and a font swap buy nothing a
  guest would notice.
- The CSS paints first: no JS is needed to lay out any screen.
- No `backdrop-filter`. Main's `--chrome-blur` goes, since it is a compositing cost on every docked frame.
- No box-shadow elevation ladder: surfaces are flat fills.
- Sing rows show the song's own cover, a 44 px square reserved from the first frame (#1465, superseding "no
  thumbnails"): lazy, decoded off the main thread, through the app's proxy.
- Only transform and opacity animate, on the 120/250/400 ms tokens, guarded by `prefers-reduced-motion:
  no-preference`.
- The TV keeps its vh-rooted ladder (CLAIM 5), the safe area and ASCII.

**Measured.**
- First contentful paint is the median of 5 cold loads at CPU 4× from `file://`.
- Size is the whole screen, HTML and CSS together.
- For scale, main shipped a **68 KB root stylesheet (13.2 KB gz)** and 707 KB of JS across routes (223 KB gz).
- The prototypes' FCPs were all **64–128 ms over two runs**, within run-to-run noise of each other. At this size, the
  browser bounds first paint, not the design. The real test is the shipped app against the speed budget, which the
  rollout gates.

| Direction | join | sing | queue | your turn | tv | biggest screen, gz |
|---|---|---|---|---|---|---|
| Spotlight | 3.0 KB | 6.0 KB | 5.1 KB | 3.3 KB | 4.1 KB | **2.0 KB** |
| Thread | 3.3 KB | 4.8 KB | 4.9 KB | 3.8 KB | 3.8 KB | **2.0 KB** |
| Remote | 2.7 KB | 4.6 KB | 3.8 KB | 3.3 KB | 3.8 KB | **1.7 KB** |

### A. Spotlight: one lit card per moment

**Idea.** Every screen has exactly **one lit surface, the Spotlight**, and everything else is ink on the dark ground,
with no borders and no cards. The Spotlight holds the thing to do next:
- Join: the name card.
- Sing: the search box.
- Queue: your On deck card.
- Your turn: the whole phone.

It takes the colour of whoever owns the moment, so your turn is literally your colour. The TV follows the same rule.
The Now singing card is one band of the singer's colour across the stage. Mid-song, the singer is a pill in their
colour whose underline is the progress bar. That gives one copy of who is singing, inside the safe area.

| | |
|---|---|
| Header | "Encore" on the left, your name and your colour dot on the right: ink on the ground, no surface |
| Type | 13 / 15 / 17 / 22 px for reading, **34 and 56 px display** (new, minted with their callers: On deck and You're up). Weights 400/600/800, display tracked −0.02 to −0.03 em |
| Colour | The ground `#0b0b12`, ink and dim. **One fill per screen**: the moment colour (the singer's stop, with ink from its certified `on_fill`), or `--accent` on Sing. Rows are separated by a 1 px rule and spacing only |
| Spacing | 4 / 8 / 12 / 16 / 24 + **32 / 48** (new, minted with the Spotlight's first callers); radius 20 / 12 |
| Motion | The Spotlight enters with opacity plus `scale(.98)` over 250 ms. You're up floods the page over 400 ms (the background goes from ground to colour) and the headline pops. Rows fade in only; nothing slides. The TV band sweeps in over 400 ms (P15's fade) |
| Dock | One height: a 44 px now-line ("Maya is singing Fly Away") plus 52 px of tabs, 96 px against ~140 before. Transport moves to the Now row on Queue |
| Fast because | The fewest surfaces and no borders on rows mean the least paint. The same skeleton on every screen means one component and fully cacheable CSS |

![Spotlight on the phone at 390](redesign/overview-phone-390.png)

![Spotlight on the phone at 320](redesign/overview-phone-320.png)

![Spotlight on the TV: the Now singing band, then the singer pill mid-song](redesign/overview-tv.png)

### B. Thread: the room talks to you

**Idea.**
- **The phone is a conversation with the room.** The room's moments arrive as short messages, newest at the bottom
  by your thumb ("Ana picked The Chosen", "Maya is singing Fly Away"). Only the newest message can ask you anything.
  When it's yours, it grows to full width in your colour, with its controls as chips.
- **Search is the compose bar.** Results rise above it as one panel.
- **No tabs.** The thread *is* the queue, and Library is reached through search, so the app is one screen.
- **The TV speaks the same way.** The card is the room's newest message at stage size ("Maya's up!"), and the corners
  are bubbles.

| | |
|---|---|
| Type | 13 / 15 / 17 / 20 / 28 / 44 px; body at 17 px (messages read as text) |
| Colour | A warmer ground `#100f15`, `--bubble #1f1d28`, your messages tinted, the moment message in your colour. Buttons are labelled words ("Sing", "Make it", "Picked") instead of icons |
| Spacing | 4–32 px, radius 22 px with a 6 px tail corner |
| Motion | A new message arrives with opacity plus `translateY(12px)` over 250 ms. Your turn grows (scale .96 to 1) over 400 ms. Results rise 16 px |
| Fast because | One route instead of three (no tab navigation), and no list virtualisation needed while the thread is capped at the last ~6 moments |

### C. Remote: a TV remote in your hand

**Idea.** The phone is a remote control.
- **The top is a display:** one status set very large ("You're next", "You're up"), with an LED edge in the colour
  of whoever owns the moment.
- **The bottom is a keypad of same-size keys:** Key −, Key +, Guide (cycles Off → Low → Full), and Not yet or
  Restart.
- **Your thumb learns where things are once.** On deck and You're up have the same keys in the same places; only the
  display changes.
- **Search turns the display into the text field** at 40 px.
- **The TV is broadcast style.** Every fact sits once in one bar inside the safe area (the singer with a progress
  underline, who's next, how to join). The card is a full-frame cut to the singer's colour.

| | |
|---|---|
| Type | 13 / 15 / 17 / 22 / **40 / 64 px**, tabular figures everywhere, 800–900 weights |
| Colour | Near-black `#09090b` and a pure black display, keys `#1c1c21`, monochrome apart from the LED and the moment colour |
| Spacing | 8 / 12 / 16 px gutters, 72 px keys, radius 10 px (hardware) |
| Motion | Almost none: the display text fades in over 250 ms, and You're up lights the display over 400 ms. Keys scale to .98 on press |
| Fast because | A fixed layout. The keypad never reflows (CLS 0 by construction), and nothing is a list except Sing |

---

## 3. Recommendation: **Spotlight** (picked by the owner)

Spotlight fixes the failure the inventory found, a card inside a card on every screen. It does it with one rule that a
reviewer and a test can both check: **one lit surface per screen.** It also keeps Encore's routes, tabs and stores, so
it ships screen by screen behind the speed gates instead of as a rewrite.
- **Thread** is the most fun on paper, but it changes the information architecture (no tabs) and fights T3: new
  messages arrive under your thumb.
- **Remote** is the stillest, but it fits lists badly (Sing and the queue are lists) and reads cold for a party (T7).

| Tenet | How Spotlight meets it | Thread | Remote |
|---|---|---|---|
| T1 a tap answers next frame | + → ✓ outline in place; key and guide change inside the lit card | chips flip in place | keys flip in place |
| T2 the room never waits | the lightest paint; no thumbnails, blur or shadows; CSS-first | the same, but one route holds everything (a heavier first load) | the same |
| T3 nothing moves you didn't move | the Spotlight sits at the **top**, so a new row lands below your thumb | **at risk**: messages arrive at the bottom, by your thumb | best: a fixed keypad |
| T4 one glance, one next step | one fill per screen; at 320 On deck sits above the fold (before the redesign it was below); no eyebrows | the newest message only, but more words (a chat voice) | one display, but key sub-labels add words |
| T5 the same truth everywhere | the now-line on every tab, the same in the TV pill; Sing knows when you're on deck | the thread is the shared record | the display |
| T6 the TV is a stage | one band, then one pill; the singer named once; no eyebrows | bubbles are chrome on a stage | a broadcast bar with every fact once (the strongest TV) |
| T7 fun belongs to the room | your turn floods the phone in your colour, and the TV band is the singer's colour | the most personality | the least |

**Worth borrowing.**
- From Remote: *the same controls in the same places* from On deck to You're up. Spotlight's prototypes already keep
  Key over Guide.
- From Remote: the broadcast bar for the TV, if the owner prefers it to the pill. Both pass T6.
- From Thread: the "Maya sang Fly Away · 23 cheers" line, as a one-line message after a song.

**Risks, each needing a check or a ruling.**
1. **A singer-colour flood in a dark room** can glare. Check it on a real phone at night. The fallback floods at about
   85% lightness.
2. **Ink on a singer colour** must read on each singer slot (`--enc-color-singer-N`, `lib/design/tokens.css`). The old
   palette's certified `on_fill` (`colors.ts`) went with ENC-CLN-002. Some slots need white ink, and the prototypes
   assumed dark.
3. **Guide becomes Off / Low / Full** instead of a 0–100% slider. *Owner ruling.* The slider stays on the song page for
   fine control.
4. **Sing drops video thumbnails.** *Owner ruling.* It's a speed and density win, but YouTube results lose a
   recognition cue. *Superseded (owner, Nov 29, #1465):* rows show the song's YouTube Music cover, a 44 px square.
5. **Transport (pause, restart, skip) leaves the dock** for Queue's Now row. *Owner ruling*: one tab further away for
   the host.
6. **The colour wheel hides behind "change"** on join. That follows principle 5, but colour choice becomes less
   visible.
7. **The fonts are system fonts.** The prototype frames rendered in DejaVu Sans, so a real iPhone or Android looks
   tighter.

---

## 4. Rollout plan

**Order.** Gates and tokens first, then screens in order of use. **Sing goes first**: every guest uses it, several
times a night, and it's the first screen after join. Queue and On deck follow immediately, because they held the one
**hard tenet failure** (G1 at 320). Join is used once per guest, so it comes after the screens used all night.

**The gate every step inherits** (from the tenets' "How the tenets plug in"):
- The measured speed gate (`gate/measured-speed-*.spec.ts`) on the step's rows. A regression is the branch median above main's max.
- S3: no indicator flashes for under 300 ms.
- CLS 0 at 390 and 320.
- G1 and G2 at 320×568.
- `ui:review` GIFs for any motion.
- The independent reviewer's gate table on the head SHA.

Plus **one new gate**, `css-budget`: the root stylesheet's gz size may not grow from main's 13.2 KB. The redesign
should take it down as `--chrome-blur`, the shadows and the eyebrows go.

The step numbers are the ones `FRONTEND.md` and the PRs use.

| Step | What | Size | The speed gate that protects it | Status |
|---|---|---|---|---|
| 1 | **Gates first:** `probe/speed-budget.spec.ts`, the S3 flash observer, `css-budget` and the checklist sections | M (~400 lines, tests only) | itself; 3 green runs on main before it gates | done, #1105 |
| 2 | **Tokens and the Spotlight primitive:** `--spot`/`--on-spot` role tokens from the singer stop; display rungs 34/56 and space 32/48 minted with `<Spotlight>` and its /components caller; `--chrome-blur` retired | S–M (~250) | `css-budget` (must shrink); the type and space ladder tests updated in the same PR; `gate:measured` CLAIM 1–5 unchanged | done, #1106 |
| 3 | **Sing:** the search box is the Spotlight, with flat rows, one accent fill, no thumbnails or eyebrows, and a ✓ outline when queued | M, 2 PRs (rows; header) | keystroke → first result ≤ 300 ms; + → queued ≤ 100 ms at 1× and 4×; S3 on "Searching…"; G2 no ellipsis at 320 | done, #1107; "you're next" on Sing is #1431 |
| 4 | **Dock:** one height, a now-line plus tabs; transport moves to the Queue Now row | S–M (~200) | `dock-cls`, `measured-dock`; skip → next strip ≤ 100 ms | done, #1155 |
| 5 | **Queue and On deck:** the On deck card is the Spotlight at the top, with a compact Now row and a Later list | M (~350) | **G1 at 320** (the primary action between the header and the dock); `queue-list-still`; `on-deck-hold`; live screen = reloaded | the card is done (#1154); Later rows and the empty state are #1429 |
| 6 | **Your turn and Didn't play:** the flood, with the same controls in the same places; Didn't play gets one filled primary (Try again) | S–M (~250) | skip → "You're up" ≤ 300 ms and within 1.5 s of the TV (`handoff`); motion ≤ 400 ms; `p21-no-dead-ends` | done, #1156 |
| 7 | **Join:** code and name in one Spotlight card, with the colour behind "change" | S (~150) | QR → name field ≤ 1000 ms at 4×; CLAIM 7 placement updated | done, #1157 |
| 8 | **TV:** the card band and the singer pill with progress; no eyebrows | S–M (~250) | CLAIM 5 type floor, safe area, `tv-ascii-guard`; skip → card ≤ 300 ms; checklist 9 frame drops vs main | the stage is done (#1158); the lobby and attract are #1427, the wouldn't-play notice #1430 |
| 9 | **Settings and the rest:** the same primitives, no cards in cards | S each | `css-budget`; CLS 0 | open: the header #1428, settings #1432, the song page #1433, Library #1434, Stats #1436; Host is done (#1435) |

Each step is its own PR, with phone and TV screenshots, GIFs for any motion, and the UI checklist. Owner rulings 3–5
above were needed before steps 3, 4 and 5 respectively.
