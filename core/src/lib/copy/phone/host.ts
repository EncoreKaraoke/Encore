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
		allLabel: 'Lock everything',
		// ENC-NGSET-008 Who can do what: the two rows not named by their control's label.
		whoLabel: (row: string): string | undefined => ({ settings: 'Change settings', people: 'Remove people' })[row],
		announceLocked: (label: string) => `Locked ${label}`,
		announceUnlocked: (label: string) => `Unlocked ${label}`,
		nobody: 'Nobody is the host'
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
		// The refused-op toast's line (op-words).
		body: (host: string) => `${host} locked it. Your own songs still work.`,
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
