// Finding a song: C2 the song card and sheet, C3 shelves, Discover, See all, crates, C5 search, the banned-song popup
// and C15 chips (G-05 to G-11). en.ts puts them into `en`.
import { byArtist, ord, plural } from '../format';
import { enSongTags } from '../en-song-tags';

// ── C2 · Song card (G-05 §8) ──
export const song = {
	add: {
		label: (title: string, artist: string) => `Add ${byArtist(title, artist)}`,
		// #5160: the box's own make time (`makeMin`), or no number while it can't tell.
		prepSuffix: (min?: number) => (min ? `, about ${min} min to make` : ', needs getting ready first'),
		cantLabel: (title: string, artist: string) => `Can't add ${byArtist(title, artist)} tonight`,
		mineLabel: (title: string, artist: string) => `${byArtist(title, artist)} is in your songs`,
		doneLabel: (title: string, artist: string) => `Added ${byArtist(title, artist)}`,
		done: 'Added'
	},
	tag: enSongTags,
	// ── G-10 Song sheet (§8) ──
	sheetLabel: byArtist,
	sub: (artist: string, year: number | undefined, len: string) => [artist, year, len].filter(Boolean).join(' · '),
	when: {
		youdBe: (place: number, min: number) => `You'd be ${ord(place)} · about ${min} min`,
		next: (place: number, min: number) => `Your next turn · ${ord(place)} · about ${min} min`,
		later: 'In your songs · a later round',
		laterRound: 'Goes in your songs, a later round',
		lastCallFits: (n: number) => `Last call: about ${plural(n, 'song', 'songs')} left tonight · you'd be last`,
		lastCallLead: (n: number) => `Last call: about ${plural(n, 'song', 'songs')} left tonight · `,
		lastCallLate: 'might not make it tonight',
		replaces: (title: string) => `Takes the place of ${title}`,
		// #4515: the song is already someone else's turn in the line.
		has: (name: string, place: number) => `${name} has it · ${ord(place)}`
	},
	addLabel: 'Add',
	addMine: 'Add mine',
	swapIn: 'Swap it in',
	adding: 'Adding…',
	seeLine: 'See it in the line',
	addAnyway: 'Add anyway',
	// G-15's way in from the footer (app.js:657).
	saveTo: 'Save to playlist',
	savedAria: 'Saved to a playlist. Change',
	// G-28's, beside it.
	singTogether: 'Sing together',
	cant: { title: "Can't be made tonight", body: 'Try one of these' },
	cantAdd: "Can't add tonight",
	error: "This song didn't load.",
	more: (title: string) => `More for ${title}`,
	// ── G-10 Report a lyrics problem (§8) ──
	report: {
		open: 'Report lyrics',
		title: 'Report a lyrics problem',
		sub: (title: string, artist: string) => [title, artist].filter(Boolean).join(' · '),
		intro: "Say what's off.",
		group: "What's wrong",
		reason: {
			words: 'The words are wrong',
			timing: 'The words come early or late',
			version: 'Wrong song or version',
			other: 'Something else'
		},
		noteLabel: 'Note for the admin',
		noteOptional: '(optional)',
		notePlaceholder: 'Like: line 2 says hole, not whole',
		send: 'Send to the admin',
		sending: 'Sending…',
		pickFirst: "Pick what's wrong first.",
		failTitle: "Couldn't send",
		failBody: 'Your note is still here. Try again.',
		sentTitle: 'Sent to the admin',
		sentLead: "Thanks. It's on the admin's list."
	},
	// ── ENC-NGSR-003 · the pushed Song page (search.md `song`); Add is `search.row.add`, Sing `duet.who.label`, Save
	// `turn.yours.save` ──
	page: {
		meta: (len: string, sung?: number) => (sung ? `${len} · sung ${sung}× here` : len),
		artist: (name: string) => `Go to ${name}`,
		report: 'Report a problem'
	},
	// ── ENC-NGSR-005 · the pushed artist list (search.md `list-artist`); a row's Add is `search.row.add` ──
	artistList: {
		count: (n: number, ready: number) => `${plural(n, 'song', 'songs')}${ready < n ? ` · ${ready} ready` : ''}`,
		random: 'Add a random one'
	}
} as const;

