// ENC-NGW-001: the wide canvas's own words (wide.md §5). Everything else on it is the phone's.
import { plural } from '../format';

export const wide = {
	search: (name: string) => `What’ll you sing, ${name}?`,
	/** ENC-NGW-007: Search in place, in the next-gen Search's words (search.md §5), which the phone takes up with
	 *  ENC-NGSR-001 and -002; its chip heads and paused line are `search.recent`, `search.tonight` and
	 *  `search.paused`, the phone's now too. */
	find: {
		noMatch: (q: string) => `No match for "${q}"`,
		try: 'Try',
		error: "Search didn't load",
		/** The chip row's lead after Songs (`playlist.page.songs`), r6 spot-search. */
		artists: 'Artists',
		/** A banned song, as the toast (r6 spot-banned); its action is `line.minePick`. */
		banned: 'Not tonight: banned here'
	},
	roomLabel: (n: number) => `Room · ${n} here`,
	line: 'Line',
	foldLine: 'Collapse Line',
	openLine: 'Open Line',
	/** ENC-NGW-002 (F-101): every Add's toast on the canvas, with See. */
	added: (round: number) => `Added · round ${round}`,
	see: 'See',
	yours: 'Yours',
	/** Surprise me's pick in place (AT-W-21). */
	anotherOne: 'Another one',
	queueIt: 'Queue it',
	/** The Tonight bar for a screen reader: your songs by their place in the line. */
	tonightSr: (places: readonly number[]) =>
		places.length ? `Your songs are ${places.join(', ')} in line` : 'None of your songs are in line',
	/** ENC-NGW-003: the band's song and its ⌃, each named for Now in place. */
	bandSong: (title: string) => `${title}. Open Now`,
	now: 'Now',
	/** Under 64em the band's Guide is one pill; Now has the switch. */
	guidePill: (level: string) => `Guide · ${level}`,
	guideChange: (level: string) => `Guide: ${level}. Change`,
	/** ENC-NGW-012 (NEW-02): the band's Range readout (`turn.sound.rangeValue`), named for Now in place. */
	rangeOpen: (low: string, high: string) => `Range ${low} to ${high}. Open Now`,
	/** ENC-NGW-004: the band's turn shapes (wide.md "The band is the turn"). Each is a big line and a small one. */
	turn: {
		/** "Purple Rain · after Zombie · ~2 min": the song playing and the wait are left out when not known. */
		next: (title: string, live: string, min: number | null) =>
			[title, live && `after ${live}`, min !== null && `~${min} min`].filter(Boolean).join(' · '),
		prep: (title: string, live: string) => `Getting ${title} ready` + (live ? ` · after ${live}` : ''),
		notYet: 'Not yet',
		/** The count is its own node (bold), so the line comes back in parts around it. */
		startsIn: (title: string) => `${title} · starts in `,
		startNow: 'Start now',
		singingLeft: (time: string) => `You · ${time} left`,
		/** The Line's head row while you sing (wide.md §4, the Line agrees with the band). */
		youSinging: 'You · singing',
		skip: 'Skip (ends your song)',
		endAsk: (title: string) => `End ${title}?`,
		stillCounts: 'It still counts',
		keepSinging: 'Keep singing',
		endIt: 'End it',
		cheers: (title: string, n: number) => (n ? `${title} · ${n} ${n === 1 ? 'cheer' : 'cheers'}` : title),
		failed: "Couldn't play",
		keptSpot: (title: string) => `${title} · you keep your spot`,
		sing: (title: string) => `Sing ${title}`,
		// ENC-NGNOW-004 (#5906): Now's own turn lines, which leave out the song that plays (its row is above).
		/** #6237: your turn starts once the song playing ends. */
		upAfter: "You're up after this",
		endsIn: (title: string, time: string) => `${title} ends in ${time}`,
		startsSoon: 'starts in ',
		stillMaking: 'Still getting your song ready.'
	},
	/** AT-W-30 (F-12): Home shelves, a row in Profile on the canvas. Each shelf can go from this phone's home; a crate
	 *  shelf's Feature row is the host's. */
	shelves: {
		title: 'Home shelves',
		show: 'Show on home',
		justHere: 'Just on this device',
		feature: 'Feature on every phone'
	},
	/** ENC-NGW-009: the Room view in the centre. */
	room: {
		here: (room: string, n: number) => `${room} · ${n} here`,
		share: 'Share link'
	},
	/** ENC-NGW-005: the Line's own words. */
	mine: 'Mine',
	thisRound: 'This round',
	lastCall: (n: number) => `Last call · ${plural(n, 'song', 'songs')} left`,
	lockedLine: (host: string) => `${host} locked the line`,
	lock: 'Lock',
	decline: 'Decline',
	inviteSub: (title: string, min: number | null) => (min == null ? title : `${title} · ~${min} min`)
} as const;
