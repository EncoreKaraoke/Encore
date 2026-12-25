// C9 toasts and confirms, C13 the settings row and C14 the QR block. en.ts puts them into `en`.
import { ord, plural } from '../format';
import { part } from './helpers';

// ── C9 · Toasts (S-05) and every caller's toast line ──
export const toast = {
	undo: 'Undo',
	onTv: (s: string) => `On the TV: ${s}`,
	tooLate: (why: string) => `Too late to undo: ${why}.`,
	why: {
		songChanged: 'the song has changed',
		leftLine: 'that song has left the line',
		// H-07: a removed person's Undo, once all of their songs have gone (#4821).
		theirSongsLeft: 'their songs have left the line',
		backInLine: "you're back in the line",
		// G-13: a playlist edit's Undo token ran out while the phone was offline (#5026).
		ranOut: 'the time ran out'
	},
	seeLine: 'See the line',
	lineMoved: "Moved. Everyone's phone updates.",
	mineMoved: (title: string, next: string) => `Moved ${title}. Up next: ${next}.`,
	mineRemoved: (title: string) => `Removed ${title}`,
	mineSwapPick: 'Pick a song to swap in',
	mineSwapped: (title: string) => `Swapped in ${title}`,
	// G-25 §8 `toast.swapped`: Pick another song from a failed turn, which keeps its spot (D-11) and has no Undo.
	swapped: (title: string) => `Swapped in ${title}. Same spot.`,
	// G-25 §8 / G-10 `toast.swapNotReady` (#5325): only a ready song swaps in; the turn stays as it was.
	swapNotReady: (title: string) => `${title} isn't ready yet. Pick a ready one; you keep your spot.`,
	mineLater: (n: number) => `Moved back one turn. You're ${ord(n)}.`,
	duetLater: 'Moved your duet back one turn',
	mineLaterNobody: 'Nobody is behind you yet.',
	mineBack: (n: number) => `Back in the line. You're ${ord(n)}.`,
	playNext: (title: string) => `${title} plays next.`,
	playsAfter: (title: string, name: string) => `${title} plays after ${name}.`,
	removedPerson: (name: string) => `Removed ${name} from the room`,
	paused: 'Paused.',
	playing: 'Playing again.',
	// G-26: `key` is `turn.key.value`.
	keyOnTv: (key: string) => `Key ${key} on the TV now`,
	// #5645: a TV that can't change the key plays it once the box has made it.
	keySoon: (key: string) => `Key ${key} in about 10 s`,
	// #5674 (DL-BLD-184): set on someone else's song from Now. `key` is `turn.key.value`; `level` is off, low or full.
	soundFor: {
		key: (key: string, singer: string) => `Key ${key} for ${singer}`,
		guide: (level: string, singer: string) => `Guide ${level} for ${singer}`
	},
	restarted: (title: string) => `Restarted ${title} from the top.`,
	skipped: (who: string, title: string) => `You skipped ${who}'s ${title}.`,
	skipRule: 'Only the singer can skip tonight',
	skippedGap: (what: string) => `You skipped the ${part(what)}`,
	endNight: 'The TV is playing the finale.',
	// H-09 §8 `toast.endNight.oneMore`, as the prototype (`app.js:2457`): no stop.
	lastSong: 'Next song is the last',
	leftLine: 'You left the line. Your songs are kept.',
	soloOpen: "You'll sing it solo.",
	kept: 'Kept for next time.',
	partyBack: "The party's back on",
	restored: "You're back in the room.",
	// H-10
	crateFeatured: (name: string) => `Featured ${name}`,
	crateStopped: 'Stopped featuring.',
	add: {
		placed: (title: string, n: number, min: number) => `Added ${title}. You're ${ord(n)}, about ${min} min.`,
		prep: (title: string, min?: number) =>
			min ? `Added. Getting ${title} ready · about ${min} min` : `Added. Getting ${title} ready.`,
		held: (title: string) => `Added ${title} · held for now`,
		later: (title: string) => `Added ${title} to your songs.`
	},
	// G-28: a duet asked, answered or claimed. Its "Already in your songs" is `errors.duplicate`.
	duet: {
		inviteSent: (name: string, title: string) => `Invite sent to ${name}. ${title} is in your songs.`,
		// #4515: you asked to join their turn.
		asked: (name: string) => `Asked ${name}.`,
		inviteIn: (name: string, title: string) => `${name} is in. You're singing ${title} together.`,
		declined: (name: string) => `${name} said not this time.`,
		posted: (me: string, title: string) => `Posted on the TV: ${me} needs a partner for ${title}.`,
		claimed: (name: string) => `${name} claimed your open duet.`,
		yes: (title: string, name: string, n: number) => `You're singing ${title} with ${name}. ${ord(n)} in line.`,
		// #5332 nit 16: a yes to the turn on stage, in its intro, has no place in line.
		yesNow: (name: string) => `You're up with ${name}.`,
		toldNo: (name: string) => `Told ${name}: not this time.`
	},
	// H-08: the phase prompt, to the one phone asked (D-22).
	phase: {
		soon: (phase: string) => `${phase} in 1 min · changes between songs`,
		notYet: 'Not yet',
		// Lean (#3548): no minutes, no full stop.
		held: 'Staying put',
		switched: (phaseLower: string) => `It's ${phaseLower} now`
	},
	host: {
		expired: (name: string) => `${name} didn't answer. You're still the host.`,
		askedYou: (name: string, what: string) => `${name} asked about ${what}.`,
		asked: (host: string, me: string, what: string) => `Asked ${host}. Their phone shows: ${me} asked about ${what}.`,
		open: (host: string) => `${host}'s phone went quiet: room controls are open`,
		youAreNow: (name: string) => `You're the host now. ${name}'s locks stayed.`,
		toldNo: (name: string) => `Told ${name}: no thanks. ${name} is still the host.`,
		// C-25 in a room with no host (an invite from C-11's Make host): nobody "is still the host".
		toldNoOpen: (name: string) => `Told ${name}: no thanks.`,
		inviteExpired: (name: string) => `${name}'s host invite expired.`,
		// C-23
		allOn: 'Everything is locked',
		allOff: 'Lock everything is off',
		inviteSent: (name: string) => `Invite sent to ${name}`,
		inviteCancelled: (name: string) => `Invite to ${name} cancelled.`,
		accepted: (name: string) => `${name} accepted and is the host now`,
		declined: (name: string) => `${name} said no thanks`,
		stopped: "You're not the host any more"
	},
	check: {
		ready: (name: string) => `${name}: ready`,
		skipped: 'Skipped for tonight',
		hiddenMine: 'Hidden on your phone',
		asked: (who: string, first?: string) => `Asked ${who}. It shows on ${first ? `${first}'s` : 'their'} Admin home.`
	},
	party: { started: "The party's on" },
	night: { picFailed: "Couldn't save the picture · Try again", picSaved: 'Saved to your photos.' },
	// G-37 §8: after each of the three exits.
	you: {
		left: 'You left the room',
		loggedOut: 'Logged out on this phone.',
		historyDeleted: 'Your history is deleted.'
	}
} as const;

