// THE SELECTOR CONTRACT. One name per thing a spec addresses, so a renamed class is one edit here and not a
// hunt through 40 drivers. See docs/E2E.md#why-selectors-are-centralised and #anchor-discipline.
//
// Ported from tests/e2e/contract.ts. The `HOOKS` anchor registry did NOT come with it: its only consumer was
// tests/guards/hygiene/contract.test.ts, which verified each selector against the source file it was supposed
// to resolve against. That guard is gone, so the registry had no verifier left — and an unverified record of
// where a selector "should" resolve is worse than none, because it reads as a guarantee.

/*
 * RETIRED IDS AND VALUES. contract.test.ts used to red on any of these; it is deleted, so this list now
 * warns rather than enforces. Kept because the reason is durable: a revived name gets pointed at a class
 * that has come BACK on another surface, so it resolves — against the wrong thing, silently.
 *   `.hero`, `.hero .song`, `.tools-toggle`, `.tools-peek`  — the drawer replaced the hero and its
 *     disclosure; `.hero` still RESOLVES, but only against TV markup, which is why the ban is by value.
 *   `SEL.play` — it named an `aria-label="play/pause"` nothing carries, so it would resolve against
 *     nothing while reading as though the old flow worked. The whole transport is in the bottom chrome.
 *   THE WHOLE NOW-PLAYING SHEET, banned BY VALUE, which matters more here than anywhere else above:
 *     `.band`, `.band-slot`, `.band .title`, `.disc`, `.meta-btn`, `.np-drawer`,
 *     `[data-slot='drawer-handle']`, `.np-fit`, `.more-slot a`, `.tools-body`, `.tools-note`,
 *     `.seekrow .time`, `.seekrow .track > i`, `.key-cell button`, `.key .lab`, and the hooks
 *     `bandExpand` / `bandExpandWired` / `drawerHandleOnly`. NowPlayingStrip.svelte reuses `.strip`, `.tp`,
 *     `.btn`, `.meta` and `.dot` from the old band's inner markup, so a revived `.band .title` reads as
 *     "absent" (safe) while a revived bare `.strip` RESOLVES — against the TV lobby's roster or the new
 *     chrome, depending on the surface. The successors are the `.dock`-scoped keys below.
 *   no HOOK may name NowPlayingHero.svelte — the component is deleted.
 *   `swatch(name)`, `hueSlider` — ColourPicker is deleted, so the eight-preset swatches and the hue rail they
 *     named exist nowhere. `hueSlider` is the dangerous one to revive: `input[type="range"]` now resolves ONLY
 *     against /settings' sliders, which are a different control, so a revived key would pass against the wrong
 *     element. The identity control on every surface is `colourRing`.
 *   `settingsTab(id)`, value `#tab-<id>` — the in-page settings tablist is gone (three scopes, three routes), so
 *     nothing in the app carries that id. SAFE TO REVIVE ONLY IN THE SENSE THAT IT RESOLVES AGAINST NOTHING, which
 *     is still a spec that waits forever on a page that is fine; the successor is a navigation to `/settings`,
 *     `/settings/you` or `/settings/server` followed by a wait on `SEL.setting(<a control on it>)`.
 *   key `librarySeeAll`, value `.showall-row a[href="/library"]` — it named the labelled door under the home
 *     SHELF. /library is a redirect to Songs now (#1475): nothing links there.
 *   `tabBar`, `tab`, `tabCurrent` (`.tabs …`), `libraryLink`, `libraryFilter`, `clearLibraryFilter` — the tab bar and
 *     the Library tab's own filter are gone (#1475). Songs' chips are `shelfChip`; /queue's way back is `backToSongs`.
 */

