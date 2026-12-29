// A singer's turn: C7 the singer chip, C8 key and guide, E4 Turns (G-22 to G-28) and duets. en.ts puts them into
// `en`.
import { people } from './helpers';

// ── C7 · Singer chip and colour slots ──
// shortcut: C7 names these words but no spec gives them keys; ENC-DS (C7) may rename them in this group.
export const singer = {
	you: 'You',
	host: 'Host',
	away: 'Away',
	more: (n: number) => `+ ${n} more`
} as const;

// ── C8 · Key stepper and guide switch (G-23 §8) ──
export const turn = {
	key: {
		down: 'Key down',
		up: 'Key up',
		value: (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0'),
		name: ['much lower', 'lower', 'lower', 'a bit lower', 'original', 'a bit higher', 'higher', 'higher', 'much higher']
	},
	guide: { off: 'Off', low: 'Low', full: 'Full' },
	// #5489: the fine level behind Off / Low / Full (owner ruling: power options in a submenu).
	guideMore: 'More guide levels',
	guideLevel: 'Guide level',
	guidePct: (n: number) => `${n}%`,
	// E4 · Turns (G-22 to G-28). #4656: moving your turn back one is Wait a turn everywhere (`line.menuLater`).
	singSolo: 'Sing it solo',
	leave: 'Leave the line',
	// 03 D-07: a joined partner's way out of the duet (`duet.leave`), in Leave the line's place (#5339).
	dropOut: 'I drop out',
	getBackIn: 'Get back in line',
	imReady: "I'm ready",
	notReady: "I'm not ready after all",
	outTitle: "You're out of the line",
	// G-24 You're up
	up: {
		label: "You're up",
		title: (name: string) => `You're up, ${name}!`,
		titleDuet: (name: string, mate: string) => `You're up, ${name} and ${mate}!`,
		withMate: (mate: string) => `with ${mate}`,
		setNow: (key: string, keyName: string, guide: string) => `Key ${key} (${keyName}) · guide ${guide}`,
		start: 'Start',
		// The number is its own node (bold, tabular), so the sentence comes back in parts around it.
		countdown: (n: number) => ['Starts by itself in ', String(n), ''] as const,
		/** The live region's words, said once (R5-32): the number on screen counts down without them. */
		countdownSr: (n: number) => `Starts by itself in ${n} ${n === 1 ? 'second' : 'seconds'}`,
		// DL-OWN-22: the song already plays its lead-in; the count is to the first sung line.
		leadIn: (n: number) => ['Sing in ', String(n), ''] as const,
		leadInSr: (n: number) => `Sing in ${n} ${n === 1 ? 'second' : 'seconds'}`,
		waitingConn: 'Waiting for the connection…',
		partnerTitle: (mate: string) => `${mate} isn't ready.`,
		moveLater: 'Move us later',
		// now.md now-up-partner: Now's Start with the partner away (the song starts; the duet stays).
		startAnyway: 'Start anyway'
	},
	// G-24 Singing (End song, Restart and the report reuse room.playback, confirm.endSong and song.report)
	singing: {
		label: 'Singing',
		tag: "You're singing",
		paused: (name: string) => `Paused by ${name}`,
		restartAsk: (title: string) => `Start ${title} again from the top?`,
		keepGoing: 'Keep going',
		both: 'Both',
		partPrefix: (name: string) => `${name}: `,
		noLyrics: 'No lyrics for this one. Sing your heart out'
	},
	// #5676 (G-24 §8, shared with H-05's strip): a break in the lyrics and its Skip.
	gap: {
		instrumental: 'Instrumental',
		skip: { intro: 'Skip intro', solo: 'Skip solo', outro: 'Skip outro' }
	},
	// G-26 Sound: key and guide, a sheet over Singing
	sound: {
		title: 'Key and guide',
		label: 'Sound: key and guide',
		key: 'Key',
		guide: 'Guide voice',
		// ENC-NGNOW-002: Now's row says Key and Guide; locked, it names whose controls they are (now-locked).
		guideShort: 'Guide',
		lockedBy: (host: string) => `${host}'s controls`,
		// NEW-02 (ENC-NGBE-010): the Range row, "G#3–C5", and the open bar's span.
		range: 'Range',
		rangeValue: (low: string, high: string) => `${low}–${high}`,
		rangeAria: (low: string, high: string) => `Range ${low} to ${high}`,
		octaves: (n: number) => `${n} oct`,
		// The open bar's band word is drawn; a screen reader hears it before the span.
		rangeBand: (band: string) => `${band}, `,
		// R5-36: the (i) popover's sentence on Guide voice.
		guideHint: 'The singer, quietly underneath you.',
		remember: (title: string) => `We'll use these next time you sing ${title}.`,
		keyOff: 'Key change is off on this TV.',
		guideOff: 'This song has no guide voice.'
	},
	// G-24 after-song (the names line is cheer.names)
	after: {
		label: 'After your song',
		niceOne: (name: string) => `Nice one, ${name}`,
		thanks: (name: string) => `Thanks for singing, ${name}`,
		cheered: (n: number, title: string) => `${people(n)} cheered ${title}`,
		done: (title: string) => `${title} is done`,
		endedEarly: (title: string) => `${title} ended early`,
		nextSong: (place: string) => `Your next song · you're ${place}`
	},
	// G-22 Waiting (Wait a turn, out of the line and Get back in line are turn.* above)
	waiting: {
		label: 'Your turn',
		// The title is its own bold node, so the line comes back in parts around it.
		yourSong: 'Your song: ',
		with: (name: string) => ` with ${name}`,
		inLine: 'in line',
		eta: (min: number) => [' · about ', String(min), ' min'] as const,
		beforeYou: 'Before you',
		// DL-BLD-81: a packed list's last row, for the rows that don't fit above the actions; opens The line.
		more: (n: number) => `+${n} more before you`,
		nowSinging: 'Now singing',
		you: 'YOU',
		// R5-28: the first-run coach mark, once per phone.
		coach: "We'll buzz you. Put your phone down.",
		coachOk: 'Got it',
		noneTitle: "You're not in the line yet"
	},
	// G-23 On deck (I'm ready, Sing it solo, Leave the line and Wait a turn are turn.* above; Key and Guide
	// voice are turn.sound's)
	deck: {
		label: 'On deck',
		// R5-30: the singer on stage is on the Now bar right below, so the line names only the song.
		after: (title: string) => `After ${title}`,
		about: (min: number) => ` · about ${min} min`,
		asap: 'As soon as the TV is ready',
		together: 'sing it together',
		noPartner: 'No partner yet.',
		readyTag: (name: string) => `Ready. Waiting for ${name}`,
		readyTagTv: 'Ready. Waiting for the TV',
		// #4514: the box made the song in this key, so the TV plays it pre-shifted.
		keyReady: (key: number) => `${key > 0 ? '+' : '−'}${Math.abs(key)} ready`,
		// #5645: a TV that can't change the key plays only a key the box made, so On deck says how that's going.
		keyMaking: (key: number) => `${key > 0 ? '+' : '−'}${Math.abs(key)} · making`,
		keyUnmade: (key: number) => `Can't make ${key > 0 ? '+' : '−'}${Math.abs(key)}`,
		prepTitle: 'Still getting your song ready',
		prepSingOther: 'Sing another'
	},
	// G-25 Song didn't play (R5-33: no admin line, the admin hears on A-06)
	fail: {
		label: "Song didn't play",
		title: (name: string) => `Hold on, ${name}`,
		// The plate's bold line, then the plain one (the #2768 review: the buttons say "pick another").
		plateLead: 'Your song couldn’t play.',
		plateBody: 'You keep your spot.',
		// The same plate On deck, when your next song can't be made (D-11) or waits for a maker (D-12).
		cantLead: 'Can’t make your song.',
		heldLead: 'Can’t make songs right now.',
		singInstead: (title: string) => `Sing ${title} instead`,
		pickAnother: 'Pick another song',
		retry: 'Try this one again'
	},
	// ENC-NGNOW-005 (now.md yoursong-*): Your song, the page your own queued song pushes. Sing it with someone is
	// `duet.who.label`, Remove from the line `line.menuRemoveFromLine`.
	yours: {
		title: 'Your song',
		open: (title: string) => `Your song, ${title}`,
		later: 'Let others go first',
		laterSub: 'Move me down one',
		swap: 'Swap for another song',
		swapSub: 'You keep your spot',
		save: 'Save to a playlist',
		// ENC-NGW-008 (wide.md yoursong-remove / leave): the canvas asks in place.
		removeAsk: (title: string) => `Remove ${title}?`,
		leaveAsk: 'Leave the line? Songs kept',
		leaveYes: 'Leave',
		// AT-NOW-12: a key or guide set here is the queued turn's own, for when it plays.
		saved: 'Saved for when your song plays',
		gone: 'This song isn’t in the line any more.',
		notYours: 'This isn’t one of your songs.'
	}
} as const;

export const duet = {
	expired: 'That invite ran out.',
	// G-28 Sing together: who to ask, and the invite's answer.
	who: {
		title: 'Sing it with…',
		label: 'Sing it with someone',
		sub: (title: string, artist: string) => (artist ? `${title} · ${artist}` : title),
		group: 'Who with',
		open: 'Open: anyone can join',
		send: (name: string) => `Send invite to ${name}`,
		postOpen: 'Post it as open',
		empty: 'Nobody else is here yet',
		// ENC-NGSR-004: the pushed page's line under a name, for someone in the room and not away.
		here: 'here now'
	},
	invite: {
		title: (name: string) => `${name} wants to sing with you`,
		label: (name: string) => `Duet invite from ${name}`,
		/** `ord` is drawn bold between the two parts. */
		when: (name: string, min: number) => [`${name} is `, ` in line, about ${min} min`] as const,
		yes: (name: string) => `Sing with ${name}`,
		no: 'Not this time',
		// DL-BLD-82: the title alone (noneBody cut, it repeated it).
		noneTitle: 'No invites right now'
	},
	askElse: 'Ask someone else'
} as const;
