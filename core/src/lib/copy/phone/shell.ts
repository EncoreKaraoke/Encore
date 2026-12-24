// Shared phone words: connection, loading and errors (01 §8.1; S-01 to S-04, S-09), and the server-keyed fail.*,
// box.* and notice.* (AR-39). en.ts puts them together into `en`.
import type { Phase, RoomControl } from '../../contract';
import type { NoticeArgs } from '../keys';
import { ord } from '../format';
import { enError } from '../en-error';
import { CONTROL, PHASE, part, people } from './helpers';

export const state = {
	conn: {
		wait: "Changes wait until you're back.",
		pillPlace: (n: number) => `You're still ${ord(n)}`,
		connected: 'Connected again',
		// Lean §3.6b: a header's chip while offline, and the toast a control the connection dimmed shows on a tap.
		chip: 'Reconnecting…',
		tapToast: 'Reconnecting… try again in a moment'
	},
	// Lean §3.6b P1: the (i) button's name, for the term it explains.
	about: (term: string) => `About ${term}`,
	/** The (i) inside the heading that names its term, so the heading isn't read with the term twice (#5374). */
	aboutIt: 'About',
	// Lean §3.6a.4: an invite's countdown chip, as screen readers hear it.
	expiresIn: (left: string) => `Expires in ${left}`,
	offlineLine: "Reconnecting… Changes wait until you're back.",
	tryAgain: 'Try again',
	saving: 'Saving…',
	saved: 'Saved',
	couldntSave: "Couldn't save · Try again",
	couldntSaveShort: "Couldn't save",
	couldntLoad: "Couldn't load this",
	someDidntLoad: "Some of this didn't load",
	backToRoom: enError.backToRoom,
	close: 'Close',
	dragClose: 'Drag down to close',
	cancel: 'Cancel',
	ok: 'OK',
	notNow: 'Not now',
	someone: 'Someone',
	// Lean (#3548): the bold title alone.
	slow: { title: 'Taking longer than usual.' },
	loading: {
		generic: 'Loading',
		ideas: 'Loading song ideas',
		night: 'Loading your night',
		nights: 'Loading your nights'
	},
	// S-02 and S-03 (en-error.ts, so the error page loads only these).
	error: enError.error,
	notFound: enError.notFound,
	waking: {
		// ENC-NGSH-004 (waking): the shared state's words, the page's own retry named in its line.
		title: 'The room is waking up',
		body: 'Give it a moment. This page refreshes by itself.',
		sr: 'Waiting for the box'
	},
	// S-07 Party's over (E4)
	ended: {
		// ENC-NGSH-004 (ended).
		title: "That's the night",
		saved: 'Night saved',
		by: (name: string, me: string) => `${name} ended the night. Thanks for singing, ${me}.`,
		byNoSongs: (name: string) => `${name} ended the night. Thanks for coming.`,
		youSang: (titles: string, cheered?: number) =>
			cheered ? `You sang ${titles} · ${people(cheered)} cheered` : `You sang ${titles}`,
		cheeredOn: 'You cheered everyone on',
		// In parts: the title is bold (S-07 §3).
		loudest: (n: number) => ({ lead: 'Loudest: ', tail: ` · ${people(n)}` }),
		// Lean (#3548): the night's line alone.
		savedLine: (nightLine: string) => nightLine,
		// DL-BLD-320: the one who ended a night nobody sang in.
		savedNoSongs: 'You ended the night. Thanks for coming.',
		keep: 'Keep my songs',
		seeNight: 'See your night',
		undo: 'Undo: keep the party going',
		undoGone: 'Too late to undo: the night is saved.'
	},
	// S-08 Removed from the room
	removed: {
		label: 'Removed from the room',
		// ENC-NGSH-004 (removed). The line still names who did it when the removal said (S-08-AT-06, R4C-16), and reads
		// the shot's "The host" when it didn't (a cold load).
		title: "You're out of this room",
		body: (name?: string) => `${name || 'The host'} removed you. Your playlists are kept.`,
		joinAnother: 'Join another room',
		// G-01's quiet way out (JoinView).
		start: 'Back to the start',
		joinAgain: 'Join again'
	},
	// S-10 Can't make songs
	cantMake: {
		// ENC-NGSH-004 (cantmake). The line drops the shot's "The box is nearly full.": the maker is off when no worker
		// is online (box.maker), not when storage fills (box.storage), so that half would be untrue here.
		title: "Can't make new songs right now",
		body: 'Ready songs still play.',
		// Lean (#3548): the plate is its bold line alone; once made again, the page title says it (R5-91). While
		// off, the title already says it, so there's no plate (#4653).
		onTitle: 'Songs can be made again',
		heldHeading: "Held until it's back",
		makingHeading: 'Being made',
		yours: 'Your song',
		theirs: (name: string) => `${name}'s song`,
		// #4653: under "Held until it's back", so the tag doesn't say Held again.
		heldTag: 'Keeps its place',
		adminTold: (name: string) => `${name}, the box's admin, was told.`,
		adminToldNone: "The box's admin was told.",
		seeReady: 'Ready songs'
	}
} as const;

