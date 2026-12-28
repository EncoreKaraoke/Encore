// E1 Join (G-01 to G-04, S-11), C1 Now bar, the drawer, C6 the line and C10 cheers. en.ts puts them together into
// `en`.
import { ord, plural } from '../format';
import { checks, controls, people } from './helpers';

// With no names to give (they lag the count), just the count: never "cheered ·  just now".
const rippleRest = (names: string) => (names ? ` cheered · ${names} just now` : ' cheered');
/** The pill name's status sentence, or nothing when there is none (#5149: no ". ."). */
const said = (status: string) => (status ? ` ${status}.` : '');

// ── E1 · Join (G-01 to G-04, S-11) ──
export const join = {
	name: {
		joining: "You're joining",
		here: (n: number, singer?: string) => people(n) + ' here' + (singer ? ` · ${singer} is singing` : ''),
		// #4651: the field has no placeholder; its label says it.
		label: 'Your name',
		changeColour: 'Change colour',
		cta: "I'm in",
		needName: 'Type a name first',
		clashTitle: (n: string) => `Is that you, ${n}?`,
		clashBody: (n: string) => `Someone called ${n} is already here tonight.`,
		clashMe: "That's me",
		clashOther: "I'm someone else",
		clashAdded: 'Added a letter',
		// "That's me" on a phone kept as someone else joins as them (the #2521 review): new string, no prototype text.
		joinedAs: (n: string) => `You're in as ${n}`
	},
	colour: {
		title: (n: string) => `Change colour, ${n}`,
		group: 'Your colour',
		names: ['Pink', 'Cyan', 'Orange', 'Lilac', 'Lime', 'Gold', 'Tomato', 'Sky', 'Mint', 'Violet'],
		slotLabel: (c: string, who?: string) => (who ? `${c}, ${who} has it too` : c)
	},
	finding: {
		title: 'Finding the party…',
		body: (p: string) => `Looking for ${p}`,
		slowTitle: 'Still looking…',
		typeCode: 'Type the room code',
		sr: 'Finding the party'
	},
	ended: {
		title: 'This party has ended',
		scan: 'Scan the TV again',
		typeCode: 'Type a room code'
	},
	code: {
		label: 'Room code',
		// R5-04: a format example; screen readers hear `format`.
		placeholder: 'ABCD 12',
		format: '4 letters, then 2 numbers',
		cta: 'Find the party',
		needCode: 'Type the whole code',
		wrongTitle: 'No party with that code',
		wrongBody: 'Check the code on the TV and try again.',
		expiredTitle: 'That code has changed',
		expiredBody: 'Scan the TV again.'
	},
	back: {
		title: (n: string) => `Hi again, ${n}`,
		cta: 'Start singing'
	},
	login: {
		title: 'Log in on this phone',
		password: 'Password',
		cta: 'Log in',
		busy: 'Logging in…',
		errorBody: 'Passwords are case-sensitive.',
		needBoth: 'Type your name and password.',
		done: (n: string) => `Logged in as ${n}. Your playlists are here.`,
		// The admin's one-time code (POST /api/account/reset), G-04 §3, §5–§8 (EncoreUI-Assets#6). The link opens the
		// step and is its title.
		reset: 'Use a reset code',
		code: 'Reset code',
		newPassword: 'New password',
		resetCta: 'Set password',
		needAll: 'Type your name, the code and a new password.',
		wrongCode: 'Wrong name or code',
		// §8: only the box's admin makes codes (A-18).
		wrongCodeBody: "Ask the box's admin for a new code.",
		// The server's refusal of the new password (a 400): too short, or too easy (`passwordProblem`).
		pwShort: (min: number) => `Use ${min} letters or more.`,
		pwWeak: 'That password is too easy to guess',
		backToLogin: 'Log in with a password'
	},
	// S-11 Party is full. `n` is always the server's cap (R7); lean (R5-09) names no room.
	full: {
		title: 'This party is full',
		body: (n: number) => `It's full at ${plural(n, 'phone', 'phones')}. Try again in a minute.`
	}
} as const;