// ── C3 · Shelf (G-05 §8 keys the shelf renders) ──
export const discover = {
	seeAll: 'See all',
	/** ENC-NGRM-002 (F-12): a phone shelf's cog, after See all; it pushes the shelf's options. */
	shelfOptions: (title: string) => `${title}: shelf options`,
	// ENC-NGSH-004 (room-loading): the line before its Try again; ShelfError puts the dot between them.
	error: "Couldn't load",
	// ── G-05 Discover (§8); its search door is `browse.search` ──
	youChip: (name: string) => `You: ${name}. Change your name or colour`,
	/** "What'll you sing, Sam?": the name part is its own span, folded away at 320. */
	titleLead: 'What’ll you sing',
	titleName: (name: string) => `, ${name}`,
	titleEnd: '?',
	friend: 'friend',
	// "Encore!" names the night's peak phase (DESIGN.md › Night phases), as tv.phase.peak.word does.
	sign: { warmup: 'Open', peak: 'Encore!', late: 'Last call' },
	status: (n: number) => `${n} here`,
	lastCallLead: 'Last call:',
	lastCall: (n: number) => ` about ${plural(n, 'song', 'songs')} left`,
	// G-21 swap plate: "Swapping **{title}**".
	swapPlateLead: 'Swapping ',
	// G-25's turn swap (G-05 `discover.turnSwapPlate`), all bold.
	turnSwapPlate: 'Pick a ready song instead',
	// ENC-NGRM-003 (room.md room-swap, room-turnswap): the phone Room tab's slim swap line.
	swapLineLead: 'Pick a song for ',
	turnSwapLine: 'Pick a ready song · spot kept',
	lastCallTonight: ' tonight',
	moreCrates: (name: string) => `More crates from ${name}`,
	moreCratesNone: 'More crates',
	crateReady: (n: number) => `${n} ready`,
	surpriseLabel: 'No idea? Surprise me'
} as const;

// ── G-11 Surprise me (§8) ──
export const surprise = {
	label: 'Surprise me',
	title: 'How about this?',
	meta: (artist: string, year?: number) => [artist, year].filter(Boolean).join(' · '),
	another: 'Another',
	added: 'Added · see the line',
	empty: 'Not enough songs for a surprise yet.',
	error: "Couldn't pick one."
} as const;

// Server-keyed (D-10): a shelf's `title` and `caption` are `shelf.<id>.title` and `shelf.<id>.caption`.
export const shelf = {
	'room-loves': { title: 'The room loves' },
	'sung-tonight': { title: 'Sung tonight' },
	'you-sang-last-time': { title: 'You sang last time' },
	'ready-tonight': { title: 'Ready tonight' }
} as const;

// ── G-07 See all (§8). The titles are `shelf.<id>.title`; the chips are `chips.filter`. ──
export const browse = {
	back: 'Back to Discover',
	search: 'Search',
	sub: { 'sung-tonight': 'Newest first' } as Partial<Record<string, string>>,
	/** ENC-NGRM-002 (F-13, F-14): what the list is, over its title on the phone and its count on the canvas
	 *  (ENC-NGW-006, r6 `spot-shelf`). */
	kind: 'Shelf',
	/** list-none's meta, under Ready now. */
	readyNow: (n: number) => `${n} ready right now`,
	noneReady: { title: 'None of these are ready now', action: 'Show all' },
	empty: {
		title: 'Nothing here yet',
		search: 'Search for a song'
	},
	error: "This list didn't load.",
	// #4914 (§5, AT-13): a next page that failed says so under the rows, beside Try again.
	moreError: "The next songs didn't load.",
	// #2881: The room loves' head, all time; the chart's ends name its weeks, its label every one.
	history: {
		sung: (n: number) => `${n.toLocaleString('en')} sung here`,
		week: (back: number, n: number) => `${back ? plural(back, 'week', 'weeks') + ' ago' : 'This week'}: ${n}`,
		weeks: 'Songs sung per week',
		ago: '12 weeks ago',
		now: 'This week',
		artists: 'Top artists'
	}
} as const;

// ── G-09 All crates (§8). The tile caption is `discover.crateReady`, Back is `browse.back`. ──
export const crates = {
	title: 'All crates',
	empty: { title: 'No crates yet' },
	error: "The crates didn't load."
} as const;

