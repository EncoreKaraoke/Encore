// The host's words, shared with the room hub (C-01 to C-03, C-22 to C-25, H-03 to H-10; C13 lock). en.ts puts them
// into `en`.
import { plural } from '../format';

// ── Host and room-hub shared (C-01 to C-03, C-22 to C-25, H-03 to H-10; C13 lock) ──
export const host = {
	ask: (host: string) => `Ask ${host}`,
	// C-22 Take host. The rows' leads are bold, so each row is its lead and the rest.
	take: {
		title: 'Take host?',
		// #4654: one sentence, the quiet-phone rule (R5-133), which no other screen shows; Host controls shows
		// the locks and Hand it over.
		quietLift: (n: number) => `Locks lift if your phone is quiet for ${n} min.`,
		yes: 'Take host',
		otherTitle: (host: string) => `${host} is the host`,
		locked: (host: string, n: number) => `${host} locked ${plural(n, 'room control', 'room controls')}`,
		nothingLocked: 'Nothing is locked',
		youTitle: "You're the host",
		youBody: (time: string) => `Since ${time}`,
		openControls: 'Open Host controls',
		beingHost: 'being the host'
	},
	badge: 'HOST',
	// C-23 Host controls. A plate whose start is bold is its lead and the rest.
	ctl: {
		title: 'Host controls',
		// Lean (#3548): one status line, "You're the host · since 22:35 · 1 of 10 locked".
		youAre: (time: string) => ({ lead: "You're the host", text: ` · since ${time} · ` }),
		nLocked: (n: number, total: number) => `${n} of ${total} locked`,
		nothingLocked: 'Nothing locked',
		pending: (name: string) => ({ lead: `Waiting for ${name} to accept.`, text: '' }),
		// C-11's Make host reason; Host controls' own row says it with the pending plate (R5-62).
		handWaiting: 'An invite is waiting for an answer',
		// Hand over host's reason with nobody else here (C-23 §11).
		handNobody: 'Nobody else is here',
		groupLocks: 'Lock room controls',
		allLabel: 'Lock everything',
		// R5-61: a switch says what it stops; C-24's sheet titles keep the control's own label.
		lockLabel: (control: string): string | undefined =>
			({ line: 'Editing the line', people: 'Removing people' })[control],
		// ENC-NGSET-008 Who can do what: the two rows not named by their control's label.
		whoLabel: (row: string): string | undefined => ({ settings: 'Change settings', people: 'Remove people' })[row],
		locksNote: (me: string) =>
			`Guests still see a locked control, with a lock and “Ask ${me}”. It's a friendly “please don't touch”, not a password.`,
		waiting: (n: number) => `${n} waiting`,
		announceLocked: (label: string) => `Locked ${label}`,
		announceUnlocked: (label: string) => `Unlocked ${label}`,
		nobody: 'Nobody is the host'
	},
	// C-23's Hand over host sheet
	hand: {
		title: 'Hand over host',
		here: 'here'
	},
	control: {
		skip: { label: 'Skip', hint: "Skip anyone's song" },
		playback: { label: 'Pause and restart', hint: "The song that's playing" },
		sound: { label: 'Key and guide', hint: "The key and guide of anyone's song" },
		line: { label: 'The line', hint: "Move or remove anyone's song" },
		settings: {
			label: 'Turns and TV look',
			hint: 'Who can skip, songs per guest, lyrics, behind the lyrics, on screen, sound'
		},
		phases: { label: 'Night phases', hint: 'Pick a phase, or let it switch' },
		crates: { label: 'Crates', hint: 'Make, edit and feature crates' },
		screens: { label: 'Screens', hint: 'Name, add or remove screens' },
		people: { label: 'People', hint: 'Remove someone from the room' },
		night: { label: 'End the night', hint: 'Ends it for everyone' }
	},
	// C-24 Locked by the host (C13 `lock`, C1d, C6)
	locked: {
		// ENC-NGSET-008 (AT-SET-23): a locked control's tap, in place of C-24's sheet.
		toast: (host: string) => `${host} locked this`,
		title: (label: string) => `${label} is locked`,
		// Not on C-24's sheet (R5-68). The refused-op toast and the hub's and Screens' own locked sheets still say it.
		body: (host: string) => `${host} locked it. Your own songs still work.`,
		// "{lead} · {unlocks}{mins}" with the lead and the minutes bold, as the prototype's plate (R5-135).
		quiet: {
			lead: (host: string) => `${host}'s phone is quiet`,
			unlocks: 'unlocks in ',
			mins: (n: number) => `${n} min`
		},
		openTitle: (label: string) => `${label} is open`,
		openBody: (host: string) => `Anyone can change this now. ${host} hasn't locked it.`,
		openNobody: 'Anyone can change this now. Nobody is the host.',
		plateLead: (host: string) => `${host} is the host`,
		// C-24 shape F, the line under the bold `plateLead`: the page's label as written ("Turns locked"); under Lock
		// everything it is `allPlate`. The plate's own Ask button names the host, so the line doesn't.
		plateBody: (label: string) => `${label} locked`,
		// R5-135: a quiet host's countdown, after the line on the same line.
		plateQuiet: (n: number) => ` · unlocks\u00a0in\u00a0${n}\u00a0min`,
		allPlate: 'Everything locked',
		tag: 'Locked',
		by: (host: string) => `Locked by ${host}`,
		aria: (label: string, host: string) => `${label}: locked by ${host}. Ask ${host}`
	},
	// C-25 Become host? A row or line with a bold part is its lead and the rest.
	invite: {
		thirty: (name: string) => `The host invite from ${name} expires in 30 seconds.`,
		title: 'Become the host?',
		// Lean (R5-66): read by screen readers as the sheet's description, not shown.
		question: (name: string) => `${name} wants to make you the host`,
		locked: (name: string, n: number) => `${name} locked ${plural(n, 'control', 'controls')}`,
		accept: 'Accept',
		noThanks: 'No thanks',
		expiredTitle: 'This invite expired'
	},
	endNight: {
		// R5-53: no audience count. A zero count is left out (#5279): "2 songs · 2 singers", not "· 0 cheers".
		nightLine: (r: { songs: number; singers: number; cheers: number }) =>
			[
				r.songs && plural(r.songs, 'song', 'songs'),
				r.singers && plural(r.singers, 'singer', 'singers'),
				// DL-BLD-317: "1 cheer", as C-06's count.
				r.cheers && plural(r.cheers, 'cheer', 'cheers')
			]
				.filter(Boolean)
				.join(' · ')
	}
} as const;