// ── C1 · Now bar (G-18, G-19, H-05) ──
export const nowbar = {
	tvReconnecting: 'TV reconnecting',
	// #4513: the TV's browser blocks its sound (T-07); only a press on the TV itself unlocks it.
	tvSoundOff: 'TV sound is off',
	pressOk: 'Press OK on the TV remote',
	notInLine: 'Not in line',
	// NG-037 (rules.md § Mini-player rule): line 2's status after the singer. `songs` are the songs before yours.
	inLine: (n: number, songs: number) => `You're ${ord(n)} · in ${plural(songs, 'song', 'songs')}`,
	youreNext: "You're next",
	nextSong: (title: string) => (title ? `You're next · ${title}` : "You're next"),
	upAfter: (time: string) => `${time} left · You're up after this`,
	upStarts: (sec: number) => `You're up · starts in ${sec}`,
	// ENC-NGSH-003: the You're up banner's line after "You're up": your song, and its count while it has one.
	upBanner: (title: string, sec?: number) => (sec === undefined ? title : `${title} · starts in ${sec}`),
	singingLeft: (time: string) => `You're singing · ${time} left`,
	niceOne: (title: string, place?: number) => (title && place ? `Nice one · ${title} is ${ord(place)}` : 'Nice one'),
	// Your song failed on stage (D-11): its spot in the line is kept for the swap.
	failedKept: "Couldn't play · spot kept",
	// Your song can't be made, so never played (D-11): the line row, the bar and the TV all say so.
	cantMake: "Can't make your song",
	// Your next song waits for a maker (D-12).
	held: "Held · can't make songs now",
	outKept: 'Out of the line · songs kept',
	nobody: "Nobody's singing",
	preParty: 'Party not started',
	setupToFix: (n: number) => `Setup: ${n} to fix`,
	readyToStart: 'Ready to start',
	paused: ' · Paused',
	getReady: 'Get ready',
	handleAria: 'Pull up: now playing, the line and the room',
	newReason: (reason: string) => `. New: ${reason}`,
	/** The pill's whole name: line 1, line 2, then where it goes (C-NOW-05). */
	pillAria: (line1: string, status: string, open: string) => `${line1}.${said(status)} ${open}`,
	/** NG-037: the bar, and the You're up banner, open Now, whatever plays. */
	openNow: 'Open Now',
	/** The pill name's sentence join, read but not shown. */
	join: '.',
	duet: (a: string, b: string) => `${a} + ${b}`,
	dot: {
		setup: (n: number) => `${n} setup ${checks(n)} to fix`,
		lock: (host: string, n: number, all: boolean) =>
			all ? `${host} locked every room control` : `${host} locked ${n} room ${controls(n)}`,
		up: (n: number) => `You moved up to ${ord(n)}`,
		invite: (name: string) => `${name} asked you to sing`,
		hostInvite: (name: string) => `${name} wants to make you the host`
	},
	hintLine: 'Pull up for the line',
	hintPlaying: "Pull up for what's playing",
	lineAndControls: 'Line and controls',
	next: (name: string) => `Next: ${name}`,
	left: (time: string) => `${time} left`
} as const;

// ── C1b-C1d · Drawer, NowCard, PlaybackRow (G-20, G-21, H-05, H-06) ──
export const drawer = {
	label: 'Now playing, the line and the room',
	closeHandle: 'Close. Or drag down',
	closePanel: 'Close the side panel',
	nowPlayingVh: 'Now playing',
	byline: (names: string, artist: string) => (artist ? `${names} · ${artist}` : names),
	upNext: (names: string, many: boolean) => `${names} ${many ? 'are' : 'is'} up next.`,
	setupFix: (n: number) => `Setup: ${n} to fix`,
	cardMoreAria: "Show the song's controls: reactions, Restart, Pause, Skip",
	progressAria: 'Song progress',
	pausedAt: (time: string) => `Paused · ${time}`,
	remaining: (time: string) => `−${time}`,
	roomHostVh: ": you're the host",
	roomFixVh: (n: number) => `: ${n} setup ${checks(n)} to fix`
} as const;

