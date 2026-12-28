// E5 Playlists (G-12 to G-17) and E6 You (G-29 to G-37). en.ts puts them into `en`.
import { byArtist, ord, plural } from '../format';

// ── E5 · Playlists (G-12 to G-17) ──
export const playlist = {
	count: (n: number) => plural(n, 'song', 'songs'),
	list: {
		title: 'Your playlists',
		new: 'New playlist',
		emptyTitle: 'No playlists yet',
		emptyBody: 'Open any song and tap Save to playlist.',
		kept: 'Kept with your account',
		tonight: 'Tonight only',
		keepCta: 'Keep for next time',
		loadFailed: "Your playlists didn't load"
	},
	page: {
		// R5-23 (P1): the count, with an (i) that says who sees the list.
		whoSees: 'Only you see this list.',
		whoSeesName: 'Who sees this list',
		addAll: 'Add all',
		songs: 'Songs',
		rename: 'Rename',
		delete: 'Delete playlist',
		// Its body is `list.emptyBody`, with `song.saveTo` in bold (G-13 §8: "tap **Save to playlist**").
		emptyTitle: 'No songs yet',
		goneHeading: 'Playlist',
		goneTitle: 'That playlist is gone',
		loadFailed: "This playlist didn't load",
		// ENC-NGYOU-002 (list-playlist): the count, and how many are ready to sing.
		ready: (n: number, ready: number) => `${plural(n, 'song', 'songs')} · ${ready} ready`,
		// The header ⋯ (playlist-menu, NG-060), and its page on wide (spot-playlist-menu).
		menu: 'Playlist options',
		editOrder: 'Edit order',
		done: 'Done'
	},
	row: {
		more: (title: string, artist: string) => `More for ${byArtist(title, artist)}`,
		add: 'Add to your songs',
		inSongs: 'In your songs',
		inSongsMenu: 'In your songs · see the line',
		remove: (name: string) => `Remove from ${name}`,
		gone: 'No longer here',
		// The song menu's last item on a playlist row (song-menu-playlist), and a gone row's link.
		removeFromList: 'Remove from playlist',
		removeGone: 'Remove'
	},
	announce: { moved: (title: string, n: number) => `Moved ${title} to ${ord(n)}` },
	name: {
		titleRename: 'Rename playlist',
		label: 'Name',
		placeholder: 'Like Warm-ups',
		errTitle: 'Give it a name',
		ideas: 'Ideas',
		ideaChips: ['Go-tos', 'Warm-ups', 'With Priya', 'Big nights'],
		goesIn: 'Goes in first',
		create: 'Create playlist',
		saveName: 'Save name',
		// ENC-NGSR-004: the Save page's own New playlist, in place under the lists.
		field: 'Playlist name',
		createSave: 'Create and save'
	},
	save: {
		sub: (title: string, artist: string) => (artist ? `${title} · ${artist}` : title),
		emptyBody: (title: string) => `Make one and ${title} goes straight in.`
	},
	addAll: {
		label: 'Add all to the line',
		title: (name: string) => `Add all of ${name}?`,
		// The summary's rows: [the count's words, in bold; the rest].
		ready: (n: number) => [`${n} ready`, ''] as const,
		// #5160: the box's own figure for the longest of them (`prepMin`), or no number while it can't tell.
		prep: (n: number, min?: number) =>
			(min ? [`${n} to make`, `, up to ${min} min each`] : [`${n} need`, ' getting ready first']) as readonly [
				string,
				string
			],
		cant: (n: number) => [`${n} can't be made tonight`, ''] as const,
		already: (n: number) => [`${n} already`, ' in your songs'] as const,
		dontFit: (n: number) => ['', `Only ${n} fit your picks right now`] as const,
		go: (n: number) => `Add ${plural(n, 'song', 'songs')}`,
		nothing: 'Nothing to add',
		nothingWhy: "Every song is already in your songs or can't be made tonight.",
		previewFailed: "Couldn't check this playlist"
	},
	delete: {
		title: (name: string) => `Delete ${name}?`,
		titleGeneric: 'Delete this playlist?',
		body: (n: number) => `${plural(n, 'song', 'songs')}. Songs already in the line stay.`,
		yes: 'Delete'
	},
	toast: {
		moved: (title: string) => `Moved ${title}.`,
		removed: (title: string, name: string) => `Removed ${title} from ${name}`,
		made: (name: string) => `Made ${name}`,
		savedNew: (title: string, name: string) => `Saved ${title} to ${name}`,
		renamed: (name: string) => `Renamed to ${name}`,
		savedTo: (name: string) => `Saved to ${name}`,
		removedFrom: (name: string) => `Removed from ${name}`,
		added: (n: number, name: string, cantPart = '', placePart = '') => `${n} added from ${name}${cantPart}${placePart}`,
		// G-16 §6's two parts of `added` (app.js:2317).
		addedCant: (n: number) => ` · ${n} can't be made tonight`,
		addedPlace: (place: number) => `. You're ${ord(place)}.`,
		allIn: (name: string) => `All of ${name} is already in your songs`,
		yourPlaylist: 'your playlist',
		noneMade: 'Nothing here can be made tonight',
		deleted: (name: string) => `Deleted ${name}`
	}
} as const;