export const errors = {
	/** G-01 §5 (#5001): a name the server refuses though the field allows it. */
	bad_request: (max: number) => `Use 1 to ${max} letters.`,
	undo_expired: 'Too late to undo: the song has changed.',
	locked: (host: string) => `Only ${host} can change this right now.`,
	pick_limit: "That's all you can have in the line for now. One of yours has to play first.",
	/** Not a code: a `bad_request` whose `detail.reason` is the singer's cap (#4743). */
	overLimit: 'Wait for one of your songs first.',
	cant_make: "The box can't make that one right now. Pick a ready song.",
	rate_limited: 'Too many tries. Wait a minute.',
	/** Not a code: a room op's `rate_limited`, whose bucket refills in about 100 ms (#5332). */
	tooManyTaps: 'Too many taps. Try again in a moment.',
	stale: 'That song has moved on. Nothing changed.',
	room_ended: 'The night is ending. Nothing changed.',
	bad_login: 'Wrong name or password',
	duplicate: 'Already in your songs',
	starting: 'The box is starting. The party opens in a moment. This page tries again by itself.'
} as const;

export const nav = {
	label: 'Main',
	back: enError.back,
	discover: 'Discover',
	playlists: 'Playlists',
	you: 'You',
	/** ENC-NGSH-001 (shell.md §5): the tabs Room · Search · You, and the avatar's Profile. */
	room: 'Room',
	search: 'Search',
	profile: 'Profile',
	brand: 'Encore'
} as const;

// ── Server-keyed copy (AR-39): fail.*, box.*, notice.* ──
export const fail = {
	phone: 'Your song couldn’t play. You keep your spot.',
	room: (a: string) => `${a}’s song couldn’t play. ${a} is picking another.`,
	tv: (a: string) => `${a}'s song couldn't play. ${a} is picking another.`,
	admin: (s: string, job: string, w: string, r: string, a: string) =>
		`${s} failed at ${job} on ${w} (${r}). ${a} kept their spot and is picking another.`
} as const;

export const box = {
	maker: {
		tv: 'New songs are on hold. Ready songs still play.',
		phone: "Can't make new songs right now. Ready songs still play.",
		admin: 'No worker is online: new songs wait in the queue.'
	},
	// shortcut: no spec sentence yet for storage on phone/admin; these follow tv.box.storage until one lands.
	storage: {
		tv: 'The box is nearly full. Ready songs still play.',
		phone: 'The box is nearly full. Ready songs still play.',
		admin: 'Storage is nearly full.'
	},
	adminWho: (firstName?: string) => (firstName ? `${firstName}, the box's admin` : "the box's admin")
} as const;

// DL-BLD-25: one entry per 03 D-01 wire key. `phone` is D-38's owner-only line, not a wire key.
export const notice = {
	join: (n: NoticeArgs) => `${n.by} joined`,
	skip: (n: NoticeArgs) => `${n.by} skipped the song`,
	skipGap: (n: NoticeArgs) => `${n.by} skipped the ${part(n.what)}`,
	pause: (n: NoticeArgs) => `Paused by ${n.by}`,
	play: (n: NoticeArgs) => `${n.by} pressed play`,
	restart: (n: NoticeArgs) => `${n.by} restarted the song`,
	line: (n: NoticeArgs) =>
		n.what === 'remove'
			? `${n.by} took ${n.name}'s song out`
			: n.what === 'play-next'
				? `${n.by} moved ${n.name}'s song up`
				: `${n.by} changed the order`,
	host: (n: NoticeArgs) => `${n.by} is the host`,
	hostNow: (n: NoticeArgs) => `${n.by} is the host now`,
	release: () => 'Room controls are open to everyone',
	// No `what` or `all` is Lock everything; an id this build doesn't know still reads as a sentence.
	lock: (n: NoticeArgs) =>
		!n.what || n.what === 'all'
			? `${n.by} locked everything`
			: `${n.by} locked ${CONTROL[n.what as RoomControl] ?? '1 room control'}`,
	open: () => 'Room controls are open',
	'box-hidden': (n: NoticeArgs) => `${n.by} hid the box notice for the room`,
	duetSolo: (n: NoticeArgs) => `${n.by} is singing solo`,
	// G-28 `toast.declined`: a decline, an expiry and an invitee who left read the same (D-07).
	duetDeclined: (n: NoticeArgs) => `${n.by} said not this time.`,
	phase: (n: NoticeArgs) => `${n.by} switched to ${PHASE[n.what as Phase] ?? n.what}`,
	screen: (n: NoticeArgs) => (n.what === 'restore' ? `${n.by} let ${n.name} back in` : `${n.by} took ${n.name} out`),
	person: (n: NoticeArgs) => `${n.by} removed ${n.name}`,
	crate: (n: NoticeArgs) =>
		n.what === 'delete'
			? `${n.by} deleted the ${n.name} crate`
			: n.what === 'unfeature'
				? `${n.by} stopped featuring a crate`
				: `${n.by} featured ${n.name}`,
	endNight: (n: NoticeArgs) => `${n.by} ended the night`,
	phone: {
		removedYours: (by: string, title: string) => `${by} took your ${title} out of the line`,
		skippedYours: (by: string) => `${by} skipped your song`,
		skippedGap: (by: string, what?: string) => `${by} skipped the ${part(what)}`
	}
} as const;
