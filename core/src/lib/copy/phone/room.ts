// The Room sheet and Room settings (C1d / C1f, C-01 to C-14), C12 checks and the C-04 settings shell. en.ts puts it
// into `en`.
import type { Phase, RoomControl } from '../../contract';
import { plural } from '../format';
import { CONTROL, PHASE, controls } from './helpers';

// ── C1d / C1f · Playback row, Room row and sheet; C12 checks; C-04 settings shell ──
export const room = {
	playback: {
		label: 'Playback',
		restart: 'Restart',
		pause: 'Pause',
		resume: 'Resume',
		play: 'Play',
		endSong: 'End song',
		lockedAria: (label: string, host: string) => `${label}: locked by ${host}. Ask ${host}`,
		lockedAriaNoHost: (label: string) => `${label}: locked by the host`
	},
	sheet: {
		title: 'Room',
		back: 'Back to the drawer',
		toFix: (n: number) => `${n} to fix`,
		// C-01 §4's Host row (hub.ts) for someone else's host: the count, and a quiet phone.
		otherHostHint: (n: number) => (n === 0 ? 'Nothing locked' : `${n} room ${controls(n)} locked`),
		quietSuffix: ' · phone quiet',
		// Lean (#3548): the Room sheet's rows are their labels; Host controls counts its locks (C-01's Host row too),
		// and another host's row says only a quiet phone (R5-65).
		nLocked: (n: number) => `${n} locked`,
		otherQuiet: 'Phone quiet',
		otherHost: (name: string) => `${name} is the host`,
		tonight: 'Tonight',
		endLocked: (host: string) => `Locked by ${host}`
	},
	// C-01 §8: the hub's titles, its host card and its area list. The Host row reuses the Room sheet's words above.
	hub: {
		title: 'Room settings',
		// ENC-NGSET-003 (settings.md §5 room-settings): the code row, and the room group's new labels and values. Rows
		// named by an area reuse that area's words (Screens, Crates, Everyone, Turns, None yet, the stepper's).
		code: (code: string) => `Room code ${code}`,
		share: 'Share',
		tvSound: 'TV and sound',
		who: 'Who can do what',
		fairRounds: 'Fair rounds',
		pickSome: 'Pick some'
	},
	// ENC-NGSET-010 (settings.md §5 settings-box): This box, the Server admin's only. Its rows open the admin pages.
	box: {
		title: 'This box',
		signedIn: 'Signed in as admin',
		onPhone: 'on this phone',
		stems: 'Stem splitter',
		reader: 'Lyrics reader',
		timing: 'Lyric timing',
		quality: 'Quality ceiling',
		processing: 'Processing at once',
		atLeast: (n: number) => `per person · at least ${n}, the room's Songs in queue`,
		heldOpen: "per person · the room's Songs in queue has no limit",
		fewer: 'Fewer',
		more: 'More',
		remake: 'Remake songs at higher quality',
		source: 'Audio source',
		workers: 'Workers',
		connected: (n: number) => `${n} connected`,
		join: 'Join address',
		library: 'Library',
		accounts: 'Accounts',
		stats: 'Processing stats',
		logs: 'Song logs',
		server: 'Storage, ports, worker devices',
		// The mock's "Set on the server"; guest copy never says "server" (S-01-AT-09), and the box is the server.
		setOnBox: 'Set on the box',
		signOut: 'Sign out everywhere',
		signOutAsk: 'Sign out every admin?',
		signOutAct: 'Sign out',
		signedOut: 'Signed out everywhere'
	},
	hostCard: {
		noneTitle: 'No host',
		meLocked: (n: number) => `${n} locked`,
		otherTitle: (host: string) => `${host} is the host`,
		quiet: (n: number) => `Locks lift in ${n} min`,
		// `locks` in ROOM_CONTROLS order, joined with ", " as the prototype does (not Intl.ListFormat).
		lockedSome: (locks: RoomControl[]) => `Locked: ${locks.map((c) => CONTROL[c]).join(', ')}`,
		what: (c: RoomControl) => CONTROL[c]
	},
	areas: {
		group: {
			party: 'The party',
			tv: 'The TV',
			moments: "Tonight's moments",
			box: 'The box'
		},
		// Lean (#3548): the rows are label and value; only paused phases keep a helper. A row named by its area's
		// title reads that title (`room.turns.title`, `host.control.<c>.label`, `room.behind.title`, #5573).
		skipAnyone: 'Anyone',
		skipSinger: 'Only the singer',
		phasesManual: 'Auto paused',
		phase: (p: Phase) => PHASE[p],
		peopleValue: (n: number, m: number) => `${n} here${m ? `, ${m} away` : ''}`,
		lyrics: 'TV look: lyrics',
		onScreen: 'On screen',
		sound: 'Sound and output',
		soundValue: { tv: 'TV speakers', soundbar: 'Soundbar', box: "Box's speaker" },
		// The Screens row's tag: the row already says "Screens" (less text beats the prototype's "N screens").
		outOfSync: (n: number) => `${n} out of sync`,
		showNight: 'Show the night',
		showNightHint: 'On the TV',
		showNightBusy: 'Between songs only',
		showNightEmpty: 'After the first song',
		showNightOn: 'On the TV now',
		showNightFailed: "Couldn't show it · Try again"
	},
	// C-04 TV look: lyrics; the title is the area row's (`room.areas.lyrics`), Saved is C-05's `room.behind.savedOnTv`
	tvLyrics: {
		styleHead: 'How the words light up',
		style: { fill: 'Fill in colour', bounce: 'Bouncing dot', line: 'Whole line' },
		wordsHead: 'The words',
		size: { label: 'Size', big: 'Big', bigger: 'Bigger', huge: 'Huge' },
		font: { label: 'Letters', sign: 'Sign', plain: 'Plain' },
		caps: { label: 'Letter case', as: 'As written', caps: 'CAPITALS' },
		lines: {
			label: 'Lines before and after yours',
			none: 'None',
			one: 'One each side',
			two: 'One before, two after'
		},
		readingHead: 'Help reading',
		reading: { label: 'Reading under the words' },
		translation: { label: 'English under the words' },
		timingHead: 'Timing for every song',
		timing: 'Timing',
		onTime: 'Words right on time',
		laterBy: (s: string) => `Words ${s} s later`,
		earlierBy: (s: string) => `Words ${s} s earlier`,
		earlier: 'Words earlier',
		later: 'Words later',
		// The stepper's ends (C-BTN-02): why − or + is off.
		earliest: 'Earliest',
		latest: 'Latest'
	},
	tvPreview: {
		caption: 'Preview of the TV',
		lines: [
			'Every light in the room is on you now',
			'Hold the note and let the whole room in',
			'Sing it loud, the sofa knows the words',
			'One more chorus, then you take a bow'
		]
	},
	// C-07 Night phases; the phase names are `room.areas.phase(p)`. `voice` is each phase's phone voice, and the
	// peak's "Encore!" is that phase's name (DESIGN.md › Night phases, OD-20).
	phases: {
		now: 'Right now',
		since: (time: string) => `Since ${time}`,
		nextPeak: (time: string) => `next: Peak around ${time}`,
		nextLate: (time: string) => `next: Late night around ${time}`,
		// #4655: the card's name is Late night already.
		lastOne: 'last one',
		stays: 'stays until you pick another',
		mode: 'Switch phases',
		auto: 'On their own',
		manual: 'When I choose',
		pausedLead: 'Auto paused.',
		pausedBody: (phase: string) => ` The night stays in ${phase} until you pick another.`,
		autoBack: 'Turn auto back on',
		pickHead: 'Pick a phase now',
		timesHead: 'Times',
		timesManual: 'Used when auto is on',
		peakFrom: 'Peak from',
		lateFrom: 'Late night from',
		earlier: (label: string) => `${label} 30 minutes earlier`,
		later: (label: string) => `${label} 30 minutes later`,
		toastAuto: 'Auto phases on',
		toastManual: (phase: string) => `Auto paused. The night stays in ${phase} until you pick.`,
		toastPicked: (voice: string) => `The lights change: ${voice}`,
		// D-22 holds a pick made mid-song until the song ends (DL-BLD-104).
		toastPickedLater: (voice: string) => `The lights change after this song: ${voice}`,
		lastCall: 'Last call',
		toastLastCallOn: 'Last call is on',
		toastLastCallOff: 'Last call is off',
		voice: { warmup: 'Come on in', peak: 'Encore!', late: 'One more?' }
	},
	// C-09 Add a screen (§8); the plate's own words (Copy link, Link copied, Added) are `qr.*`.
	addScreen: {
		title: 'Add a screen',
		caption: 'Screen code',
		waiting: 'Waiting for the screen…',
		on: (name: string) => `${name} is on`,
		// A screen nobody has named yet.
		unnamed: 'The new screen',
		copyFailed: "Couldn't copy the link",
		done: 'Done',
		ask: (admin: string) => `Ask ${admin}`
	},
	// C-02 Turns; the option words are the area list's (`room.areas.skipAnyone` / `skipSinger`)
	turns: {
		title: 'Turns',
		group: { between: 'Between songs' },
		grabs: { label: 'Up for grabs' },
		skip: { label: 'Who can skip a song' },
		limit: {
			label: 'Songs in queue',
			hint: 'per person',
			none: 'No limit',
			fewer: 'Fewer songs in queue',
			more: 'More songs in queue'
		},
		grace: { label: 'Skip a quiet phone after', hint: 'Their turn moves later', min: (m: number) => `${m} min` },
		// #5161: the TV's call for a singer with no Start; 0 plays the song at once.
		call: {
			label: 'Wait for an answer',
			off: 'Off',
			sec: (s: number) => `${s} s`,
			shorter: 'Shorter wait',
			longer: 'Longer wait'
		}
	},
	// C-12 Crates (§8): the room's list, one row a crate ("Featured · 12", ENC-NGSET-006).
	crates: {
		caption: (n: number) => plural(n, 'song', 'songs'),
		featured: 'Featured',
		startTitle: 'Start from a starter',
		startBody: 'Guests see it at 3 ready songs.',
		starter: { duets: 'Duets', warmup: 'Warm-up', belters: 'Belters', lastcall: 'Last call' },
		newCrate: 'New crate',
		// ENC-NGSET-006 (settings-crates-new): New crate opens in its row, a Name field and Make; the field's label is
		// `playlist.name.label`.
		namePlaceholder: 'Power ballads',
		make: 'Make',
		made: (name: string) => `Made ${name}. Add songs next.`,
		making: 'Making…',
		loadFailed: "Crates didn't load"
	},
	// C-03 Sound and output; the title is the area row's (`room.areas.sound`), Yes is `room.check.heard`
	sound: {
		test: {
			heading: 'Test sound',
			playing: (where: string) => `Playing a short chime on the ${where}…`,
			playingShort: 'Playing…',
			askLine: (where: string) => `A short chime just played on the ${where}.`,
			noSound: 'No sound',
			noTitle: (where: string) => `No sound on the ${where}`,
			noBody: "Check the TV isn't muted.",
			again: 'Play the test sound again',
			play: 'Play a test sound',
			uncheckedTitle: 'Not checked yet',
			busy: 'The test plays between songs.'
		},
		lockedReason: 'The test is open on Ready for tonight.',
		group: { output: 'Output', every: 'Every song' },
		out: {
			label: 'Where sound plays',
			info: 'Pick the one plugged into the box.',
			// The choices read `room.check.tv.name`, `room.areas.soundValue.soundbar` and `room.areas.group.box`.
			// In sentences (R4C-08: never "the machine").
			where: { tv: 'TV speakers', soundbar: 'soundbar', box: "box's speaker" }
		},
		// The label and levels are /turn's (`turn.sound.guide`, `turn.guide`).
		guide: {
			info: "The singer's voice, quietly under theirs."
		}
	},
	// C-10 Everyone (ENC-NGSET-007): a row's second line is `singer.host`, `person.awayMin` or `inLine`
	people: {
		emptyTitle: 'Only you so far',
		showCode: 'Show the join code',
		you: (name: string) => `${name} (you)`,
		inLine: (n: number) => `${n} in line`
	},
	// C-13 Crate editor; Feature it's toasts and TV line are H-10's (`toast.crateFeatured`, `notice.crate`)
	crateEdit: {
		// ENC-NGSET-006 (settings-crate): the page's title; the crate's name is its Name row.
		title: 'Crate',
		fewTitle: 'Hidden from guests',
		fewBody: (r: number) => ` · ${r} of 3 ready`,
		moved: (title: string) => `Moved ${title}`,
		removed: (title: string, crate: string) => `Removed ${title} from ${crate}`,
		showHead: 'Show it',
		hide: 'Hide from guests',
		phase: 'Feature automatically at',
		never: 'Never',
		warmup: 'Warm-up',
		peak: 'Peak',
		late: 'Late',
		deleted: (name: string) => `Deleted ${name}`,
		gone: 'That crate was deleted.',
		libraryRemoved: (n: number) =>
			n === 1 ? '1 song was removed from the library' : `${n} songs were removed from the library`
	},
	// C-11 Person (ENC-NGSET-007). Make host's ask is `confirm.inRow.askedHost`, Remove's `confirm.inRow.remove`.
	person: {
		about: 'About',
		awayMin: (m: number) => `Away ${m} min`,
		can: (name: string) => `${name} can`,
		makeHost: 'Make host',
		remove: 'Remove from the room',
		toastRemoved: (name: string) => `Removed ${name} from the room`,
		gone: 'That person has left the room.'
	},
	// C-05 TV look: behind the lyrics. `savedOnTv` is C-04's too.
	behind: {
		title: 'Behind the lyrics',
		beat: 'Song colours',
		one: 'One colour',
		viz: 'Visualizer',
		nightHead: 'With the night',
		dimLate: 'Dim at late night',
		savedOnTv: 'Saved · on the TV now'
	},
	// C-06 TV look: on screen; `always` / `off` serve both segmented rows.
	tvScreen: {
		title: 'TV look: on screen',
		duringHead: 'During a song',
		progress: 'Progress bar',
		next: 'Who sings next',
		nextEnd: 'Near the end',
		always: 'Always',
		off: 'Off',
		cheersRow: 'Cheers on the TV',
		joinHead: 'Joining',
		qr: 'Join QR',
		codeHelp: (code: string) => `For phones that can't scan: ${code}`,
		nextPill: 'Next:',
		cheers: (n: number) => plural(n, 'cheer', 'cheers')
	},
	// ENC-NGSET-004 TV and sound (settings.md §5 settings-tv). The title is `hub.tvSound`, the pictures `behind`'s and
	// Guide voice `turn.sound.guide` with `turn.guide`'s steps, Huge `tvLyrics.size.huge` and Cheers `cheer.pickerTitle`.
	tvSound: {
		size: { label: 'Lyric size', big: 'Normal', bigger: 'Large' },
		lines: 'Lines',
		upNext: 'Up next',
		joinCode: 'Join code',
		sound: 'Sound',
		// #6172: the settings-tv mock's names for D-44's looks (`tvBehind`); the old C-05 page keeps `room.behind`'s,
		// whose Visualizer both use (`client/room/tv-sound.ts` `lookName`).
		looks: { beat: 'Picture', one: 'Colour' }
	},
	// C12 CheckRow: the words every check row shares, then each check's own (H-04 §8). The server composes a check's
	// `line` from these (D-13), so the phone, the TV and the admin read one sentence.
	// #4600: a check's name is its subject, never a claim, so the pill beside it is the only status.
	check: {
		tv: {
			name: 'TV',
			ok: (screen: string) => `${screen} is showing the party.`,
			// Lean: the phone shows this under the row's Details, not as its line (the Not ready pill says it).
			not: (address: string) => `Open ${address}/tv on the TV, then pair it from Screens.`,
			down: 'Lost connection',
			fix: 'Pair the TV'
		},
		sound: {
			name: 'Sound on the TV',
			ok: 'You heard the test sound.',
			not: 'Did you hear it?',
			fix: 'Play it again',
			/** Before the first chime (#5279): nothing heard yet to ask about. */
			first: 'Play the test sound'
		},
		join: {
			name: 'Phones joining',
			ok: 'Phones on this wifi can open the party.',
			// C-09's Add a screen note; the check row has no line of its own (lean) and opens `ask` under Details.
			not: "Phones can't open the party yet. The box's admin can set its address.",
			ask: "The box's admin can set the address phones open.",
			// #5273/#5274: the admin's own phone reads A-14's fix, until a phone joins from another machine.
			adminDetail: 'No join address. Set ENCORE_PUBLIC_ORIGIN, e.g. http://192.168.1.20:3000, and restart.',
			// DL-BLD-55: plain http never turns the check red; the admin reads this under Details.
			detail: 'Phones join over plain http. Some phone features (like buzzing) may not work.'
		},
		make: {
			name: 'Making new songs',
			// shortcut: H-04 has no line for a box with too few songs made to know the pace; this one until it does.
			ok: (min: number | null) =>
				min === null
					? 'New songs from online can be made here.'
					: `New songs from online take about ${min} min to get ready.`,
			not: 'Ready songs still play',
			detail: "The box isn't making songs: nothing is splitting voices or timing lyrics on it."
		},
		space: {
			name: 'Room for new songs',
			ok: (gb: string, n: number) => `${gb} GB free: room for about ${n} more songs.`,
			not: (gb: string) => `${gb} GB free`,
			detail: 'New songs can’t be saved soon.'
		},
		test: {
			name: 'Test song',
			ok: (title: string) => `${title} played on the TV with lyrics.`
		},
		pill: {
			ready: 'Ready',
			notReady: 'Not ready',
			needsYou: 'Needs you',
			checking: 'Checking…',
			skipped: 'Skipped'
		},
		heard: 'Yes, I heard it',
		playAgain: 'No, play it again',
		ask: (who: string) => `Ask ${who}`,
		// Each joins the row's line with " · " (lean): the pill is the status, the line only what's wrong.
		asked: (who: string, at: string) => `Asked ${who} ${at}`,
		askedAnon: (at: string) => `Asked the box's admin ${at}`,
		hiddenMine: 'Hidden here',
		/** The row head's name when it opens the check's Details (R5-71). */
		detailsLabel: (name: string) => `${name}, details`,
		/** The kit's DetailsRow gallery label. */
		details: 'Details',
		skipTonight: 'Skip for tonight',
		hideMine: 'Hide',
		hideMineLabel: 'Hide on my phone',
		showAgain: 'Show it again',
		open: (area: string) => `Open ${area}`,
		openAdmin: 'Open in Admin'
	},
	// H-03 / H-04 §8: the next step above the checks, before the party and once it's on
	next: {
		// Lean (#3548): no reason lines; the gating rule is the checks' (i) (`checks.details`).
		toFix: (n: number) => `${n} to fix`,
		startAnyway: 'Start the party anyway',
		start: 'Start the party',
		starting: 'Starting…'
	},
	checks: {
		heading: 'Ready for tonight',
		// R5-69: shown only once nothing is left to fix; before that the "N to fix" button says it.
		count: (ok: number, total: number) => `${ok} of ${total}`,
		/** The heading's (i), and what it opens. */
		howLabel: 'How checks work',
		details:
			'Guests can come in once TV and Phones joining are ready. The rest can wait. Checks keep running all night.',
		readyFold: (n: number) => `${n} ready`
	},
	// C-08 Screens (§8)
	screens: {
		main: 'Main',
		showsBoard: 'Up next board',
		/** Self-ruled: a screen not named yet (D-41 `name: null`) by its place in the list, as the old page did. */
		unnamed: (n: number) => `Screen ${n}`,
		inSync: 'In sync',
		outOfSync: 'Out of sync',
		syncing: 'Syncing…',
		reconnecting: 'Reconnecting',
		notConnected: 'Not connected',
		tvDown: 'The TV lost its connection.',
		reload: 'Reload the TV',
		pairLine: (addr: string) => `Open ${addr}/tv on the TV. It shows a 4-digit code to type here.`,
		behind: (s: number) => `${s.toFixed(1)} s behind the TV`,
		fix: 'Fix',
		onlyTv: 'Only the TV',
		goneHead: 'Taken out tonight',
		goneHelp: 'It shows the join page until someone lets it back in',
		letBack: 'Let it back in',
		toastSynced: (n: string) => `${n} is in sync again.`,
		toastReloading: 'Reloading the TV…',
		toastTvBack: 'The TV is back.',
		toastRemoved: (n: string) => `Removed ${n}`,
		toastBack: (n: string) => `${n} is back in the party.`
	},
	// C-08's open row (ENC-NGSET-005, settings.md §5); its Name and Save are `playlist.name.label` and `you.name.save`.
	screen: {
		shows: 'Show',
		all: 'Lyrics and line',
		board: 'Up next',
		words: 'Lyrics',
		mainNote: "The main TV can't be forgotten.",
		forget: 'Forget this screen',
		forgetAsk: (name: string) => `Forget ${name}?`,
		keep: 'Keep',
		forgetAct: 'Forget',
		toastSaved: (name: string, x: string) => `Saved ${name}. Shows: ${x}.`
	},
	// C-14 Add songs to a crate (§8).
	addSongs: {
		title: (crate: string) => `Add songs to ${crate}`,
		// The field's placeholder is G-06's (`search.placeholder`); its name is this, never shown.
		searchLabel: 'Search songs to add',
		history: 'Loved and sung tonight',
		matches: 'Matches',
		groupLabel: 'Songs to add',
		needsPrep: 'needs prep',
		cant: "can't make tonight",
		held: 'on hold',
		none: "No songs match. Try the artist's name.",
		// C-13's dashed ＋ row that pushes this page (ENC-NGSET-006).
		add: 'Add songs',
		// A row's round ＋, and the same button once its song is in (settings-crate-add).
		addOne: (title: string) => `Add ${title}`,
		addedOne: (title: string) => `${title} is in`,
		added: (n: number, crate: string) => `Added ${plural(n, 'song', 'songs')} to ${crate}`
	}
} as const;