// ── C6 · The line and its rows (G-20, G-21, H-06, H-07) ──
// The line's title is its lock's label, `host.control.line.label`.
export const line = {
	everyone: 'Everyone',
	mine: (n: number) => `Mine (${n})`,
	locked: (host: string) => `${host}'s line`,
	// The name starts with the visible note (axe label-content-name-mismatch, WCAG 2.5.3).
	lockedAria: (host: string) => `${host}'s line, locked. Ask ${host}`,
	// S-05, lean (#3548): the banner says the rest.
	offlineMine: 'Saved on this phone',
	empty: 'No one in line yet.',
	grabAria: (title: string) => `Sing ${title}`,
	findSong: 'Find a song',
	mineEmpty: 'No songs yet.',
	out: 'Out of the line',
	outKept: 'Your songs are kept.',
	/** Some of your songs are out and some still in the line (#4727). */
	outSome: (n: number) => (n === 1 ? '1 song out' : `${n} songs out`),
	getBackIn: 'Get back in',
	addAnother: 'Add another song',
	invite: (name: string) => `${name} asked you to sing`,
	inviteSub: (title: string) => `${title} · answer the invite`,
	rowLabel: (title: string, names: string) => `${title}, ${names}`,
	moreAria: (label: string) => `More for ${label}`,
	gripAria: (label: string) => `Move ${label}. Press Space to pick it up, then the arrow keys`,
	mineAbout: (min: number) => `About ${min} min`,
	mineNextRound: (min: number) => `Next round · about ${min} min`,
	mineRounds: (k: number, min: number) => `In ${k} rounds · about ${min} min`,
	mineOpen: ' · open to anyone',
	mineOut: "Waiting: you're out of the line",
	// #5160: the box's own figure (`turn.readyMin`), or no number at all.
	minePrep: (min?: number) => (min ? `Getting ready · about ${min} min` : 'Getting ready'),
	// A making step past its estimate: T-05's words.
	mineSlow: 'Taking longer than usual',
	mineWaitingFor: (names: string) => `Waiting for ${names} to answer`,
	// Someone else's row isn't "your song" (`nowbar.cantMake`, D-11).
	othersFailed: "Can't make this song",
	problemAria: 'Problem',
	// Try again's own answer, for its 1.5 s hold (UI-TENETS "Deliberate waits").
	mineRetrying: 'Trying again…',
	minePick: 'Pick another',
	// Try again refused: the singer's cap on songs being made at once (429), else anything else.
	retryCap: 'Your other songs are still being made. Try again when one is ready.',
	retryFailed: "Couldn't try again",
	picking: 'Picking another song',
	removed: (who: string, title: string) => `Removed ${who}'s ${title}`,
	removedYours: (title: string) => `Removed your ${title}`,
	menuMoveUp: 'Move up',
	menuMoveDown: 'Move down',
	menuSwap: 'Swap song',
	// #4656: one name for moving your turn back one, as On deck and Waiting say.
	menuLater: 'Wait a turn',
	/** #1463, a conductor ruling at G-05's switch: hide your pick until it starts; the second word takes it back. */
	menuSurprise: 'Surprise song',
	menuSurpriseOff: 'Not a surprise',
	// D-12 `forRoom` ("Everyone's up"): the whole room sings it; the row's People icon says so.
	menuForRoom: 'Everyone sings',
	menuForRoomOff: 'Just me',
	menuRemove: 'Remove',
	menuPlayNext: 'Play next',
	menuRemoveFromLine: 'Remove from the line',
	menuRemovePerson: (name: string) => `Remove ${name} from the room…`,
	menuRemoveFromList: (list: string) => `Remove from ${list}`,
	menuLockedOwn: (host: string) => `${host} locked the line`,
	sheetLabel: (title: string) => `Options for ${title}`,
	sheetPlace: (n: number) => `${ord(n)} in line`,
	sheetRemove: 'Remove from line',
	// R5-54: the sheet's subtitle names them; screen readers hear the name (`sheetRemovePersonAria`), after the words
	// on the button, so saying them works (SC 2.5.3, #5156).
	sheetRemovePerson: 'Remove from room',
	sheetRemovePersonAria: (name: string) => `Remove from room: ${name}`,
	sheetFirst: "It's already next.",
	sheetOwn: 'This is your own song.',
	sheetGone: 'That song has left the line',
	sheetBack: 'Back to the line',
	rmPersonTitle: (name: string) => `Remove ${name} from the room?`,
	rmPersonBody: (name: string) => `${name}'s songs come out of the line.`,
	sr: {
		pickedUp: (title: string, n: number, count: number) =>
			`Picked up ${title}, ${ord(n)} of ${count}. Use the arrow keys to move it, Space to drop it, Escape to put it back.`,
		at: (title: string, n: number, count: number) => `${title}, ${ord(n)} of ${count}`,
		top: " It's at the top.",
		bottom: " It's at the bottom.",
		held: '. On deck keeps its place.',
		pressSpace: (title: string) => `Press Space to pick up ${title} first.`,
		dropped: (title: string, n: number) => `Dropped ${title} at ${ord(n)}. Undo is in the message.`,
		droppedSame: (title: string, n: number) => `Dropped ${title} at ${ord(n)}. Nothing moved.`,
		putBack: (title: string, n: number) => `Put back. ${title} is ${ord(n)} again.`,
		orderBack: 'Order put back',
		saved: 'New order saved',
		savedNext: (title: string) => `New order saved. Up next: ${title}`,
		// #5675: after `at` or `dropped`, when the held row sits under a round marker.
		inRound: (k: number) => `Round ${k}.`
	},
	// #5675 (DL-BLD-189): the round marker in Everyone, and its label for a screen reader.
	round: (k: number) => `Round ${k}`,
	roundHint: 'New singers go ahead of round 2.',
	// ENC-NGNOW-003 (now.md §5): the switch's counts, the label past round 5, and how far off a song of yours is.
	everyoneN: (n: number) => `Everyone · ${n}`,
	mineN: (n: number) => `Mine · ${n}`,
	later: 'Later',
	next: 'next',
	away: (songs: number, about: boolean) => `in ${about ? '~' : ''}${plural(songs, 'song', 'songs')}`,
	whenIn: (round: string, away: string) => `${round} · ${away}`
} as const;