// ── C9 · Confirm (S-06 §8.1): the confirms no screen section holds yet. delpl, rmperson and signout are
// playlist.delete, line.rmPerson* and you.account.signOutConfirm. ──
export const confirm = {
	leave: {
		title: 'Leave the room?',
		body: 'Your songs come out of the line.',
		yes: 'Leave the room'
	},
	logout: {
		title: 'Log out on this phone?',
		body: 'Your playlists stay with your account.',
		yes: 'Log out'
	},
	delhist: {
		title: 'Delete your history?',
		body: 'Your past nights are deleted for good. Playlists stay.',
		yes: 'Delete my history'
	},
	endSong: {
		title: 'End your song early?',
		// #5195: only when someone is next, as endNight's; no body otherwise.
		body: (someoneNext: boolean) => (someoneNext ? 'The next singer starts.' : ''),
		yes: 'End my song'
	},
	endNight: {
		title: 'End the night for everyone?',
		// R5-56: the waiting songs alone, and no body when none wait.
		body: (waiting: number) => (waiting > 0 ? `${plural(waiting, 'song is', 'songs are')} still waiting.` : ''),
		yes: 'End now',
		alt: 'End after this song'
	},
	delCrate: {
		title: (name: string) => `Delete ${name}?`,
		titleGeneric: 'Delete this crate?',
		body: 'Guests stop seeing it.',
		yes: 'Delete crate'
	},
	rmGuest: {
		body: (name: string) => `${name}'s songs come out of the line.`
	},
	stopHost: {
		title: 'Stop being host?',
		body: 'Every lock lifts.',
		yes: 'Stop being host'
	},
	// ENC-NGSET-002's in-row confirms and waits (settings.md §5), asked in the row with no sheet (NG-069). Words
	// that already have a key (End the night, Cancel, Undo, Songs in queue, per person, No limit, Name, Save, Add a
	// screen, Add) reuse it.
	inRow: {
		endAct: 'End',
		leave: (room: string) => ({ row: `Leave ${room}`, ask: `Leave ${room}?`, keep: 'Stay', act: 'Leave' }),
		// Account's Delete your history (settings.md `account-delete`): its row is you.home's, its question
		// confirm.delhist.title's, Cancel state's. Log out's ask is confirm.logout's title and yes.
		delhistAct: 'Delete',
		remove: (name: string) => ({ ask: `Remove ${name} from the room?`, act: 'Remove' }),
		asked: (host: string) => `Asked ${host}`,
		takeIn: (left: string) => `You can take it in ${left}`,
		askedHost: (name: string) => `Asked ${name} to host`,
		noneYet: 'None yet',
		code: 'Code'
	}
} as const;

// ── C13 · Settings row ──
export const settings = {
	less: (label: string) => `Less ${label}`,
	more: (label: string) => `More ${label}`,
	lockAway: (host: string, n: number) => `${host}'s phone is away, controls open in ${n} min`
} as const;

// ── C14 · QR block (phone) ──
export const qr = {
	copy: 'Copy link',
	copied: 'Link copied',
	joined: 'Joined',
	making: 'Making a code…',
	expired: 'Code expired',
	newCode: 'Show a new code',
	alt: (code: string) => `QR code for ${code}`,
	expiredCode: (code: string) => `${code}, expired`
} as const;
