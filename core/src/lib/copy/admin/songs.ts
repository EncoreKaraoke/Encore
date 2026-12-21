// The Songs screens' words: A-11 Library, A-12 Song fix, A-22 Tag songs and A-26 Banned songs. en-admin.ts puts them
// under `t.admin`; admin code imports `t` from there (AR-37a).
import { byArtist } from '../format';

// A-22 Tag songs (a P2 stub): the songs' tags, read only; tagging by hand is the Later part.
export const tags = {
	sub: 'The moods and genres your songs carry.',
	later: 'Later',
	none: 'No song has tags yet',
	more: (n: number) => `And ${n} more`
} as const;

// A-12 §8 Song fix (#2090).
export const songFix = {
	back: 'Library',
	which: {
		title: 'Which lyrics',
		lrclib: 'LRCLIB, synced',
		captions: 'Captions from the video',
		asr: 'Heard by Whisper'
	},
	timing: {
		title: 'Timing',
		label: 'Move all the words',
		earlier: 'Earlier',
		later: 'Later',
		value: (tenths: number) => `${tenths > 0 ? '+' : tenths < 0 ? '−' : ''}${(Math.abs(tenths) / 10).toFixed(1)} s`
	},
	words: {
		title: 'Fix the words',
		line: (n: number) => `Line ${n}`,
		showAll: (n: number) => `Show all ${n} lines`,
		// #3544: a song with no lyrics says why, and takes a pasted sheet the worker times.
		why: {
			'asr-offline': "No lyrics: the karaoke maker was offline, so it couldn't listen for the words.",
			'asr-babble': "No lyrics: the karaoke maker couldn't make out the words.",
			none: 'No lyrics found for this song.'
		},
		paste: 'Paste the lyrics',
		pasteHint: 'One line per sung line'
	},
	save: 'Save the lyrics',
	saving: 'Saving…',
	discard: 'Discard changes',
	changeToSave: 'Change something to save',
	// §5 Dirty: leaving with an unsaved draft.
	leave: {
		title: 'Leave without saving?',
		body: 'Your changes to the lyrics will be lost.',
		yes: 'Leave'
	},
	saved: 'Lyrics saved',
	noLyrics: 'No lyrics yet.',
	/** Timing's reason when there is no source to pick: the paste is the way in. */
	noLyricsNoSource: 'Paste them below, or re-make the lyrics.',
	loadError: "This song didn't load.",
	retry: 'Try again',
	sub: (artist: string, len: string, madeWith: string) => [artist, len, madeWith].filter(Boolean).join(' · '),
	state: {
		ready: 'Ready',
		prep: 'Made when picked (~2 min)',
		cant: "Couldn't be made",
		making: 'Being made',
		waiting: 'Waiting',
		held: 'On hold'
	},
	madeWith: {
		done: (m: string, w: string) => `${m} on ${w}`,
		align: (w: string) => ` · lyrics on ${w}`,
		unknown: 'Made before the job log'
	},
	report: {
		title: (name: string, what: string) => `${name} reported: ${what}`,
		line: (l: string | undefined, note: string | undefined, ago: string) =>
			[l ? `At "${l}".` : '', note ?? '', ago].filter(Boolean).join(' ')
	},
	remake: {
		title: 'Make it again',
		using: 'Using',
		sound: 'Re-make the sound',
		lyrics: 'Re-make the lyrics',
		queued: 'Re-make queued',
		queuedHeld: 'Re-make queued · waits for a worker',
		noWorker: 'No worker online. Re-makes wait until one is.'
	},
	song: {
		title: 'This song',
		rename: 'Rename',
		keep: 'Keep',
		keepHelp: 'Never cleared to save space',
		log: 'Song making log',
		delete: 'Delete from the library'
	},
	renameSheet: { title: 'Rename song', label: 'Title', save: 'Save' },
	renamed: 'Renamed',
	kept: 'Kept',
	notKept: 'No longer kept',
	del: {
		title: (title: string) => `Delete ${title}?`,
		body: 'Its files go, and it leaves every line, crate and playlist.',
		yes: 'Delete song',
		done: (title: string) => `Deleted ${title}`,
		// #4994: the server's refusals, said as what to do.
		kept: "Can't delete a kept song · Turn Keep off first",
		queued: "Can't delete it while it's in tonight's line"
	},
	failed: "Couldn't save · Try again",
	gone: 'Not in the library',
	// §7 `409 stale`: another admin saved first; Reload reads their lyrics over the draft.
	stale: 'Someone else changed these lyrics.',
	reload: 'Reload',
	/** The page's own name, the title while there is no song to name it. */
	title: 'Song fix'
} as const;

