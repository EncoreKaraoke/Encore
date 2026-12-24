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
 *     element. The identity control is C7's SlotPicker, on G-01 and G-30 (the old You page's ring is deleted).
 *   `colourRing`, `colourChange`, `joinCard`, `joinHead`, `joinCta` — the old join (JoinLanding) is deleted
 *     (ENC-JOIN-090). G-01 to G-03 have the keys under `join` below.
 *   `settingsTab(id)`, value `#tab-<id>` — the in-page settings tablist is gone (three scopes, three routes), so
 *     nothing in the app carries that id. SAFE TO REVIVE ONLY IN THE SENSE THAT IT RESOLVES AGAINST NOTHING, which
 *     is still a spec that waits forever on a page that is fine; the successor is a navigation to the page that
 *     holds the setting now (`/room/…`, `/admin/…`, `/you`), followed by a wait on a control on it.
 *   key `librarySeeAll`, value `.showall-row a[href="/library"]` — it named the labelled door under the home
 *     SHELF. /library is a redirect to Songs now (#1475): nothing links there.
 *   `tabBar`, `tab`, `tabCurrent` (`.tabs …`), `libraryLink`, `libraryFilter`, `clearLibraryFilter` — the tab bar and
 *     the Library tab's own filter are gone (#1475). Songs' chips are `shelfChip`; `backToSongs` went with /queue.
 */

export const SEL = {
	// join: G-01 to G-03 (ENC-JOIN-090; the old JoinLanding's keys went with it, see docs/FRONTEND.md#join)
	/** G-01's name field at `/join/{code}`. */
	nameInput: '#join-name',
	/** The join's one go button by its accessible name: G-01's I'm in, or G-03's Start singing (`join.*.cta`). */
	submit: /^(I'm in|Start singing)$/,
	/** A plate the join leaves: G-01's name clash ("Is that you?") or a refused join on G-01 or G-03. */
	joinError: '[data-region="moment"] [data-plate]',
	/** Any of the join's own screens: the code (G-02), the name (G-01) or Welcome back (G-03). */
	joinColumn: '[data-screen="G-01"], [data-screen="G-02"], [data-screen="G-03"]',
	/** G-03 Welcome back by its screen, not its words: its "Welcome back to {party}" lead shows only for a named party. */
	welcomeBack: '[data-screen="G-03"]',
	/** G-02's six code boxes at `/join`. */
	codeBoxes: '[data-screen="G-02"] input',

	// phone remote
	/* The old dock (NowPlayingStrip), its Queue sheet and `/queue` are gone (the old dock's removal, after #2821), and
	   their keys with them. What is playing is the Now bar's (G-18) on a switched page, and `/turn`'s on the singer's. */
	/** "What is playing": the Now bar's line 1 with a song on (its avatar is `.off` without one; NG-037: the song's
	 *  title, yours included), or on the singer's own phone `/turn`'s song: G-24's You're up and Singing (never the
	 *  after-song screen's). */
	npStripTitle:
		'[data-region="nowbar"] .pill:has(.av:not(.off)) .l1, :is([data-turn-screen="up"], [data-turn-screen="partner"], [data-turn-screen="singing"]) [data-region="turn-song"]',
	/** The singer's name: the lead of the Now bar's line 2 (NG-037), only with someone else's song on. */
	npStripWho: '[data-region="nowbar"] .pill:has(.av:not(.off)) .l2 .lead',
	/** The drag handle, by the `data-grip` attribute a line row publishes its turn id into — the same attribute
	 *  `focusGrip` re-finds a moved row by, so it is a contract and not a convenience. */
	queueGrip: '[data-grip]',
	/** A page's main column. */
	mainColumn: 'main',
	/** By shadcn's own `data-slot`, which survives a re-vendor. NOT `input[type="range"]` — see `hueSlider`. */
	slider: "[data-slot='slider']",
	/* ── Home and search (G-05, G-06), since G-05's switch: Discover is `/` and the song search is `/search` ── */
	/** G-05 Discover's page, home for a joined phone. */
	discover: '[data-region="discover"]',
	/** Discover's search field, which is a door: a link to `/search` that looks like the field (C5); on the wide
	 *  canvas, the top band's field, whose focus opens Search in place (ENC-NGW-007). */
	searchDoor: '[data-region="discover-pin"] a.door, [data-region="top-band"] input',
	/** G-06's search field, on `/search`; on the canvas, the top band's. */
	search: '[data-region="search-bar"] input',
	/** ENC-NGSH-001: the phone's Room tab (Search is a tab, with no Back of its own). */
	roomTab: 'nav[aria-label="Main"] a[href="/"]',
	/** A song card, anywhere: C2's row or tile (`data-song-id` names the song). */
	songCard: '[data-song-card]',
	/** A song card's Add (C2), apart from its open area. `data-kind` says which state: add, prep, done, mine, cant. */
	cardAdd: '[data-song-card] > button[data-kind], [data-song-row] button.sra',
	/** ENC-NGSR-002: a phone's flat search row (NGF-005 SongRow); `data-song-row` names the song, `data-status` its
	 *  state: ready, inline (in the line), banned, offline. */
	flatRow: '[data-song-row]',
	/** A flat row's Add ("Add to the line"), there only while the row can add. */
	flatRowAdd: '[data-song-row] button.sra',
	/** A flat row's ⋯, the song menu (AT-SR-04). */
	flatRowMore: '[data-song-row] button.more',
	/* The old Sing tab's row keys, kept by NAME for the specs that search and take a turn, and pointed at G-06's
	   cards since G-05's switch: one card shape, and one Add that queues a ready song (`add`) or queues and starts
	   making one still to be made (`prep`, the old row's Sing). A tapped Add turns to "Added" (`done`, then `mine`)
	   and stays enabled, where the old row's went disabled. ENC-NGSR-002: a phone's search results are flat rows
	   (`flatRow`), so these match those too; a flat row's one Add shows only under the keyboard, so press it with
	   Enter rather than a click. */
	songRow: ':is([data-song-card], [data-song-row])',
	songTitle: ':is([data-song-card] .open b, [data-song-row] .open .tx > span:first-child)',
	addTurn: 'button.add[data-kind="add"], [data-song-row] button.sra',
	sing: 'button.add[data-kind="prep"], [data-song-row] button.sra',
	/* The old Queue tab's rows and cards (`.qrow`, `.proc` and its stalled and failed kinds) went with `/queue`: the
	   line's rows are G-20's (`[data-region="line"]`). */
	/** The same Adds, for chaining under a card or row (`addTurn`/`sing` above are unscoped too since the switch). A
	 *  flat row has one Add whether its song is made or not. */
	addAction: 'button.add[data-kind="add"], button.sra',
	singAction: 'button.add[data-kind="prep"], button.sra',
	/** "queued or ready" in one query — a comma union, so one branch resolving is enough. */
	addOrSing: 'button.add[data-kind="add"],button.add[data-kind="prep"],button.sra',
	/** An Add that has taken: "Added", just now (`done`) or since (`mine`); a flat row's "In the line" tag. The
	 *  `:scope` arm is for a locator already on the row, whose own attributes a descendant selector cannot see. */
	added:
		'button.add[data-kind="done"],button.add[data-kind="mine"],[data-song-row][data-status="inline"] .tag,:scope[data-status="inline"] .tag',
	/** A card's or flat row's title, under `songRow`. */
	rowTitle: ':is(.open b, .open .tx > span:first-child)',
	away: '.away',

	// The new TV (`/tv?ui=next` until the switch). Its frame, and the scene up in it: `data-screen` is the screen's id
	// (T-01 attract, T-02 lobby, T-03 intro, T-04 stage, T-05 making, T-07 tap for sound…).
	tvFrame: '[data-tv-root]',
	tvScene: 'main.scene[data-screen]',
	tvStage: 'main.scene[data-screen="T-04"]',
	tvLobby: 'main.scene[data-screen="T-02"]',
	/** T-02's Who's here row: its label and count say how many are here (to 8 people as bubbles). */
	tvWhosHere: '[data-whos-here]',
	/** The join QR (qr/TvQr.svelte): T-02's corner, T-03's and T-05's too. */
	tvQr: '[data-tv-root] svg.qr',
	/** T-03's sign: who sings next. */
	tvIntroSign: '.intro .sign',
	/** A new-TV screen that is not THE TV: a copy (T-14, words only) or a screen shut out (T-15). */
	tvCopyOrShutOut: 'main.scene[data-screen="T-14"], main.scene[data-screen="T-15"]',
	/** The new TV's Up next board (T-13), and one turn on it. */
	tvBoard: 'main.scene[data-screen="T-13"]',
	/** The new TV's intro, the "Now singing" moment (T-03). */
	tvIntro: 'main.scene[data-screen="T-03"]',
	/** T-04's Next up pill, in the bottom band (stage/BottomBand.svelte). */
	tvNextUp: 'main.scene[data-screen="T-04"] .band .next',
	/** T-04's song title, in its top band (stage/TopBand.svelte). */
	tvNowSong: 'main.scene[data-screen="T-04"] header.band .title',
	/** T-04's lyric rows (stage/LyricRow.svelte). */
	tvLyricRow: 'main.scene[data-screen="T-04"] p.ly',
	/** T-06, the band over whichever screen is up when a song couldn't play (notices/NoticeBand.svelte). */
	tvBandFailed: '[data-region="band"][data-band="failed"]',

	// The old TV's root, status dot, attract, lobby, media slots and lyrics overlay went with the TV switch
	// (ENC-TVC-090); the new TV's are the `tv*` entries above, off `[data-tv-root]`.
	/** An <audio> carries the instrumental, so a bare `video` selector silently skips every playing frame. */
	mediaEl: 'video, audio',
	/** A page's landmark heading — capture waits on it to know a route has painted. */
	pageHeading: 'h1',
	pageBody: 'body',
	/* The old key row's `keyBtn` and `keyLabel` went with /queue's card: the key is G-26's sheet on `/turn`. */
	/** The old pages' shell (This machine's settings page still has it). */
	appShell: '.app-shell',
	/** The page column of either (client) shell inside EncShell's root: PhoneShell's, or the wide canvas's centre
	 *  column (ENC-NGW-001). p10 holds it inside the viewport, as it did `.app-shell`. */
	phonePage: '.enc-root > .enc-shell-page, .enc-canvas > .enc-shell-page',
	/** By ALT TEXT: what a user is promised moves far less often than the class beside it. */
	qrImage: 'img[alt="QR code to join Encore"]',
	activeWord: '.lyrics .word.active',

	// settings
	/** By id, because a settings page has many controls with similar visible labels ("Off" appears in four
	 *  different pickers). It resolves a settings CARD too, since each of the ten carries an id of its own.
	 *
	 *  `SEL.settingsTab` ('#tab-<scope>') RETIRED WITH THE IN-PAGE TABLIST: the three scopes are three ROUTES now, so
	 *  a spec navigates to the page that holds the setting and waits on a control rather than
	 *  clicking a trigger. Its own comment claimed `contract.test.ts` asserted its format; no such assertion existed
	 *  in the tree. */
	setting: (id: string) => `#${id}`,
	SETTING_IDS: [
		'join-origin',
		'sync-mode',
		'queue-order',
		'tv-progress',
		'tv-behind',
		'lyrics-highlight',
		'lyrics-ball',
		'lyrics-font',
		'lyrics-case'
	]
} as const;