export const SEL = {
	// join
	nameInput: 'input[placeholder^="e.g."]',
	/** One `role="slider"` over 48 stops: a driver picks with `Home`/`End`/arrows, there is nothing to click. */
	colourRing: '.colour-ring',
	/** The colour swatch ("Your color, <name>: change"): opens the ring's dialog on the join screen. */
	colourChange: '.join-card button.colour',
	/** The join screen's one Spotlight card, holding the code and then the name. */
	joinCard: '.join-card',
	submit: /Start singing/,
	/** How p8 tells a duplicate-name rejection from a clean join: both leave the form sitting there. */
	joinError: '.err[role=alert]',
	/* The join gate's three LAYOUT boxes, addressed by class because a layout box owes a user no aria contract
	   and because these are the exact classes JoinLanding's own placement rules (and its two `:has()` selectors)
	   key on — see docs/FRONTEND.md#the-join-screen. `joinHead` holds Sing's own top bar, `joinColumn` the
	   column the card sits in, both present on either pane. */
	joinHead: '.join-head',
	joinColumn: '.join-main',
	/** The CTA by its SLOT, not by `submit` above: that key is the accessible name `Start singing`, which exists
	 *  only on the identity pane. A bare `/` or `/library` lands on the CODE pane, where the same button reads
	 *  `Continue` — or `Checking the code…` while a preview is in flight — so a name query finds nothing there. */
	joinCta: '.submit-slot button',

	// phone remote
	/* ── the bottom chrome (+layout.svelte → NowPlayingStrip.svelte) ───────────────────────
	   ONE key for the readiness anchor AND the row `--dock-h` is bound from, where there used to be two
	   (`homeReady: '.band'`, `dockRow: '.band-slot'`): after the rebuild they are the same element, and two
	   names for one thing in a contract whose purpose is one-name-per-thing is a lie waiting to rot.
	   THE `np*` KEYS ARE ALL SCOPED UNDER `.dock`, and that is correctness rather than tidiness: the strip reuses
	   the old band's inner class names, and `.strip` / `.strip .person` are ALREADY taken further down by the
	   TV lobby's roster. An unscoped `npStrip: '.strip'` would resolve against the wrong element on /tv. */
	/** The post-join readiness signal — but chrome on EVERY phone surface, so a caller that also needs "and
	 *  on home" must pair it with `location.pathname === '/'`. Absent on the join screen (the layout gates the
	 *  dock on a joined singer), which is what makes it a join signal, and SOUNDER than the `.band` it replaced
	 *  because it does not depend on a song existing.
	 *  IT CARRIES NO BORDER AND NO PADDING, so its `clientHeight` and its `getBoundingClientRect().height` agree
	 *  and either may be compared to `--dock-h` (its one padding is the home-indicator inset, 0 headless). ONE
	 *  HEIGHT since proposal 13, the strip's since the tab bar went (#1475), in every room state.
	 *  It mounts after the room's first sync, whole, so it is a sounder join signal than before, not a weaker one. */
	dock: '.dock',
	/** The tab's grey rows while the link has no answer from /api/me yet (`RoomPending.svelte`). */
	roomPending: '[data-room-pending]',
	/** The one line a phone shows when /api/me has gone unanswered past UNREACHABLE_AFTER_MS. */
	unreachable: "Can't reach the party",
	/** NO TAB BAR since #1475: Songs is `/`, the Queue is the dock's sheet, and /queue's header goes back to Songs. */
	backToSongs: 'a[aria-label="Back to Songs"]',
	/** THE STRIP RENDERS ON EVERY JOINED PHONE SURFACE (proposal 13). An idle room reads `npStripIdle` and has NO
	 *  transport: the old band put a disabled Play, the brightest thing on screen, beside that copy. */
	npStrip: '.dock .strip',
	/** "Nothing playing": nothing current and nothing queued. */
	npStripIdle: '.dock .strip .idle',
	/** "Reconnecting…", in the title slot while the link is down. */
	npStripOffline: '.dock .strip .offline',
	/** "What is playing", present with no gesture — and a PLAYING entry renders no `.qrow` at all, so this is
	 *  the only place on the phone the current title is spelled outside /queue. Rendered only on the `hasSong`
	 *  branch: with a queue but nothing playing the strip shows `npStripWho` alone. */
	npStripTitle: '.dock .strip .song',
	/** The Cheer key, first in the transport. Always in its slot while a song is on; `.resting` (hidden and inert)
	 *  on the singer's own phone and with reactions off. */
	npCheerKey: '.dock .strip .cheer-key',
	/** The cheer tray: the strip's own row, swapped in by the Cheer key. Four reactions and ✕. */
	npCheers: '.dock .cheers',
	npCheer: '.dock .cheers .cheer',
	npCheersClose: '.dock .cheers .close',
	/** The singer's name, on the `hasSong` branch. */
	npStripWho: '.dock .strip .who',
	/** With a queue but nothing playing: "Ready when you are", "Making karaoke…", or why no karaoke is coming. */
	npStripStatus: '.dock .strip .status',
	/** THE TRANSPORT IS IN THE QUEUE SHEET'S HEAD since #1475 (`transportTap` in actors.ts opens it), and on your own
	 *  song in your card on /queue (#1558), its middle key. With nothing playing, the only Play is the strip's. */
	npPlayPause: '.now-tp .tp-btn.primary, .dock .strip .btn.play, .deck.up [aria-label="Playback"] > :nth-child(2)',
	/** THREE buttons, in source order: restart, play/pause, skip. */
	npTransport: '.now-tp .tp-btn',
	/** "Ready when you are" with nothing playing: the strip's one transport key, in the Cheer key's slot. */
	npStripPlay: '.dock .strip .btn.play',
	/** What the dock must never carry again: pause, restart or skip in the strip. The heart saves a song; it is not one. */
	dockTransport: '.dock .strip .tp .btn:not(.cheer-key, .play, .heart)',
	/** The now-line with something in the rotation: who is singing, or what the queue waits on. */
	npStripLive: '.dock .strip .who, .dock .strip .status',
	/** The whole metadata block is the link to /queue, so the target is the width the transport leaves. */
	npStripLink: '.dock .strip a[href="/queue"]',
	/** The Queue sheet's handle is the dock's card (#1558): a tap on its now-line, which carries `aria-expanded`, or a
	 *  swipe up anywhere on the card opens the sheet. */
	sheetKey: '.dock .strip a.meta',
	/** The Queue sheet: its head (what is playing, clock, transport), then the Queue. */
	queueSheet: '#queue-sheet',
	/* ── /queue ───────────────────────────────────────────────────────────────
	   YOUR card, then the list. No Now row since #1475: the dock and its sheet say what is playing. */
	/** The now-playing head in the Queue sheet: song, singer, clock and transport. Rendered only with a current entry. */
	queueNowCard: '#queue-sheet .head',
	/** YOUR card: "You're next" while the song before yours plays, then "You're up" (`.deck.up`) while yours does,
	 *  one element. The singer's key and guide live here, never on the Now row. */
	queueMyCard: '.deck',
	/** Guide as Off / Low / Full (GuideSegments). */
	guideSegments: '[role="radiogroup"]',
	/** The clock, in the Queue sheet's head: `openSheet` (actors.ts) first. */
	queueElapsed: '#queue-sheet .clock .elapsed',
	queueRemain: '#queue-sheet .clock .remain',
	/** The remove button on a QueueRow or ProcessingCard, by test id: its accessible name carries the song title
	 *  (`removeTurnName`), so it is no longer one string. The only way to drive the dock from the
	 *  strip-PRESENT state back to ABSENT, which is half of the measured gate's cross-state claim: measured exactly
	 *  one on /queue with one entry, and clicking it drops --dock-h from 91px to 46px at 390x844. */
	queueRemove: '[data-testid="queue-remove"]',
	/** The drag handle, by the `data-grip` attribute the route publishes the ENTRY ID into — the same attribute
	 *  `focusGrip` re-finds a moved row by, so it is a contract and not a convenience. BOTH row kinds carry it:
	 *  the cooking card went without one for the whole life of the three-tab rebuild (the route passed
	 *  `reorderable`, which is not the handle's gate), so a count scoped under `.proc` is the claim. */
	queueGrip: '[data-grip]',
	/** The route's ONE polite region, shared by the queue's own news and the reorder results. Read for its TEXT:
	 *  it is empty on a cold load by design — the first synced list is a baseline, not news. */
	queueLive: '.sr-live',
	/** The measured gate reads its padding-bottom to prove the docked row is RESERVED, not overlapping. */
	mainColumn: 'main',
	/** GuidingTrack's root. `.gt.disabled` is the unavailable state, and it dims BY TOKEN — the component's own
	 *  rule moves `.gt-val`'s colour to `--ink-dim` and declares no opacity at all, which is FRONTEND.md's rule
	 *  about never flattening a subtree that holds text. This key named an opacity that is not there. */
	guidingTrackRoot: '.gt',
	guideReadout: '.gt-val',
	/** By shadcn's own `data-slot`, which survives a re-vendor. NOT `input[type="range"]` — see `hueSlider`. */
	slider: "[data-slot='slider']",
	/** The `<a>` PageHeader renders inside `.back-slot`: wrapper plus tag, because a `<Button href>`'s classes
	 *  can be re-vendored. `clearSearch` is a different act. */
	backToQueue: '.back-slot a',
	search: 'input[aria-label="Search a song or artist"]',
	/** Mark, field, spinner and clear control, in normal flow: neither docked nor sticky. */
	findBox: '.findbox',
	/* WHERE `search` looks has no control on screen (proposal 21): a spec narrows by loading the Sing tab as
	   `/?source=local`. A spec that needs a query to match NOTHING, or the seeded fixture as the first row, must
	   do that first — the default reaches YouTube Music, which fuzzy-matches, so no string is reliably empty. */
	/** Empties the query, which lands the Sing tab on its idle state. It no longer restores a queue-and-library
	 *  view — those are tabs — so a spec asserting rows after a clear is asserting the old architecture. */
	clearSearch: '[aria-label="Clear the search"]',
	/* ── Songs' chips and its Ready shelf (once /library, #1475) ─────────────────
	   With an empty box Songs shows one chip's songs: Ready (the shelf, `LibraryShelf.svelte`), All, Your songs.
	   Typing searches everything, whichever is pressed. See docs/FRONTEND.md#songs-and-the-queue. */
	/** The three chips, in source order: Ready, All, Your songs. `aria-pressed` says which is showing. */
	shelfChip: '[role="group"][aria-label="Songs"] [data-chip]',
	/** All, in its can't-make state (#1509): nothing can make karaoke, so only ready songs play. Named
	 *  "All: only ready songs can play right now"; absent when any song can be made. */
	readyOnly: '[role="group"][aria-label="Songs"] [data-chip][data-cant]',
	/** "The shelf has finished deciding what it is": its count line, or one of its empty states. */
	libraryReady: '.shelf .count, .shelf .lib-empty',
	/** "N songs" ("N of M" under a facet), the shelf's count line. */
	libraryCount: '.shelf .count',
	songRow: '.row',
	songTitle: '.row .t',
	addTurn: '.row [data-testid="song-add"]',
	sing: '.row [data-testid="song-sing"]',
	queueRow: '.qrow',
	queueTitle: '.qrow .t',
	/** ProcessingCard renders `class="qrow proc …"`, so `.proc` is a SUBSET of `.qrow`: fine for existence,
	 *  but `queued + processing` double-counts and is never an exact total. ALSO A SUPERSET of the two kinds
	 *  below — `.proc` alone cannot tell a cooking turn from a stranded one. */
	processing: '.proc',
	/** A DEAD TURN: queued, no karaoke, and nothing in flight that could produce any — `queueCardKind`'s
	 *  `stalled`. ITS OWN SELECTOR, never a reuse of `.failed`, because the two make different claims: failed is a
	 *  process that ran and died (--danger), stalled is a turn no process exists for (--warn). An assertion that
	 *  accepted either would pass on the bug this card was added to make visible. */
	stalledTurn: '.qrow.proc.stalled',
	/** A process that RAN AND DIED, from a live `media:status` failure. */
	failedTurn: '.qrow.proc.failed',
	/** The stalled card's retry — the only control in the tree that can recover a stranded turn without searching
	 *  for the song again. Scoped to the card, unlike `singAction`. */
	retryKaraoke: '.qrow.proc.stalled [data-testid="card-retry"]',
	/** Unscoped, unlike `addTurn`/`sing` above: p3/p8/p10 ask whether a row offers an action AT ALL. */
	addAction: '[data-testid="song-add"]',
	singAction: '[data-testid="song-sing"]',
	/** "queued or ready" in one query — a comma union, so one branch resolving is enough. */
	addOrSing: '[data-testid="song-add"],[data-testid="song-sing"]',
	rowTitle: '.t',
	/** The empty-state line on `/`. NOT `[data-slot='empty']`, by the exact-token rule in
	 *  docs/E2E.md#anchor-discipline. */
	empty: '.encore-empty',
	/** `<Badge>`'s base class, which p10 contrast-checks. The phone home's chip BUTTONS are a different
	 *  control and carry `<Button>`'s classes. */
	chip: '.encore-chip',
	away: '.away',
	/** Attract-only markup p8 uses as a freshness gate: the fixed `Karaoke` label on the split panel. */
	isLabel: '.phrase-kick',
	strip: '.strip',
	stripPerson: '.strip .person',

	// transport, on /queue's Now card: drive it with `transportTap` (actors.ts), which opens /queue first.
	skip: { role: 'button' as const, name: 'skip' },
	/** Capitalised, unlike `skip` — the two accessible names do not share a convention. */
	restart: { role: 'button' as const, name: 'Restart' },

	// TV
	/** `.on` appears when the WebSocket opens — the only barrier before the room state can be believed. */
	tvConnected: '.status.on',
	/** What "the room is fresh" must key on. NOT `lobbyAddress`, which appears only once somebody HAS joined. */
	attract: '.attract',
	joinAddress: '.jt-url',
	/** The room code every driver joins through — see the `lib/join.mjs` row in docs/E2E.md#shared-helpers. */
	attractCode: '.jt-code',
	stageHeadline: '.phrase-line',
	stageBrand: '.brand',
	/** An <audio> carries the instrumental, so a bare `video` selector silently skips every playing frame. */
	mediaEl: 'video, audio',
	/** A page's landmark heading — capture waits on it to know a route has painted. */
	pageHeading: 'h1',
	pageBody: 'body',
	lowerThird: '.lower-third',
	/** The right-gutter lane reactions rise in, and one rising disc. */
	tvReactionLane: '.reaction-lane',
	tvReaction: '.reaction-lane .reaction',
	nowSong: '.ls-song',
	nowName: '.ls-name',
	stateNext: '.state-next',
	/** The takeover layer while a card is UP. A card stays mounted under the layer for its exit fade, so `.state-*`
	 *  alone also matches a card on its way out. */
	takeoverShown: '.takeover-layer.shown',
	stateError: '.state-error',
	stateWaiting: '.state-waiting',
	/** "Is the stage in any non-playing state?" in one query — a comma union. */
	anyTransientState: '.state-error, .state-waiting, .state-next',
	/** Stage structure, read for existence and geometry, never clicked. `.tv` is the stage root, `.lobby` the
	 *  joined-but-not-playing screen (distinct from `.attract`, the empty room), `.interstitial` the
	 *  between-songs card, `.slot` a rotation media slot. */
	tvRoot: '.tv',
	lobby: '.lobby',
	interstitial: '.interstitial',
	slot: '.slot',
	slotVisible: '.slot.visible',
	/** Scoped past the pre-warm slot's paused <audio>, which is why p4 cannot just query `audio`. */
	slotVisibleAudio: '.slot.visible audio',
	upLabel: '.up-label',
	upName: '.up-name',
	upSong: '.up-song',
	/** Scoped forms — p10 measures these nested under .lower-third. */
	nowNameScoped: '.lower-third .ls-name',
	nowSongScoped: '.lower-third .ls-song',
	/** Lyrics overlay internals. `.reel` scrolls, `.viewport` clips it, `.row`/`.row.current` are the
	 *  lines, `.lyrics.unverified` flags ASR-only text (the amber tint, the TV's only word-free sign of a guess),
	 *  `.ball` is the bouncing dot. */
	lyrics: '.lyrics',
	lyricsReel: '.lyrics .reel',
	lyricsViewport: '.lyrics .viewport',
	lyricsRow: '.lyrics .row',
	lyricsRowCurrent: '.lyrics .row.current',
	lyricsUnverified: '.lyrics.unverified',
	ball: '.ball',
	/** The full-screen tap-to-start affordance the autoplay-block probe checks for. */
	autoplayHint: '.autoplay-hint',
	/** The scoped forms lobby-overlap.mjs queries. The lobby truncates nothing, so there is no overflow chip. */
	lobbyUrl: '.lobby .url',
	lobbyStrip: '.lobby .strip',
	lobbyStripPerson: '.lobby .strip .person',
	lobbyAddress: '.url',
	/** position:absolute above the lobby roster strip, so the roster must not paint a chip UNDER it — the
	 *  measured gate and lobby-overlap both sweep the roster against this. */
	fsBtn: '.fs-btn',
	/* ── the key row (/queue's now-playing card) ──────────────────────────────
	   Both keys keep their names, because a keycap is still a keycap — only the markup around them moved. */
	/** Wrapper plus tag, so both keycaps are addressed without depending on a class a `<Button
	 *  variant="keycap">` would have to carry for the test's benefit. Two of them, in source order: Lower by
	 *  one semitone, then Raise. */
	keyBtn: '.keys button',
	/** "Key", the row's own label. SCOPED BY THE ROW, because the label itself is app.css's shared
	 *  `.control-label` and that class is global — on /queue the key row is its only carrier, but `.ctl` says so
	 *  rather than relying on it. NOT uppercased by CSS the way the sheet's `.key .lab` was — see the note on
	 *  `readKeyLabel` in p3-key-shift.spec.ts. */
	keyLabel: '.ctl .control-label',
	/** p10 measures its width to catch a capped grid leaving a void. */
	appShell: '.app-shell',
	/** By ALT TEXT: what a user is promised moves far less often than the class beside it. */
	qrImage: 'img[alt="QR code to join Encore"]',
	activeWord: '.lyrics .word.active',

	// settings
	/** By id, because a settings page has many controls with similar visible labels ("Off" appears in four
	 *  different pickers). It resolves a settings CARD too, since each of the ten carries an id of its own.
	 *
	 *  `SEL.settingsTab` ('#tab-<scope>') RETIRED WITH THE IN-PAGE TABLIST: the three scopes are three ROUTES now, so
	 *  a spec navigates to `/settings`, `/settings/you` or `/settings/server` and waits on a control rather than
	 *  clicking a trigger. Its own comment claimed `contract.test.ts` asserted its format; no such assertion existed
	 *  in the tree. */
	setting: (id: string) => `#${id}`,
	SETTING_IDS: [
		'join-origin',
		'sync-mode',
		'queue-order',
		'tv-progress',
		'tv-background',
		'tv-visualizer',
		'lyrics-highlight',
		'lyrics-ball',
		'lyrics-font',
		'lyrics-case'
	],

	// dashboards (/stats, read by p11)
	// `.encore-card`, not `.card`: the vendored Card component renders `encore-card`, so the ported `.card`
	// form resolved against NOTHING on /stats — a selector that can only ever report "absent".
	dashCard: '.encore-card',
	dashCardTable: '.encore-card table',
	dashTileNumber: '.tile .n',
	/** A comma UNION. The `:not()` arguments are EXCLUSIONS the source need not render, and `+` resolves
	 *  like `>`: both sides must exist, their relative position is not source-checkable. */
	dashChartOrBody: '.encore-card h2 + .bars, .encore-card h2 + :not(table):not(.note):not(.scroller)',

	// admin (/admin — the entry-delete surface admin-delete drives)
	adminSongRow: "[data-slot='item']",
	/** The first-step Delete button: arms the confirm, and is not itself the commit. */
	adminDelete: "[data-act='arm-delete']",
	adminConfirmDelete: "[data-act='confirm-delete']"
} as const;