// ── G-08 Crate (§8); its top row, chips and lines are G-07's `browse` and `chips.filter` ──
export const crate = {
	// R5-16: the maker's chip reads "Alex's crate"; with no maker known (DL-00-32) the by line is only Edit crate.
	byline: (name: string) => `${name}'s crate`,
	// ENC-NGW-006 (r6 `spot-list-crate`): the canvas's by line, under the crate's art; with no maker known, `kind`.
	from: (name: string) => `Crate · from ${name}`,
	kind: 'Crate',
	edit: 'Edit crate',
	editLocked: (host: string) => `Edit crate: locked by ${host}. Ask ${host}`,
	// ── H-10 Feature a crate (§8) ──
	feature: {
		title: 'Feature a crate',
		now: (name: string) => `Now: ${name}`,
		none: 'None featured',
		onEveryPhone: 'Featured · on every phone now',
		needs3: 'Needs 3 ready songs',
		// #5313 review: the featured crate dropped under 3 ready, so guests' phones lead with the phase's crate.
		thin: (name: string) => `Guests see the phase's crate until ${name} has 3 ready songs.`,
		ready: (n: number) => `${n} ready`,
		make: 'Make a crate',
		edit: 'Edit crates',
		stop: 'Stop featuring',
		loadFailed: "Some crates didn't load",
		gone: 'That crate is gone.'
	}
} as const;

// ── C5 · Search field and its result groups (G-06 §8) ──
export const search = {
	placeholder: 'Song or artist',
	clear: 'Clear',
	// Ready tonight is `shelf['ready-tonight'].title`; Can't make tonight is `song.tag.cant`, said once: the
	// group's cards carry no Can't make tag under it (#4652).
	group: {
		found: (n: number) => `${n} found`,
		online: 'Not ready yet',
		offline: 'From online'
	},
	looking: 'Looking…',
	empty: {
		title: (q: string) => `No match for “${q}”`,
		body: "Try the artist's name, or a crate."
	},
	// ── G-06 Search (§8) ──
	recent: 'Recent',
	tonight: 'Searched tonight',
	// ── ENC-NGSR-001 · the hero's crates and Keywords (search.md §5, §6; NG-040) ──
	inCrate: 'In a crate',
	keywords: 'Keywords',
	sungBefore: 'Sung before',
	scope: {
		crate: (name: string) => `In ${name}`,
		remove: (what: string) => `Remove filter ${what}`,
		crateHead: (name: string, n: number) => `${name} · ${n} ready`,
		foundIn: (n: number, name: string) => `${n} found in ${name}`,
		songs: (n: number) => (n === 1 ? '1 song' : `${n} songs`)
	},
	error: "Search didn't load.",
	onlineError: "Can't search online right now. Showing songs here only.",
	// C-14 §5 offline: the online part's place.
	onlineOffline: 'Online search needs a connection',
	// ── NG-059, NG-060 · the next-gen song row (search.md §5, §6) ──
	row: {
		add: 'Add to the line',
		inLine: 'In the line',
		banned: 'banned here',
		menu: 'Song menu'
	},
	// ── ENC-NGSR-002 · results on a phone, the slim paused line and the ⋯ song menu (search.md §5) ──
	library: (n: number) => `Library · ${n}`,
	onlineCount: (n: number) => `Online · ${n}`,
	paused: 'Online search paused · songs here only',
	// ── ENC-NGBE-002 · NEW-04 paging under the online rows (search.md §5) ──
	loadMore: 'Load more',
	end: "That's all",
	// Save is `turn.yours.save`, Sing `duet.who.label` and Report `song.page.report` (#5573: one meaning, one key).
	menu: {
		artist: (name: string) => `Go to ${name}`
	}
} as const;

// ── G-06 §12 · The banned-song popup (D-49); a custom ban's headline is the server's pool, not copy ──
export const shame = {
	builtin: { headline: 'Good times never seemed so... no.', gag: 'BA BA BAA' },
	body: (song: string) => `${song} is on the do-not-sing list.`,
	thatSong: 'That song',
	pick: 'Pick something else',
	fine: 'Fine...',
	custom: { fallback: 'Are you sure about this?' }
} as const;

// ── C15 · Chips, tags and filter chips (G-05, G-07) ──
export const chips = {
	tag: {
		ready: 'Ready',
		hidden: 'Hidden',
		pickedBy: (name: string) => `Picked by ${name}`
	},
	filter: {
		label: 'Show',
		all: 'All',
		ready: 'Ready now'
	}
} as const;