// ── C10 · Cheer and reactions (G-27) ──
export const cheer = {
	clap: 'Clap',
	love: 'Love',
	fire: 'On fire',
	star: 'Star',
	again: 'Again!',
	forAria: (reaction: string, name: string) => `${reaction} for ${name}`,
	clapFor: (name: string) => `Clap for ${name}`,
	groupAria: (name: string) => `Reactions for ${name}. One tap sends it`,
	moreGlyph: '+4',
	moreAria: 'More reactions: Love, On fire, Star, Again!',
	fewerAria: 'Fewer reactions',
	sent: (reaction: string) => `Sent: ${reaction}`,
	// NEW-08 (cheers.md §5, §6): the combo badge, and the button's name while it runs.
	combo: (n: number) => `×${n}`,
	comboAria: (name: string, n: number) => `${name}, ${n}`,
	// NEW-01: Now's row and the Cheers picker (now.md, `cheers`).
	rowAria: 'Cheer · your recent cheers',
	moreCheers: 'More cheers',
	pickerTitle: 'Cheers',
	builtIn: 'Built-in',
	emoji: 'Emoji',
	searchEmoji: 'Search emoji',
	stickersLater: 'Stickers · coming later',
	sendEmoji: (emoji: string) => `Send ${emoji}`,
	ripple: (count: number, names: string) => `${people(count)}${rippleRest(names)}`,
	/** G-27 §3: the ripple in its two parts, the count bold ("**4 people** cheered · Jo just now"). */
	rippleParts: (count: number, names: string) => [people(count), rippleRest(names)] as const,
	names: (a: string, b?: string, more?: number) => (more ? `${a}, ${b} and ${more} more` : b ? `${a} and ${b}` : a)
} as const;