// A-26 Banned songs (#2282): spec §8, less text (the built-in line and the empty state drop what a chip or a
// button already says).
export const banned = {
	title: 'Banned songs',
	sub: 'Nobody can queue these',
	group: 'Banned on this box',
	rule: 'Matches title and artist, so live and remastered versions count',
	builtin: 'Built in',
	builtinSub: 'Has its own line',
	builtinAllowedSub: 'Anyone can queue it',
	allow: 'Allow',
	allowLabel: (title: string) => `Allow ${title}`,
	// "else": the card sits under the built-in row (DL-BLD-83, #4896).
	empty: 'Nothing else banned. Brave.',
	add: 'Add a song',
	ban: 'Ban',
	banLabel: (title: string, artist: string) => `Ban ${byArtist(title, artist)}`,
	banned: 'Banned',
	removeWord: 'Remove',
	remove: (title: string, artist: string) => `Remove ${byArtist(title, artist)} from banned songs`,
	search: {
		placeholder: 'Song or artist',
		noMatch: (q: string) => `No song in the library matches "${q}".`
	},
	toast: {
		banned: (title: string) => `${title} is banned`,
		allowed: (title: string) => `${title} is allowed again`
	},
	full: "That's the most this box can ban (200).",
	lines: {
		group: 'What the phone says',
		helper: 'One at random for your bans',
		label: 'New line',
		placeholder: 'Write a new line',
		add: 'Add line',
		removeLine: (line: string) => `Remove “${line}”`,
		lastOne: 'The phone needs at least one line.',
		reset: 'Back to the default lines',
		resetConfirm: {
			title: 'Use the default lines?',
			body: 'Your own lines are replaced with the 8 defaults.',
			yes: 'Use the defaults'
		},
		toast: { added: 'Line added', removed: 'Line removed', reset: 'Back to the 8 default lines' }
	},
	lineBad: 'Lines can be 1 to 60 characters.',
	linesFull: "That's the most lines the phone can have (50).",
	loadFailed: "Couldn't load this",
	retry: 'Try again',
	failed: "Couldn't save · Try again"
} as const;

// A-11 (#2893, the seed): the old Ready shelf's Manage; the rest of the screen comes in phase 7.
export const library = {
	title: 'Library',
	// A-11 §8.
	sub: (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`,
	viewLabel: 'View',
	view: { songs: 'Songs', reports: (n: number) => `Lyrics reports (${n})` },
	find: 'Find a song',
	placeholder: 'Song or artist',
	rescan: 'Look for new files',
	rescanning: 'Looking…',
	rescanFound: (n: number) => `Found ${n} new ${n === 1 ? 'file' : 'files'}`,
	rescanSkipped: (names: readonly string[]) =>
		`${names.length === 1 ? "1 file couldn't" : `${names.length} files couldn't`} be read: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ', …' : ''}`,
	rescanNone: 'No new files',
	filterLabel: 'Filter',
	filter: { all: 'All', problem: 'Needs a fix', making: 'Being made', kept: 'Kept' },
	meta: (artist: string, len: string, mb: number) => [artist, len, `${mb} MB`].filter(Boolean).join(' · '),
	kept: 'Kept',
	noLyrics: 'No lyrics',
	reports: (n: number) => `${n} lyrics ${n === 1 ? 'report' : 'reports'}`,
	log: 'Log',
	noMatch: (q: string) => `No songs match "${q}"`,
	noneFilter: 'No songs in this filter',
	empty: 'No songs yet',
	reportsNone: 'No open reports',
	report: {
		title: (song: string, what: string) => `${song} · ${what}`,
		line: (l: string) => `Line: "${l}"`,
		fix: 'Fix the lyrics',
		dismiss: 'Not a problem',
		closed: 'Report closed'
	},
	loadError: "Couldn't load this",
	retry: 'Try again',
	failed: "That didn't work. Try again.",
	offline: "You're offline",
	more: 'Show more',
	undo: 'Undo'
} as const;