// ── E6 · You (G-29 to G-32) ──
export const you = {
	// Its rows read each screen's own title (`you.name.title`, …) and the room's (`room.hub.title`, #5573).
	home: {
		at: (party: string) => `At ${party}`,
		// NEW-06 (ENC-NGBE-006): the hero's stats line.
		stats: (songs: number, nights: number, cheers: number) =>
			`${plural(songs, 'song', 'songs')} · ${plural(nights, 'night', 'nights')} · ${plural(cheers, 'cheer', 'cheers')}`,
		// ENC-NGYOU-001: the hero's line with no history to count: a guest's songs tonight, else new here.
		tonightCount: (n: number) => `${plural(n, 'song', 'songs')} tonight`,
		newHere: 'New here',
		groupAbout: 'About you',
		accountKept: 'Kept',
		accountLogin: 'Login set',
		// Account's last two rows (ENC-NGSET-011).
		logout: 'Log out on this phone',
		delhist: 'Delete your history'
	},
	// ENC-NGYOU-001 Tonight (you.md §5; its head is `room.sheet.tonight`): the line from Now to your last song, and the
	// invite waiting on you.
	tonight: {
		seeLine: 'See in the line',
		/** One of your blocks: its song and its place. */
		block: (title: string, place: number) => `${title}, ${ord(place)}`,
		/** The blocks that aren't yours, read once. */
		summary: (n: number) => `${plural(n, 'song', 'songs')} in the line up to your last`,
		inviteSub: (title: string, name: string, place: number | null, min: number | null) =>
			[title, place ? `${name} is ${ord(place)}` : null, min == null ? null : `~${min} min`]
				.filter(Boolean)
				.join(' · '),
		ranOut: (name: string) => `${name}'s invite ran out`
	},
	// ENC-NGSET-011: Profile's switches, this phone's own and never sent to the box.
	phone: {
		buzzLabel: "Buzz when I'm next",
		buzzCant: "Can't buzz here: the screen lights up",
		rmLabel: 'Reduce motion',
		bigLyrLabel: 'Bigger lyrics'
	},
	// G-36 Help and about. Guest text never names the app (R8); the box is "the box" (AR-38). Rich lines are
	// [bold lead, rest] or [before, code, after].
	help: {
		title: 'Help and about',
		groupHelp: 'Help',
		howLabel: 'How it works',
		how1: ['Pick a song.', ' It goes in your songs.'] as const,
		how2: ['Wait your turn.', ' Turns go round fairly, one song each. We buzz you.'] as const,
		how3: ['Sing.', ' The words are on the TV. Everyone else cheers.'] as const,
		privLabel: 'Privacy',
		privBody:
			'Your name, colour and songs are only on the box this party plays from, in this room. If you keep your account, your playlists and nights are kept there too. Nothing goes to the internet except online song searches.',
		credLabel: 'Credits',
		// From the repo's CREDITS.md.
		credits: [
			'shadcn-svelte components, MIT',
			'Lucide icons, ISC (some from Feather, MIT)',
			'svelte-adapter-bun, MIT',
			'svelte-sonner, MIT',
			'Moby Hyphenator word list, public domain',
			'SecLists common passwords, MIT'
		] as const,
		version: 'Version',
		// AR-38 bans "server" in guest copy; box.adminWho's words instead.
		adminLabel: "The box's admin",
		// The C-01 hub's admin row still says it (#3548 PR 8 decides); G-36's has the name as its value.
		adminHint: (who: string) => `For ${who}: song makers, library, storage`,
		adminFor: (name: string) => `For ${name}`,
		keyQ: "Where's my admin link?",
		key1: [
			'Each time the box starts, its log prints an ',
			'Admin link',
			". Open it on this phone and you're in."
		] as const,
		key2: ['Lost it? On the box, run ', 'docker compose logs core | grep "Admin link"', '.'] as const,
		key3: 'Logs gone? Restart the box. It prints a new link, and phones already signed in stay signed in.',
		openAdmin: 'Open the admin area',
		backToParty: 'Back to the party'
	},
	name: {
		title: 'Name and colour',
		edit: 'Edit name and colour',
		takenTitle: (name: string) => `${name}'s taken`,
		takenBody: (name: string) => `Someone called ${name} is here tonight. Try another, like ${name} B.`,
		slotTaken: (name: string) => `${name} too`,
		save: 'Save',
		saved: (name: string) => `Saved. The TV and the line show ${name} now.`
	},
	account: {
		title: 'Account',
		// R5-41: one fact each; tonight's keeps the data-loss half.
		stateTonight: 'Tonight only · playlists go when you leave',
		stateKept: 'Kept on this phone',
		stateLogin: 'Password set',
		groupKeep: 'Keep',
		keep: 'Keep me on this phone',
		loginElsewhere: 'Log in on other phones',
		changePw: 'Change password',
		changePwHint: 'Signs out your other phones',
		signOut: 'Sign out other phones',
		// R5-42: the disabled password row's reason, read with it; no footnote at rest.
		keepFirst: 'Turn on Keep me on this phone first',
		signOutConfirm: {
			title: 'Sign out your other phones?',
			body: 'Your other phones log out.',
			yes: 'Sign them out'
		},
		signedOut: 'Other phones signed out.',
		keepOffConfirm: {
			title: 'Forget you on this phone?',
			body: "Your playlists, your past nights and your password are deleted. Tonight's songs stay in the line. This can't be undone.",
			yes: 'Forget me'
		},
		forgotten: 'Forgotten on this phone.'
	},
	password: {
		titleSet: 'Set a password',
		pw2: 'Type it again',
		help: (min: number) => `${min} letters or more.`,
		shortTitle: 'That password is too short',
		shortBody: (min: number) => `Use ${min} letters or more.`,
		matchTitle: "The two don't match",
		matchBody: 'Type the same password in both boxes.',
		save: 'Save password',
		nameTaken: (name: string) => `Someone else already logs in as ${name}. Change your name first.`,
		doneSet: (name: string) => `Password set. Log in as ${name} on any phone.`,
		doneChange: 'Password changed. Other phones signed out.'
	},
	// G-32's username (DL-BLD-42): the login's own name, separate from the display name.
	username: {
		change: 'Change',
		title: 'Change username',
		label: 'Username',
		hint: '3-24 letters, numbers or _',
		count: (n: number) => `${n}/24`,
		current: 'Current password',
		done: 'Username changed',
		taken: 'That name is taken',
		invalid: 'Use 3-24 letters, numbers or _',
		wrongPassword: "That password isn't right"
	},
	// NG-044 Sung before (its title is Search's keyword, `search.sungBefore`): each song you sang in a kept night, the
	// latest first, with the key and guide its next add uses.
	sung: {
		// No guide part while the song follows the room's guide.
		meta: (artist: string, key: string, guide: string | null) =>
			[artist, `key ${key}`, guide && `guide ${guide}`].filter(Boolean).join(' · '),
		empty: 'Songs you sing show here',
		// you-song (ENC-NGBE-004): one song's page, "3:51 · you sang it 3×, last on Fri".
		times: (length: string, n: number, last: string) => `${length} · you sang it ${n}×, last on ${last}`,
		setting: 'Your setting',
		notSung: "You haven't sung this one"
	},
	// G-33 Your nights.
	nights: {
		placeUnknown: 'a party',
		title: 'Your nights',
		groupHistory: 'History',
		keepLabel: 'Keep my nights',
		// No "· 0 cheers", as the night line (#5279).
		rowMeta: (place: string, n: number, cheers: number) =>
			`${place} · ${plural(n, 'song', 'songs')}${cheers ? ` · ${cheers} cheers` : ''}`,
		emptyTitle: 'Your nights show here after a party',
		emptyOff: 'Turn on Keep my nights to save a recap after each party.'
	},
	// G-34 Your night.
	night: {
		title: 'Your night',
		card: {
			youSang: 'You sang',
			notThisTime: 'Not this time',
			cheeredInstead: 'You cheered the room on instead',
			roomCheered: 'The room cheered',
			roomHeard: 'The room heard you',
			sangWith: 'You sang with',
			loudest: "The night's loudest",
			topSong: "The room's top song"
		},
		songsN: (n: number) => plural(n, 'song', 'songs'),
		peopleN: (n: number) => plural(n, 'person', 'people'),
		cheeredTimes: (n: number) => plural(n, 'time', 'times'),
		forTitle: (title: string) => `for ${title}`,
		mostFor: (title: string) => `Most for ${title}`,
		thanks: 'Thanks for singing',
		duetThatNight: 'A duet',
		loudSub: (who: string, people: number, singers: number, here: number) =>
			`${who} · ${plural(people, 'person', 'people')} cheered · ${singers} singers, ${here} here`,
		singersThatNight: (n: number) => `${n} singers`,
		railLabel: 'Recap cards, swipe for more',
		cardOf: (i: number, n: number) => `Card ${i} of ${n}`,
		save: 'Save picture'
	}
} as const;
