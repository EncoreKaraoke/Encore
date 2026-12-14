// AR-35: every guest and shared string, grouped by surface and screen ID (01 §8.1, 02 §7 C1-C16).
// A key is defined once. A later PR that needs a missing key adds it in its own screen's group.
import type { Phase, RoomControl } from '$lib/contract';
import type { NoticeArgs } from './keys';
import { byArtist, ord, plural } from './format';
import { enError } from './en-error';
import { enSongTags } from './en-song-tags';
import { keepDots } from './sep';

const people = (n: number) => plural(n, 'person', 'people');
// With no names to give (they lag the count), just the count: never "cheered ·  just now".
const rippleRest = (names: string) => (names ? ` cheered · ${names} just now` : ' cheered');
const checks = (n: number) => (n === 1 ? 'check' : 'checks');
const controls = (n: number) => (n === 1 ? 'control' : 'controls');
/** The pill name's status sentence, or nothing when there is none (#5149: no ". ."). */
const said = (status: string) => (status ? ` ${status}.` : '');
const PHASE: Record<Phase, string> = { warmup: 'Warm-up', peak: 'Peak', late: 'Late night' };
// `notice.lock`'s `what`: the host.control labels below, as they read mid-sentence.
const CONTROL: Record<RoomControl, string> = {
	skip: 'skip',
	playback: 'pause and restart',
	line: 'the line',
	settings: 'turns, TV look and sound',
	phases: 'night phases',
	crates: 'crates',
	screens: 'screens',
	people: 'people',
	night: 'end the night'
};

// #3732: every " · " keeps its dot with the item before it when the line wraps (sep.ts).
export const en = keepDots({
	// ── Shared: connection, loading, errors (01 §8.1; S-01 to S-04, S-09) ──
	state: {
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
			title: 'The box is starting',
			// Less text (owner's rule): the spinner says it keeps trying, so S-09 §8's "This page tries again by itself."
			// is cut, pending EncoreUI's answer.
			body: 'The party opens in a moment.',
			sr: 'Waiting for the box'
		},
		// S-07 Party's over (E4)
		ended: {
			title: "Party's over",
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
			title: (name: string) => `${name} took you out of the room`,
			body: 'Your playlists are still on this phone.',
			start: 'Back to the start',
			joinAgain: 'Join again'
		},
		// S-10 Can't make songs
		cantMake: {
			title: "Can't make songs right now",
			back: 'Back',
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
	},

	errors: {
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
	},

	nav: {
		label: 'Main',
		back: enError.back,
		discover: 'Discover',
		playlists: 'Playlists',
		you: 'You',
		brand: 'Encore'
	},

	// ── Server-keyed copy (AR-39): fail.*, box.*, notice.* ──
	fail: {
		phone: 'Your song couldn’t play. You keep your spot.',
		room: (a: string) => `${a}’s song couldn’t play. ${a} is picking another.`,
		tv: (a: string) => `${a}'s song couldn't play. ${a} is picking another.`,
		admin: (s: string, job: string, w: string, r: string, a: string) =>
			`${s} failed at ${job} on ${w} (${r}). ${a} kept their spot and is picking another.`
	},
	box: {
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
	},
	// DL-BLD-25: one entry per 03 D-01 wire key. `phone` is D-38's owner-only line, not a wire key.
	notice: {
		join: (n: NoticeArgs) => `${n.by} joined`,
		skip: (n: NoticeArgs) => `${n.by} skipped the song`,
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
			skippedYours: (by: string) => `${by} skipped your song`
		}
	},

	// ── E1 · Join (G-01 to G-04, S-11) ──
	join: {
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
			title: 'Room code',
			label: 'Room code',
			// R5-04: a format example; screen readers hear `format`.
			placeholder: 'ABCD 12',
			format: '4 letters, then 2 numbers',
			cta: 'Find the party',
			needCode: 'Type the whole code',
			wrongTitle: 'No party with that code',
			wrongBody: 'Check the code on the TV and try again.',
			expiredTitle: 'That code has changed',
			expiredBody: 'Scan the TV again.',
			back: 'Back'
		},
		back: {
			title: (n: string) => `Hi again, ${n}`,
			cta: 'Start singing',
			login: 'Log in'
		},
		login: {
			title: 'Log in on this phone',
			name: 'Name',
			password: 'Password',
			cta: 'Log in',
			busy: 'Logging in…',
			errorTitle: 'Wrong name or password',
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
			body: (n: number) => `It's full at ${plural(n, 'phone', 'phones')}. Try again in a minute.`,
			retry: 'Try again',
			start: 'Back to the start'
		}
	},

	// ── C1 · Now bar (G-18, G-19, H-05) ──
	nowbar: {
		reconnecting: 'Reconnecting…',
		tvReconnecting: 'TV reconnecting',
		// #4513: the TV's browser blocks its sound (T-07); only a press on the TV itself unlocks it.
		tvSoundOff: 'TV sound is off',
		pressOk: 'Press OK on the TV remote',
		line1: (singer: string, title: string) => `${singer} · ${title}`,
		notInLine: 'Not in line',
		you3rd: (n: number, min: number) => `You're ${ord(n)} · ${min} min`,
		youreNext: "You're next",
		// Your next song can't be made (D-11) or waits for a maker (D-12): said where "You're next" would be.
		cantMake: "Can't make your song",
		held: "Held · can't make songs now",
		afterSong: (name: string) => `After ${name}'s song`,
		readySuffix: ' · ready',
		// #5495: line 2 of the singer's mini-bar, under "You're singing" (`turn.singing.tag`).
		singingSong: (title: string, time: string) => `${title} · ${time} left`,
		outKept: 'Out of the line · songs kept',
		nobody: "Nobody's singing",
		preParty: 'Party not started',
		setupToFix: (n: number) => `Setup: ${n} to fix`,
		readyToStart: 'Ready to start',
		paused: ' · Paused',
		getReady: 'Get ready',
		handleAria: 'Pull up: now playing, the line and the room',
		newReason: (reason: string) => `. New: ${reason}`,
		pillAria: (singer: string, song: string, status: string) => `${singer} · ${song}.${said(status)} Open the line`,
		pillAriaNobody: (status: string) => `Nobody's singing.${said(status)} Open the line`,
		pillAriaNext: (status: string) => `You're next.${said(status)} Open the line`,
		pillAriaPre: (status: string) => `Party not started.${said(status)} Open the line`,
		pillAriaSinging: (status: string) => `You're singing.${said(status)} Open the lyrics`,
		openLine: 'Open the line',
		openLyrics: 'Open the lyrics',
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
	},

	// ── C1b-C1d · Drawer, NowCard, PlaybackRow (G-20, G-21, H-05, H-06) ──
	drawer: {
		label: 'Now playing, the line and the room',
		closeHandle: 'Close. Or drag down',
		closePanel: 'Close the side panel',
		nowPlayingVh: 'Now playing',
		byline: (names: string, artist: string) => (artist ? `${names} · ${artist}` : names),
		upNext: (names: string, many: boolean) => `${names} ${many ? 'are' : 'is'} up next.`,
		preParty: 'Party not started',
		setupFix: (n: number) => `Setup: ${n} to fix`,
		startParty: 'Start the party',
		cardMoreAria: "Show the song's controls: reactions, Restart, Pause, Skip",
		progressAria: 'Song progress',
		pausedAt: (time: string) => `Paused · ${time}`,
		remaining: (time: string) => `−${time}`,
		roomRow: 'Room',
		roomHostVh: ": you're the host",
		roomFixVh: (n: number) => `: ${n} setup ${checks(n)} to fix`
	},

	// ── C6 · The line and its rows (G-20, G-21, H-06, H-07) ──
	line: {
		title: 'The line',
		show: 'Show',
		everyone: 'Everyone',
		mine: (n: number) => `Mine (${n})`,
		locked: (host: string) => `${host}'s line`,
		// The name starts with the visible note (axe label-content-name-mismatch, WCAG 2.5.3).
		lockedAria: (host: string) => `${host}'s line, locked. Ask ${host}`,
		// S-05, lean (#3548): the banner says the rest.
		offlineMine: 'Saved on this phone',
		tvDown: 'TV reconnecting',
		empty: 'No one in line yet.',
		// #1535's songs, in the Everyone view's empty state: a tap adds one as your turn.
		grabs: 'Up for grabs',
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
		swipeRemove: 'Remove',
		mineNext: "You're next",
		mineAbout: (min: number) => `About ${min} min`,
		mineNextRound: (min: number) => `Next round · about ${min} min`,
		mineRounds: (k: number, min: number) => `In ${k} rounds · about ${min} min`,
		mineOpen: ' · open to anyone',
		mineOut: "Waiting: you're out of the line",
		// #5160: the box's own figure (`turn.readyMin`), or no number at all.
		minePrep: (min?: number) => (min ? `Getting ready · about ${min} min` : 'Getting ready'),
		// A making step past its estimate: T-05's words.
		mineSlow: 'Taking longer than usual',
		// Any held row, yours or not: the Now bar's words (D-12).
		mineHeld: "Held · can't make songs now",
		mineWaitingFor: (names: string) => `Waiting for ${names} to answer`,
		// The same words as the Now bar and /turn (D-11); someone else's row isn't "your song".
		mineFailed: "Can't make your song",
		othersFailed: "Can't make this song",
		problemAria: 'Problem',
		// C-ROW-08's two (D-11): make it again, or swap in another; Remove is in ⋯.
		mineRetry: 'Try again',
		// Try again's own answer, for its 1.5 s hold (UI-TENETS "Deliberate waits").
		mineRetrying: 'Trying again…',
		minePick: 'Pick another',
		// Try again refused: the singer's cap on songs being made at once (429), else anything else.
		retryCap: 'Your other songs are still being made. Try again when one is ready.',
		retryFailed: "Couldn't try again",
		picking: 'Picking another song',
		removed: (who: string, title: string) => `Removed ${who}'s ${title}`,
		removedYours: (title: string) => `Removed your ${title}`,
		tooLate: 'Too late to undo: the song has changed.',
		menuMoveUp: 'Move up',
		menuMoveDown: 'Move down',
		menuSwap: 'Swap song',
		menuSave: 'Save to playlist',
		// #4656: one name for moving your turn back one, as On deck and Waiting say.
		menuLater: 'Wait a turn',
		/** #1463, a conductor ruling at G-05's switch: hide your pick until it starts; the second word takes it back. */
		menuSurprise: 'Surprise song',
		menuSurpriseOff: 'Not a surprise',
		// D-12 `forRoom` ("Everyone's up"): the whole room sings it; the row's People icon says so.
		menuForRoom: 'Everyone sings',
		menuForRoomOff: 'Just me',
		forRoomAria: 'Everyone sings',
		menuRemove: 'Remove',
		menuPlayNext: 'Play next',
		menuRemoveFromLine: 'Remove from the line',
		menuRemovePerson: (name: string) => `Remove ${name} from the room…`,
		menuRemoveFromList: (list: string) => `Remove from ${list}`,
		menuLockedOwn: (host: string) => `${host} locked the line`,
		sheetLabel: (title: string) => `Options for ${title}`,
		sheetPlace: (n: number) => `${ord(n)} in line`,
		sheetPlayNext: 'Play next',
		sheetRemove: 'Remove from line',
		// R5-54: the sheet's subtitle names them; screen readers hear the name (`sheetRemovePersonAria`), after the words
		// on the button, so saying them works (SC 2.5.3, #5156).
		sheetRemovePerson: 'Remove from room',
		sheetRemovePersonAria: (name: string) => `Remove from room: ${name}`,
		sheetLockedTag: 'Locked',
		sheetFirst: "It's already next.",
		sheetOwn: 'This is your own song.',
		sheetGone: 'That song has left the line',
		sheetBack: 'Back to the line',
		rmPersonTitle: (name: string) => `Remove ${name} from the room?`,
		rmPersonBody: (name: string) => `${name}'s songs come out of the line.`,
		rmPersonYes: 'Remove',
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
			savedNext: (title: string) => `New order saved. Up next: ${title}`
		}
	},

	// ── C10 · Cheer and reactions (G-27) ──
	cheer: {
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
		nice: 'Nice!',
		niceSr: 'Nice!',
		niceAria: 'Nice!',
		ripple: (count: number, names: string) => `${people(count)}${rippleRest(names)}`,
		/** G-27 §3: the ripple in its two parts, the count bold ("**4 people** cheered · Jo just now"). */
		rippleParts: (count: number, names: string) => [people(count), rippleRest(names)] as const,
		names: (a: string, b?: string, more?: number) => (more ? `${a}, ${b} and ${more} more` : b ? `${a} and ${b}` : a)
	},

	// ── C1d / C1f · Playback row, Room row and sheet; C12 checks; C-04 settings shell ──
	room: {
		hostTag: 'HOST',
		playback: {
			label: 'Playback',
			restart: 'Restart',
			pause: 'Pause',
			resume: 'Resume',
			play: 'Play',
			skip: 'Skip',
			endSong: 'End song',
			lockedAria: (label: string, host: string) => `${label}: locked by ${host}. Ask ${host}`,
			lockedAriaNoHost: (label: string) => `${label}: locked by the host`
		},
		sheet: {
			title: 'Room',
			youHost: "You're the host",
			back: 'Back to the drawer',
			settings: 'Room settings',
			toFix: (n: number) => `${n} to fix`,
			hostControls: 'Host controls',
			// C-01 §4's Host row (hub.ts) for someone else's host: the count, and a quiet phone.
			otherHostHint: (n: number) => (n === 0 ? 'Nothing locked' : `${n} room ${controls(n)} locked`),
			quietSuffix: ' · phone quiet',
			// Lean (#3548): the Room sheet's rows are their labels; Host controls counts its locks (C-01's Host row too),
			// and another host's row says only a quiet phone (R5-65).
			nLocked: (n: number) => `${n} locked`,
			otherQuiet: 'Phone quiet',
			otherHost: (name: string) => `${name} is the host`,
			takeHost: 'Take host',
			tonight: 'Tonight',
			endNight: 'End the night',
			endLocked: (host: string) => `Locked by ${host}`
		},
		// C-01 §8: the hub's titles, its host card and its area list. The Host row reuses the Room sheet's words above.
		hub: {
			title: 'Room settings',
			titleSplit: 'Ready for tonight'
		},
		hostCard: {
			noneTitle: 'No host',
			take: 'Take host',
			meTitle: "You're the host",
			meLocked: (n: number) => `${n} locked`,
			meNone: 'Nothing locked',
			otherTitle: (host: string) => `${host} is the host`,
			quiet: (n: number) => `Locks lift in ${n} min`,
			// `locks` in ROOM_CONTROLS order, joined with ", " as the prototype does (not Intl.ListFormat).
			lockedSome: (locks: RoomControl[]) => `Locked: ${locks.map((c) => CONTROL[c]).join(', ')}`,
			what: (c: RoomControl) => CONTROL[c],
			nothing: 'Nothing locked'
		},
		areas: {
			group: {
				tonight: 'Tonight',
				host: 'Host',
				party: 'The party',
				tv: 'The TV',
				moments: "Tonight's moments",
				box: 'The box'
			},
			// Lean (#3548): the rows are label and value; only paused phases keep a helper.
			ready: 'Ready for tonight',
			readyTag: 'Ready',
			turns: 'Turns',
			skipAnyone: 'Anyone',
			skipSinger: 'Only the singer',
			phases: 'Night phases',
			phasesManual: 'Auto paused',
			phase: (p: Phase) => PHASE[p],
			people: 'People',
			peopleValue: (n: number, m: number) => `${n} here${m ? `, ${m} away` : ''}`,
			crates: 'Crates',
			lyrics: 'TV look: lyrics',
			behind: 'Behind the lyrics',
			behindValue: { beat: 'Song colours', one: 'One colour', viz: 'Visualizer' },
			onScreen: 'On screen',
			sound: 'Sound and output',
			soundValue: { tv: 'TV speakers', soundbar: 'Soundbar', box: "Box's speaker" },
			screens: 'Screens',
			// The Screens row's tag: the row already says "Screens" (less text beats the prototype's "N screens").
			outOfSync: (n: number) => `${n} out of sync`,
			featureCrate: 'Feature a crate',
			showNight: 'Show the night',
			showNightHint: 'On the TV',
			showNightBusy: 'Between songs only',
			showNightEmpty: 'After the first song',
			showNightOn: 'On the TV now',
			showNightFailed: "Couldn't show it · Try again",
			endNight: 'End the night'
		},
		shell: {
			back: 'Back',
			areasTitle: 'Room settings',
			areasNav: 'Room settings areas',
			areaLocked: 'Locked',
			saving: 'Saving…',
			saved: 'Saved',
			saveFailed: "Couldn't save"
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
			title: 'Night phases',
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
			limit: { label: 'Songs per guest', none: 'No limit' },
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
		// C-12 Crates (§8): the room's list. A tile's caption is `caption(n)` plus one suffix.
		crates: {
			title: 'Crates',
			caption: (n: number) => plural(n, 'song', 'songs'),
			featured: 'Featured',
			hidden: 'Hidden',
			notYet: "Guests can't see it yet",
			startTitle: 'Start from a starter',
			startBody: 'Guests see it at 3 ready songs.',
			starter: { duets: 'Duets', warmup: 'Warm-up', belters: 'Belters', lastcall: 'Last call' },
			newCrate: 'New crate',
			defaultName: 'New crate',
			made: (name: string) => `Made ${name}. Add songs next.`,
			madeNew: 'Made a new crate. Add songs next.',
			making: 'Making…',
			loadFailed: "Crates didn't load"
		},
		// C-03 Sound and output; the title is the area row's (`room.areas.sound`), Yes is `room.check.heard`
		sound: {
			test: {
				heading: 'Test sound',
				playing: (where: string) => `Playing a short chime on the ${where}…`,
				playingShort: 'Playing…',
				ask: 'Did you hear it?',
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
				tv: 'TV',
				soundbar: 'Soundbar',
				box: 'The box',
				// In sentences (R4C-08: never "the machine").
				where: { tv: 'TV speakers', soundbar: 'soundbar', box: "box's speaker" }
			},
			guide: {
				label: 'Guide voice',
				info: "The singer's voice, quietly under theirs.",
				off: 'Off',
				low: 'Low',
				high: 'Full'
			}
		},
		// C-10 People (§8, less text: no intro, a shorter Away note and empty card, owner rule)
		people: {
			title: 'People',
			emptyTitle: 'Only you so far',
			showCode: 'Show the join code',
			here: (n: number) => `Here (${n})`,
			away: (n: number) => `Away (${n})`,
			you: (name: string) => `${name} (you)`,
			whereYou: 'You',
			whereYouHost: 'You · the host',
			// C-11's Tonight value; a C-10 row is `since`, under its Here group.
			hereSince: (time: string) => `Here since ${time}`,
			since: (time: string) => `Since ${time}`,
			awayFor: (m: number) => `Phone quiet ${m} min`,
			songs: (n: number) => plural(n, 'song', 'songs')
		},
		// C-13 Crate editor; Feature it's toasts and TV line are H-10's (`toast.crateFeatured`, `notice.crate`)
		crateEdit: {
			name: 'Name',
			saved: 'Saved',
			fewTitle: 'Hidden from guests',
			fewBody: (r: number) => ` · ${r} of 3 ready`,
			add: 'Add songs',
			songs: 'Songs',
			empty: 'No songs yet.',
			moved: (title: string) => `Moved ${title}`,
			removed: (title: string, crate: string) => `Removed ${title} from ${crate}`,
			showHead: 'Show it',
			feature: 'Feature it',
			hiddenNoFeature: 'Hidden from guests',
			needThree: 'Needs 3 ready songs',
			hide: 'Hide from guests',
			phase: 'Feature automatically at',
			never: 'Never',
			warmup: 'Warm-up',
			peak: 'Peak',
			late: 'Late',
			delete: 'Delete crate',
			delTitle: 'Delete this crate?',
			delBody: 'Guests stop seeing it.',
			delYes: 'Delete crate',
			deleted: (name: string) => `Deleted ${name}`,
			gone: 'That crate was deleted.',
			libraryRemoved: (n: number) =>
				n === 1 ? '1 song was removed from the library' : `${n} songs were removed from the library`
		},
		// C-11 Person. Make host's toast and disabled reason are C-23's (`toast.host.inviteSent`, `host.ctl.handWaiting`).
		person: {
			about: 'About',
			tonight: 'Tonight',
			awayMin: (m: number) => `Away ${m} min`,
			hosting: 'Hosting',
			here: 'Here',
			songs: 'Songs tonight',
			actions: 'Actions',
			you: 'You',
			makeHost: 'Make host',
			remove: 'Remove from the room',
			confirmTitle: (name: string) => `Remove ${name} from the room?`,
			confirmBody: (name: string) => `${name}'s songs come out of the line.`,
			confirmYes: 'Remove',
			toastRemoved: (name: string) => `Removed ${name} from the room`,
			gone: 'That person has left the room.'
		},
		// C-05 TV look: behind the lyrics. `savedOnTv` is C-04's too.
		behind: {
			title: 'Behind the lyrics',
			groupLabel: 'Behind the lyrics',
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
			between: 'Between songs',
			code: 'Room code',
			codeHelp: (code: string) => `For phones that can't scan: ${code}`,
			nextPill: 'Next:',
			cheers: (n: number) => plural(n, 'cheer', 'cheers')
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
			title: 'Screens',
			main: 'Main',
			showsAll: 'Everything',
			showsBoard: 'Up next board',
			showsWords: 'Words only',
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
			pair: 'Pair the TV',
			behind: (s: number) => `${s.toFixed(1)} s behind the TV`,
			fix: 'Fix',
			onlyTv: 'Only the TV',
			goneHead: 'Taken out tonight',
			goneHelp: 'It shows the join page until someone lets it back in',
			letBack: 'Let it back in',
			add: 'Add a screen',
			toastSynced: (n: string) => `${n} is in sync again.`,
			toastReloading: 'Reloading the TV…',
			toastTvBack: 'The TV is back.',
			toastRemoved: (n: string) => `Removed ${n}`,
			toastBack: (n: string) => `${n} is back in the party.`
		},
		// C-08's one-screen sheet (§8)
		screen: {
			name: 'Name',
			shows: 'What it shows',
			all: 'Everything',
			board: 'Up next',
			words: 'Words only',
			mainNote: "The main TV can't be removed.",
			remove: 'Remove this screen',
			save: 'Save name',
			toastSaved: (name: string, x: string) => `Saved ${name}. Shows: ${x}.`,
			goneTitle: 'That screen was removed',
			goneBack: 'Back to screens'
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
			// With nothing ticked the footer is Add songs, off, and a tap says why (P3).
			add: 'Add songs',
			tickFirst: 'Tick songs first',
			// At one add-many's cap (D-42): a tick more is refused.
			limit: (n: number) => `${n} at a time. Add these, then tick more.`,
			addN: (n: number) => `Add ${plural(n, 'song', 'songs')}`,
			adding: 'Adding…',
			added: (n: number, crate: string) => `Added ${plural(n, 'song', 'songs')} to ${crate}`
		}
	},

	// ── Host and room-hub shared (C-01 to C-03, C-22 to C-25, H-03 to H-10; C13 lock) ──
	host: {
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
			// Lean (#3548): one status line, "You're the host · since 22:35 · 1 of 9 locked".
			youAre: (time: string) => ({ lead: "You're the host", text: ` · since ${time} · ` }),
			nLocked: (n: number, total: number) => `${n} of ${total} locked`,
			nothingLocked: 'Nothing locked',
			pending: (name: string) => ({ lead: `Waiting for ${name} to accept.`, text: '' }),
			groupHost: 'Host',
			handLabel: 'Hand over host',
			// C-11's Make host reason; Host controls' own row says it with the pending plate (R5-62).
			handWaiting: 'An invite is waiting for an answer',
			// Hand over host's reason with nobody else here (C-23 §11).
			handNobody: 'Nobody else is here',
			stopLabel: 'Stop being host',
			groupLocks: 'Lock room controls',
			allLabel: 'Lock everything',
			// R5-61: a switch says what it stops; C-24's sheet titles keep the control's own label.
			lockLabel: (control: string): string | undefined =>
				({ line: 'Editing the line', people: 'Removing people' })[control],
			locksNote: (me: string) =>
				`Guests still see a locked control, with a lock and “Ask ${me}”. It's a friendly “please don't touch”, not a password.`,
			groupLine: 'The line',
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
			line: { label: 'The line', hint: "Move or remove anyone's song" },
			settings: {
				label: 'Turns, TV look and sound',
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
			nothingLocked: 'Nothing is locked',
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
					r.cheers && `${r.cheers} cheers`
				]
					.filter(Boolean)
					.join(' · '),
			seeNight: 'See your night'
		}
	},

	// ── C2 · Song card (G-05 §8) ──
	song: {
		add: {
			label: (title: string, artist: string) => `Add ${byArtist(title, artist)}`,
			// #5160: the box's own make time (`makeMin`), or no number while it can't tell.
			prepSuffix: (min?: number) => (min ? `, about ${min} min to make` : ', needs getting ready first'),
			cantLabel: (title: string, artist: string) => `Can't add ${byArtist(title, artist)} tonight`,
			mineLabel: (title: string, artist: string) => `${byArtist(title, artist)} is in your songs`,
			doneLabel: (title: string, artist: string) => `Added ${byArtist(title, artist)}`,
			done: 'Added'
		},
		tag: enSongTags,
		// ── G-10 Song sheet (§8) ──
		sheetLabel: byArtist,
		sub: (artist: string, year: number | undefined, len: string) => [artist, year, len].filter(Boolean).join(' · '),
		when: {
			youdBe: (place: number, min: number) => `You'd be ${ord(place)} · about ${min} min`,
			next: (place: number, min: number) => `Your next turn · ${ord(place)} · about ${min} min`,
			later: 'In your songs · a later round',
			laterRound: 'Goes in your songs, a later round',
			lastCallFits: (n: number) => `Last call: about ${plural(n, 'song', 'songs')} left tonight · you'd be last`,
			lastCallLead: (n: number) => `Last call: about ${plural(n, 'song', 'songs')} left tonight · `,
			lastCallLate: 'might not make it tonight',
			replaces: (title: string) => `Takes the place of ${title}`,
			// #4515: the song is already someone else's turn in the line.
			has: (name: string, place: number) => `${name} has it · ${ord(place)}`
		},
		addLabel: 'Add',
		addMine: 'Add mine',
		swapIn: 'Swap it in',
		adding: 'Adding…',
		seeLine: 'See it in the line',
		addAnyway: 'Add anyway',
		// G-15's way in from the footer (app.js:657).
		saveTo: 'Save to playlist',
		saved: 'Saved',
		savedAria: 'Saved to a playlist. Change',
		// G-28's, beside it.
		singTogether: 'Sing together',
		cant: { title: "Can't be made tonight", body: 'Try one of these' },
		cantAdd: "Can't add tonight",
		error: "This song didn't load.",
		more: (title: string) => `More for ${title}`,
		// ── G-10 Report a lyrics problem (§8) ──
		report: {
			open: 'Report lyrics',
			title: 'Report a lyrics problem',
			sub: (title: string, artist: string) => [title, artist].filter(Boolean).join(' · '),
			intro: "Say what's off.",
			group: "What's wrong",
			reason: {
				words: 'The words are wrong',
				timing: 'The words come early or late',
				version: 'Wrong song or version',
				other: 'Something else'
			},
			noteLabel: 'Note for the admin',
			noteOptional: '(optional)',
			notePlaceholder: 'Like: line 2 says hole, not whole',
			send: 'Send to the admin',
			sending: 'Sending…',
			pickFirst: "Pick what's wrong first.",
			failTitle: "Couldn't send",
			failBody: 'Your note is still here. Try again.',
			sentTitle: 'Sent to the admin',
			sentLead: "Thanks. It's on the admin's list.",
			done: 'Done'
		}
	},

	// ── C3 · Shelf (G-05 §8 keys the shelf renders) ──
	discover: {
		seeAll: 'See all',
		shelfMore: (title: string) => `More for ${title}`,
		error: "Some ideas didn't load.",
		// ── G-05 Discover (§8) ──
		door: 'Search',
		youChip: (name: string) => `You: ${name}. Change your name or colour`,
		/** "What'll you sing, Sam?": the name part is its own span, folded away at 320 and 130 %. */
		titleLead: 'What’ll you sing',
		titleName: (name: string) => `, ${name}`,
		titleEnd: '?',
		friend: 'friend',
		// "Encore!" names the night's peak phase (DESIGN.md › Night phases), as tv.phase.peak.word does.
		sign: { warmup: 'Open', peak: 'Encore!', late: 'Last call' },
		status: (n: number) => `${n} here`,
		lastCallLead: 'Last call:',
		lastCall: (n: number) => ` about ${plural(n, 'song', 'songs')} left`,
		// G-21 swap plate: "Swapping **{title}**".
		swapPlateLead: 'Swapping ',
		// G-25's turn swap (G-05 `discover.turnSwapPlate`), all bold.
		turnSwapPlate: 'Pick a ready song instead',
		lastCallTonight: ' tonight',
		moreCrates: (name: string) => `More crates from ${name}`,
		moreCratesNone: 'More crates',
		playlists: 'Your playlists',
		crateReady: (n: number) => `${n} ready`,
		surprise: 'Surprise me',
		surpriseLabel: 'No idea? Surprise me'
	},
	// ── G-11 Surprise me (§8) ──
	surprise: {
		label: 'Surprise me',
		title: 'How about this?',
		meta: (artist: string, year?: number) => [artist, year].filter(Boolean).join(' · '),
		add: 'Add',
		another: 'Another',
		added: 'Added · see the line',
		empty: 'Not enough songs for a surprise yet.',
		error: "Couldn't pick one."
	},
	// Server-keyed (D-10): a shelf's `title` and `caption` are `shelf.<id>.title` and `shelf.<id>.caption`.
	shelf: {
		'room-loves': { title: 'The room loves' },
		'sung-tonight': { title: 'Sung tonight' },
		'you-sang-last-time': { title: 'You sang last time' },
		'ready-tonight': { title: 'Ready tonight' }
	},
	// ── G-07 See all (§8). The titles are `shelf.<id>.title`; the chips are `chips.filter`. ──
	browse: {
		back: 'Back to Discover',
		search: 'Search',
		sub: { 'sung-tonight': 'Newest first' } as Partial<Record<string, string>>,
		noneReady: { title: 'None of these are ready now', action: 'Show all' },
		empty: {
			title: 'Nothing here yet',
			search: 'Search for a song',
			back: 'Back to Discover'
		},
		error: "This list didn't load.",
		// #4914 (§5, AT-13): a next page that failed says so under the rows, beside Try again.
		moreError: "The next songs didn't load.",
		// #2881: The room loves' head, all time; the chart's ends name its weeks, its label every one.
		history: {
			sung: (n: number) => `${n.toLocaleString('en')} sung here`,
			week: (back: number, n: number) => `${back ? plural(back, 'week', 'weeks') + ' ago' : 'This week'}: ${n}`,
			weeks: 'Songs sung per week',
			ago: '12 weeks ago',
			now: 'This week',
			artists: 'Top artists'
		}
	},
	// ── G-09 All crates (§8). The tile caption is `discover.crateReady`, Back is `browse.back`. ──
	crates: {
		title: 'All crates',
		featuredSuffix: 'Featured',
		empty: { title: 'No crates yet', action: 'Search' },
		error: "The crates didn't load."
	},

	// ── G-08 Crate (§8); its top row, chips and lines are G-07's `browse` and `chips.filter` ──
	crate: {
		// R5-16: the maker's chip reads "Alex's crate"; with no maker known (DL-00-32) the by line is only Edit crate.
		byline: (name: string) => `${name}'s crate`,
		edit: 'Edit crate',
		editLocked: (host: string) => `Edit crate: locked by ${host}. Ask ${host}`,
		// ── H-10 Feature a crate (§8) ──
		feature: {
			title: 'Feature a crate',
			now: (name: string) => `Now: ${name}`,
			none: 'None featured',
			onEveryPhone: 'Featured · on every phone now',
			needs3: 'Needs 3 ready songs',
			// #5313 review: the featured crate dropped under 3 ready, so guests' phones lead with the phase's crate.
			thin: (name: string) => `Guests see the phase's crate until ${name} has 3 ready songs.`,
			ready: (n: number) => `${n} ready`,
			emptyTitle: 'No crates yet',
			make: 'Make a crate',
			edit: 'Edit crates',
			stop: 'Stop featuring',
			loadFailed: "Some crates didn't load",
			gone: 'That crate is gone.'
		},
		// H-10 §3 (a): Discover's crate shelf ⋯.
		menu: {
			label: 'Crate options',
			more: (title: string) => `More for ${title}`,
			feature: (name: string) => `Feature ${name} on every phone`,
			stop: (name: string) => `Stop featuring ${name}`
		}
	},

	// ── C5 · Search field and its result groups (G-06 §8) ──
	search: {
		placeholder: 'Song or artist',
		clear: 'Clear',
		group: {
			ready: 'Ready tonight',
			found: (n: number) => `${n} found`,
			online: 'Not ready yet',
			offline: 'From online',
			// #4652: said once; the group's cards carry no Can't make tag under it.
			cant: "Can't make tonight"
		},
		looking: 'Looking…',
		offlineOnline: 'Paused',
		empty: {
			title: (q: string) => `No match for “${q}”`,
			body: "Try the artist's name, or a crate."
		},
		// ── G-06 Search (§8) ──
		back: 'Back to Discover',
		recent: 'Your recent searches',
		tonight: 'People searched tonight',
		tryCrate: 'Or try a crate:',
		error: "Search didn't load.",
		onlineError: "Can't search online right now. Showing songs here only.",
		// C-14 §5 offline: the online part's place.
		onlineOffline: 'Online search needs a connection'
	},

	// ── G-06 §12 · The banned-song popup (D-49); a custom ban's headline is the server's pool, not copy ──
	shame: {
		builtin: { headline: 'Good times never seemed so... no.', gag: 'BA BA BAA' },
		body: (song: string) => `${song} is on the do-not-sing list.`,
		thatSong: 'That song',
		pick: 'Pick something else',
		fine: 'Fine...',
		custom: { fallback: 'Are you sure about this?' }
	},

	// ── C7 · Singer chip and colour slots ──
	// shortcut: C7 names these words but no spec gives them keys; ENC-DS (C7) may rename them in this group.
	singer: {
		you: 'You',
		host: 'Host',
		away: 'Away',
		more: (n: number) => `+ ${n} more`
	},

	// ── C8 · Key stepper and guide switch (G-23 §8) ──
	turn: {
		key: {
			group: 'Key',
			down: 'Key down',
			up: 'Key up',
			value: (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0'),
			name: [
				'much lower',
				'lower',
				'lower',
				'a bit lower',
				'original',
				'a bit higher',
				'higher',
				'higher',
				'much higher'
			]
		},
		guide: { off: 'Off', low: 'Low', full: 'Full' },
		// #5489: the fine level behind Off / Low / Full (owner ruling: power options in a submenu).
		guideMore: 'More guide levels',
		guideLevel: 'Guide level',
		guidePct: (n: number) => `${n}%`,
		// E4 · Turns (G-22 to G-28). #4656: moving your turn back one is Wait a turn everywhere.
		letOthers: 'Wait a turn',
		singSolo: 'Sing it solo',
		leave: 'Leave the line',
		// 03 D-07: a joined partner's way out of the duet (`duet.leave`), in Leave the line's place (#5339).
		dropOut: 'I drop out',
		getBackIn: 'Get back in line',
		imReady: "I'm ready",
		notReady: "I'm not ready after all",
		outTitle: "You're out of the line",
		outKept: 'Your songs are kept.',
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
			moveLater: 'Move us later'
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
			noLyrics: 'No lyrics for this one. Sing your heart out',
			instrumental: (left: string) => `♪ Instrumental · ${left}`,
			keyGuide: 'Key and guide'
		},
		// G-26 Sound: key and guide, a sheet over Singing
		sound: {
			title: 'Key and guide',
			label: 'Sound: key and guide',
			key: 'Key',
			guide: 'Guide voice',
			// R5-36: the (i) popover's sentence on Guide voice.
			guideHint: 'The singer, quietly underneath you.',
			remember: (title: string) => `We'll use these next time you sing ${title}.`,
			done: 'Done',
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
			nextSong: (place: string) => `Your next song · you're ${place}`,
			findSong: 'Find a song',
			seeLine: 'See the line'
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
			seeLine: 'See the line',
			nowSinging: 'Now singing',
			you: 'YOU',
			pickAnother: 'Add another song',
			// R5-28: the first-run coach mark, once per phone.
			coach: "We'll buzz you. Put your phone down.",
			coachOk: 'Got it',
			noneTitle: "You're not in the line yet",
			findSong: 'Find a song',
			backAria: 'Back to Discover'
		},
		// G-23 On deck (I'm ready, Sing it solo, Leave the line and Wait a turn are turn.* above; Key and Guide
		// voice are turn.sound's)
		deck: {
			label: 'On deck',
			title: "You're next",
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
		}
	},
	duet: {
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
			empty: 'Nobody else is here yet'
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
	},

	// ── C9 · Toasts (S-05) and every caller's toast line ──
	toast: {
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
		restarted: (title: string) => `Restarted ${title} from the top.`,
		skipped: (who: string, title: string) => `You skipped ${who}'s ${title}.`,
		skipRule: 'Only the singer can skip tonight',
		skipRuleAction: 'Turns',
		endNight: 'The TV is playing the finale.',
		// H-09 §8 `toast.endNight.oneMore`, as the prototype (`app.js:2457`): no stop.
		lastSong: 'Next song is the last',
		leftLine: 'You left the line. Your songs are kept.',
		ready: 'Ready',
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
			later: (title: string) => `Added ${title} to your songs.`,
			dup: 'Already in your songs'
		},
		// G-28: a duet asked, answered or claimed. Its "Already in your songs" is `add.dup`.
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
			took: "You're the host",
			expired: (name: string) => `${name} didn't answer. You're still the host.`,
			askedYou: (name: string, what: string) => `${name} asked about ${what}.`,
			asked: (host: string, me: string, what: string) => `Asked ${host}. Their phone shows: ${me} asked about ${what}.`,
			open: (host: string) => `${host}'s phone went quiet: room controls are open`,
			youAreNow: (name: string) => `You're the host now. ${name}'s locks stayed.`,
			controls: 'Host controls',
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
			askElse: 'Ask someone else',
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
	},

	// ── C9 · Confirm (S-06 §8.1): the confirms no screen section holds yet. delpl, rmperson and signout are
	// playlist.delete, line.rmPerson* and you.account.signOutConfirm. ──
	confirm: {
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
		}
	},

	// ── C13 · Settings row ──
	settings: {
		less: (label: string) => `Less ${label}`,
		more: (label: string) => `More ${label}`,
		lockAway: (host: string, n: number) => `${host}'s phone is away, controls open in ${n} min`
	},

	// ── C14 · QR block (phone) ──
	qr: {
		copy: 'Copy link',
		copied: 'Link copied',
		joined: 'Joined',
		added: 'Added',
		making: 'Making a code…',
		expired: 'Code expired',
		newCode: 'Show a new code',
		alt: (code: string) => `QR code for ${code}`,
		expiredCode: (code: string) => `${code}, expired`
	},

	// ── E5 · Playlists (G-12 to G-17) ──
	playlist: {
		count: (n: number) => plural(n, 'song', 'songs'),
		list: {
			title: 'Your playlists',
			new: 'New playlist',
			emptyTitle: 'No playlists yet',
			emptyBody: 'Open any song and tap Save to playlist.',
			kept: 'Kept with your account',
			tonight: 'Tonight only',
			// G-12 §8, lean: no second sentence; the S-01 banner says the rest.
			offline: 'Saved on this phone',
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
			emptyTitle: 'No songs yet',
			emptyBody: 'Open any song and tap Save to playlist.',
			/** The words of `emptyBody` in bold (G-13 §8: "tap **Save to playlist**"). */
			emptyBodyBold: 'Save to playlist',
			emptyCta: 'Find a song',
			goneHeading: 'Playlist',
			goneTitle: 'That playlist is gone',
			goneBack: 'Back to Discover',
			loadFailed: "This playlist didn't load"
		},
		row: {
			more: (title: string, artist: string) => `More for ${byArtist(title, artist)}`,
			add: 'Add to your songs',
			cantAdd: "Can't add tonight",
			inSongs: 'In your songs',
			inSongsMenu: 'In your songs · see the line',
			moveUp: 'Move up',
			moveDown: 'Move down',
			remove: (name: string) => `Remove from ${name}`,
			gone: 'No longer here'
		},
		announce: { moved: (title: string, n: number) => `Moved ${title} to ${ord(n)}` },
		name: {
			titleNew: 'New playlist',
			titleRename: 'Rename playlist',
			label: 'Name',
			placeholder: 'Like Warm-ups',
			errTitle: 'Give it a name',
			ideas: 'Ideas',
			ideaChips: ['Go-tos', 'Warm-ups', 'With Priya', 'Big nights'],
			goesIn: 'Goes in first',
			create: 'Create playlist',
			saveName: 'Save name',
			saving: 'Saving…'
		},
		save: {
			title: 'Save to playlist',
			sub: (title: string, artist: string) => (artist ? `${title} · ${artist}` : title),
			group: 'Your playlists',
			emptyTitle: 'No playlists yet',
			emptyBody: (title: string) => `Make one and ${title} goes straight in.`,
			done: 'Done'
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
			adding: 'Adding…',
			previewFailed: "Couldn't check this playlist"
		},
		delete: {
			title: (name: string) => `Delete ${name}?`,
			titleGeneric: 'Delete this playlist?',
			body: 'The songs stay in the library.',
			yes: 'Delete it'
		},
		toast: {
			moved: (title: string) => `Moved ${title}.`,
			removed: (title: string, name: string) => `Removed ${title} from ${name}`,
			alreadyIn: 'Already in your songs',
			seeLine: 'See the line',
			made: (name: string) => `Made ${name}`,
			savedNew: (title: string, name: string) => `Saved ${title} to ${name}`,
			renamed: (name: string) => `Renamed to ${name}`,
			savedTo: (name: string) => `Saved to ${name}`,
			removedFrom: (name: string) => `Removed from ${name}`,
			added: (n: number, name: string, cantPart = '', placePart = '') =>
				`${n} added from ${name}${cantPart}${placePart}`,
			// G-16 §6's two parts of `added` (app.js:2317).
			addedCant: (n: number) => ` · ${n} can't be made tonight`,
			addedPlace: (place: number) => `. You're ${ord(place)}.`,
			allIn: (name: string) => `All of ${name} is already in your songs`,
			yourPlaylist: 'your playlist',
			noneMade: 'Nothing here can be made tonight',
			deleted: (name: string) => `Deleted ${name}`
		}
	},

	// ── E6 · You (G-29 to G-32) ──
	you: {
		home: {
			title: 'You',
			at: (party: string) => `At ${party}`,
			groupAbout: 'About you',
			groupPhone: 'This phone',
			groupLeave: 'Leave',
			roomSettings: 'Room settings',
			roomYouHost: "You're the host",
			// " · n locked" only when something is (G-29 §8).
			roomOtherHost: (name: string, n: number) => (n ? `${name} is the host · ${n} locked` : `${name} is the host`),
			toFix: (n: number) => `${n} to fix`,
			name: 'Name and colour',
			account: 'Account',
			accountTonight: 'Tonight',
			accountKept: 'Kept',
			accountLogin: 'Login set',
			nights: 'Your nights',
			playlists: 'Your playlists',
			bigText: 'Bigger text',
			phone: 'Phone settings',
			help: 'Help and about',
			leave: 'Leave the room',
			logout: 'Log out on this phone',
			delhist: 'Delete your history',
			noHistory: 'Nothing to delete yet'
		},
		// G-35 Phone settings: this phone's own, never sent to the box.
		phone: {
			title: 'Phone settings',
			buzzLabel: "Buzz when I'm next",
			buzzCant: "Can't buzz here: the screen lights up",
			groupSeeing: 'Seeing',
			rmLabel: 'Reduce motion',
			bigLyrLabel: 'Bigger lyrics',
			preview: 'Preview',
			// party.js `lyrics[0]`: the preview's one line.
			previewLine: 'Every light in the room is on you now'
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
			groupAbout: 'About',
			version: 'Version',
			roomCode: 'Room code',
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
			label: 'Your name',
			takenTitle: (name: string) => `${name}'s taken`,
			takenBody: (name: string) => `Someone called ${name} is here tonight. Try another, like ${name} B.`,
			colourLabel: 'Your colour',
			slotTaken: (name: string) => `${name} too`,
			previewYou: 'You',
			save: 'Save',
			saving: 'Saving…',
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
			label: 'Set a password',
			titleSet: 'Set a password',
			titleChange: 'Change password',
			pw1: 'Password',
			pw2: 'Type it again',
			help: (min: number) => `${min} letters or more.`,
			shortTitle: 'That password is too short',
			shortBody: (min: number) => `Use ${min} letters or more.`,
			matchTitle: "The two don't match",
			matchBody: 'Type the same password in both boxes.',
			save: 'Save password',
			saving: 'Saving…',
			nameTaken: (name: string) => `Someone else already logs in as ${name}. Change your name first.`,
			doneSet: (name: string) => `Password set. Log in as ${name} on any phone.`,
			doneChange: 'Password changed. Other phones signed out.'
		},
		// G-32's username (DL-BLD-42): the login's own name, separate from the display name.
		username: {
			row: 'Username',
			change: 'Change',
			title: 'Change username',
			label: 'Username',
			hint: '3-24 letters, numbers or _',
			count: (n: number) => `${n}/24`,
			current: 'Current password',
			save: 'Save',
			done: 'Username changed',
			taken: 'That name is taken',
			invalid: 'Use 3-24 letters, numbers or _',
			wrongPassword: "That password isn't right"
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
			saving: 'Saving…',
			savedPic: 'Saved',
			title: 'Your night',
			tonightTitle: 'Tonight',
			card: {
				yourNight: 'Your night',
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
			save: 'Save picture',
			loading: 'Loading your night'
		}
	},

	// ── C15 · Chips, tags and filter chips (G-05, G-07) ──
	chips: {
		tag: {
			ready: 'Ready',
			hidden: 'Hidden',
			pickedBy: (name: string) => `Picked by ${name}`
		},
		filter: {
			label: 'Show',
			all: 'All',
			ready: 'Ready now'
		}
	}
} as const);
