// AR-35: every guest and shared string, grouped by surface and screen ID (01 §8.1, 02 §7 C1-C16).
// A key is defined once. A later PR that needs a missing key adds it in its own screen's group.
import type { Phase, RoomControl } from '$lib/contract';
import type { NoticeArgs } from './keys';
import { ord, plural } from './format';
import { enError } from './en-error';

const people = (n: number) => plural(n, 'person', 'people');
const checks = (n: number) => (n === 1 ? 'check' : 'checks');
const controls = (n: number) => (n === 1 ? 'control' : 'controls');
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

export const en = {
	// ── Shared: connection, loading, errors (01 §8.1; S-01 to S-04, S-09) ──
	state: {
		conn: {
			placeKept: 'Your place is kept.',
			wait: "Changes wait until you're back.",
			pillPlace: (n: number) => ` · you're still ${ord(n)}`,
			connected: 'Connected'
		},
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
		slow: { title: 'Taking longer than usual.', body: 'The Wi-Fi may be slow. This keeps trying.' },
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
			savedLine: (nightLine: string) =>
				`${nightLine}. The TV is playing the highlights, and every phone has its own night.`,
			keep: 'Keep my songs',
			seeNight: 'See your night',
			undo: 'Undo: keep the party going',
			undoReason: 'Undo works for 1 minute.',
			undoGone: 'Too late to undo: the night is saved.'
		},
		// S-08 Removed from the room
		removed: {
			label: 'Removed from the room',
			title: (name: string) => `${name} took you out of the room`,
			body: 'Your songs came out of the line. Your playlists are still on this phone.',
			start: 'Back to the start',
			joinAgain: 'Join again'
		},
		// S-10 Can't make songs
		cantMake: {
			title: "Can't make songs right now",
			back: 'Back',
			offTitle: "New songs can't be made right now.",
			offBody: 'Ready songs still play, and the line keeps moving.',
			onTitle: 'Songs can be made again.',
			onBody: 'The held songs are being made now. About 2 min each.',
			heldHeading: "Held until it's back",
			makingHeading: 'Being made',
			yours: 'Your song',
			theirs: (name: string) => `${name}'s song`,
			heldTag: 'Held: keeps its place',
			makingTag: 'Being made',
			adminTold: (name: string) => `${name}, the box's admin, was told. They can start it again.`,
			adminToldNone: "The box's admin was told. They can start it again.",
			seeReady: 'See songs that are ready'
		}
	},

	errors: {
		undo_expired: 'Too late to undo: the song has changed.',
		locked: (host: string) => `Only ${host} can change this right now.`,
		pick_limit: "That's all you can have in the line for now. One of yours has to play first.",
		cant_make: "The box can't make that one right now. Pick a ready song.",
		rate_limited: 'Too many tries. Wait a minute.',
		stale: 'That song has moved on. Nothing changed.',
		bad_login: 'Wrong name or password',
		duplicate: 'Already in your songs',
		starting: 'The box is starting. The party opens in a moment. This page tries again by itself.'
	},

	nav: {
		label: 'Main',
		back: 'Back',
		discover: 'Discover',
		playlists: 'Playlists',
		you: 'You',
		brand: 'Encore'
	},

	// ── Server-keyed copy (AR-39): fail.*, box.*, notice.* ──
	fail: {
		phone: 'Your song couldn’t play. Pick another, you keep your spot.',
		room: (a: string) => `${a}’s song couldn’t play. ${a} is picking another.`,
		tv: (a: string) => `${a}'s song couldn't play. ${a} is picking another.`,
		admin: (s: string, job: string, w: string, r: string, a: string) =>
			`${s} failed at ${job} on ${w} (${r}). ${a} kept their spot and is picking another.`,
		adminTold: (admin: string) => `${admin}, the box's admin, was told.`,
		adminToldAnon: "The box's admin was told."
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
		open: () => 'Room controls are open again',
		'box-hidden': (n: NoticeArgs) => `${n.by} hid the box notice for the room`,
		duetSolo: (n: NoticeArgs) => `${n.by} is singing solo now`,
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
			label: 'Your name',
			placeholder: 'Your name',
			help: 'Shows on the TV when you sing. Up to 16 letters.',
			previewText: 'How the TV and the line show you.',
			changeColour: 'Change colour',
			cta: "I'm in",
			needName: 'Type a name to carry on.',
			clashTitle: (n: string) => `Is that you, ${n}?`,
			clashBody: (n: string) => `Someone called ${n} is already here tonight.`,
			clashMe: "That's me",
			clashOther: "I'm someone else",
			clashAdded: 'Added a letter so people can tell you apart. Change it if you like.',
			// "That's me" on a phone kept as someone else joins as them (the #2521 review): new string, no prototype text.
			joinedAs: (n: string) => `You're in as ${n}`
		},
		colour: {
			title: (n: string) => `Change colour, ${n}`,
			body: 'We picked one nobody has. Your name always shows with it, so sharing a colour is fine.',
			group: 'Your colour',
			names: ['Pink', 'Cyan', 'Orange', 'Lilac', 'Lime', 'Gold', 'Tomato', 'Sky', 'Mint', 'Violet'],
			slotLabel: (c: string, who?: string) => (who ? `${c}, ${who} has it too` : c),
			previewText: 'This is how the TV and the line show you.'
		},
		finding: {
			title: 'Finding the party…',
			body: (p: string) => `Looking for ${p}. This takes a second or two.`,
			slowTitle: 'Still looking…',
			// R8 allowlist: names the app.
			slowBody: 'The Wi-Fi may be slow. Encore keeps looking, or type the code from the TV.',
			typeCode: 'Type the room code instead',
			sr: 'Finding the party'
		},
		ended: {
			title: 'This party has ended',
			body: "Scan the TV's code if there's a new party.",
			scan: 'Scan the TV again',
			typeCode: 'Type a room code'
		},
		code: {
			title: 'Room code',
			body: "It's on the TV, next to the QR: 4 letters, then 2 numbers.",
			label: 'Room code',
			placeholder: '4 letters, 2 numbers',
			cta: 'Find the party',
			needCode: 'Type the whole code',
			wrongTitle: 'No party with that code',
			wrongBody: 'Check the code on the TV and try again.',
			expiredTitle: 'That code has changed',
			expiredBody: 'Each party gets a new code. Scan the TV again, or type the code it shows now.',
			back: 'Back'
		},
		back: {
			lead: (p: string) => `Welcome back to ${p}`,
			title: (n: string) => `Hi again, ${n}`,
			body: 'Same name and colour as last time. Your playlists are here too.',
			cta: 'Start singing',
			login: 'Log in with a saved account'
		},
		login: {
			title: 'Log in on this phone',
			body: 'Use the name and password you set on your other phone.',
			name: 'Name',
			password: 'Password',
			cta: 'Log in',
			busy: 'Logging in…',
			errorTitle: 'Wrong name or password',
			errorBody: 'Check both and try again. Passwords are case-sensitive.',
			needBoth: 'Type your name and password.',
			done: (n: string) => `Logged in as ${n}. Your playlists are here.`,
			// The host's one-time code (POST /api/account/reset), kept from the old join (ENC-JOIN-090); not in G-04's
			// spec yet. The link opens the step and is its title.
			reset: 'Use a reset code',
			code: 'Reset code',
			newPassword: 'New password',
			resetCta: 'Set password',
			needAll: 'Type your name, the code and a new password.',
			wrongCode: 'Wrong name or code',
			wrongCodeBody: 'Ask the host for a new code.',
			// The server's refusal of the new password (a 400): too short, or too easy (`passwordProblem`).
			pwShort: (min: number) => `Use ${min} letters or more.`,
			pwWeak: 'That password is too easy to guess',
			backToLogin: 'Log in with a password'
		},
		// S-11 Party is full. `n` is always the server's cap (R7); a room with no name is `noName`.
		full: {
			title: 'This party is full',
			noName: 'this party',
			body: (n: number, p: string) =>
				`${plural(n, 'phone is', 'phones are')} in ${p}, as many as the box takes. Ask someone to leave, or wait a minute and try again.`,
			retry: 'Try again',
			start: 'Back to the start'
		}
	},

	// ── C1 · Now bar (G-18, G-19, H-05) ──
	nowbar: {
		reconnecting: 'Reconnecting…',
		tvReconnecting: 'The TV is reconnecting · the line still works',
		line1: (singer: string, title: string) => `${singer} · ${title}`,
		notInLine: 'Not in line',
		you3rd: (n: number, min: number) => `You're ${ord(n)} · ${min} min`,
		youreNext: "You're next",
		// Your next song can't be made (D-11) or waits for a maker (D-12): said where "You're next" would be.
		cantMake: "Can't make your song",
		held: "Held · can't make songs now",
		afterSong: (name: string) => `After ${name}'s song`,
		readySuffix: ' · ready',
		singingLeft: (time: string) => `You're singing · ${time} left`,
		outKept: 'Out of the line · songs kept',
		nobody: "Nobody's singing",
		beFirst: 'Be first: add a song',
		preParty: 'Party not started',
		setupToFix: (n: number) => `Setup: ${n} to fix`,
		readyToStart: 'Ready to start',
		paused: ' · Paused',
		getReady: 'Get ready',
		handleAria: 'Pull up: now playing, the line and the room',
		newReason: (reason: string) => `. New: ${reason}`,
		pillAria: (singer: string, song: string, status: string) => `${singer} · ${song}. ${status}. Open the line`,
		pillAriaNobody: (status: string) => `Nobody's singing. ${status}. Open the line`,
		pillAriaNext: (status: string) => `You're next. ${status}. Open the line`,
		pillAriaPre: (status: string) => `Party not started. ${status}. Open the line`,
		openLine: 'Open the line',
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
		byline: (names: string, artist: string) => `${names} · ${artist}`,
		nothingOn: "Nothing's on yet",
		beFirst: 'Be first.',
		upNext: (names: string, many: boolean) => `${names} ${many ? 'are' : 'is'} up next.`,
		preParty: 'Party not started',
		preBody: 'Pause and Skip start working once the party does.',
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
		lockedAria: (host: string) => `${host} locked the line. Ask ${host}`,
		offlineMine: "Saved on this phone. Changes wait until you're back.",
		offlineNote: "Reconnecting… Changes wait until you're back.",
		tvDown: 'The TV is reconnecting. The line still works.',
		empty: 'No one in line yet.',
		// #1535's songs, in the Everyone view's empty state: a tap adds one as your turn.
		grabs: 'Up for grabs',
		grabAria: (title: string) => `Sing ${title}`,
		findSong: 'Find a song',
		mineEmpty: 'No songs yet. Your songs wait here and go in one per turn.',
		out: 'Out of the line',
		outKept: 'Your songs are kept.',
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
		minePrep: 'Getting ready… about 2 min',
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
		menuSwap: 'Swap for another song',
		menuSave: 'Save to playlist',
		menuLater: 'Let others go first',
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
		menuLockedOwn: (host: string) => `${host} locked the line. Your own song can still come out.`,
		sheetLabel: (title: string) => `Options for ${title}`,
		sheetPlace: (n: number) => `${ord(n)} in line`,
		sheetPlayNext: 'Play next',
		sheetRemove: 'Remove from line',
		sheetRemovePerson: (name: string) => `Remove ${name} from the room`,
		sheetLockedTag: 'Locked',
		sheetFirst: "It's already next.",
		sheetNote: (name: string) => `${name}'s phone is told, and the TV names who did it. Each one has Undo.`,
		sheetOwn: 'This is your own song.',
		sheetGone: 'That song has left the line',
		sheetGoneBody: 'It may have just been sung or removed.',
		sheetBack: 'Back to the line',
		rmPersonTitle: (name: string) => `Remove ${name} from the room?`,
		rmPersonBody: (name: string) =>
			`${name}'s songs come out of the line, and their phone says you took them out. They can join again. Undo for 5 seconds.`,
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
			savedNext: (title: string) => `New order saved. Next up: ${title}`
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
		niceSr: 'Nice! Give it a second, then cheer again.',
		niceAria: 'Nice! Clap again in a moment',
		// With no names to give (they lag the count), just the count: never "cheered ·  just now".
		ripple: (count: number, names: string) =>
			names ? `${people(count)} cheered · ${names} just now` : `${people(count)} cheered`,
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
			endSongAria: 'End your song early',
			lockedAria: (label: string, host: string) => `${label}: locked by ${host}. Ask ${host}`,
			lockedAriaNoHost: (label: string) => `${label}: locked by the host`
		},
		sheet: {
			title: 'Room',
			youHost: "You're the host",
			back: 'Back to the drawer',
			settings: 'Room settings',
			settingsHint: 'Turns, TV look, phases, people, crates',
			toFix: (n: number) => `${n} to fix`,
			hostControls: 'Host controls',
			hostLocked: (n: number) => `${n} locked · hand over, stop being host`,
			hostNone: 'Nothing locked yet · lock controls, hand over',
			otherHost: (name: string) => `${name} is the host`,
			otherHostHint: (n: number) => (n === 0 ? 'Nothing locked' : `${n} room ${controls(n)} locked`),
			quietSuffix: ' · phone quiet',
			takeHost: 'Take host',
			takeHostHint: 'Nobody is the host: everyone can change everything',
			tonight: 'Tonight',
			endNight: 'End the night',
			endHint: 'Asks first. The TV plays the highlights.',
			endLocked: (host: string) => `Locked by ${host}`
		},
		// C-01 §8: the hub's titles, its host card and its area list. The Host row reuses the Room sheet's words above.
		hub: {
			title: 'Room settings',
			titleSplit: 'Ready for tonight'
		},
		hostCard: {
			noneTitle: 'No host: everyone can change these.',
			noneBody: ' Every change has Undo, and the TV says who did it.',
			take: 'Take host',
			meTitle: "You're the host",
			meLocked: (n: number) => `${n} locked · open Host controls`,
			meNone: 'Nothing locked yet · open Host controls',
			otherTitle: (host: string) => `${host} is the host`,
			quiet: (host: string, n: number) => `${host}'s phone is quiet: locks lift in ${n} min. `,
			// `locks` in ROOM_CONTROLS order, joined with ", " as the prototype does (not Intl.ListFormat).
			lockedSome: (locks: RoomControl[]) =>
				`Locked: ${locks.map((c) => CONTROL[c]).join(', ')}. Everything else is open.`,
			what: (c: RoomControl) => CONTROL[c],
			nothing: 'Nothing is locked: everyone can still change everything.'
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
			ready: 'Ready for tonight',
			readyHintFix: 'Each check with its fix',
			readyHintOk: 'Every check is ready',
			readyTag: 'Ready',
			turns: 'Turns',
			turnsHint: 'Who can skip, songs per guest, quiet phones',
			skipAnyone: 'Anyone',
			skipSinger: 'Only the singer',
			phases: 'Night phases',
			phasesAuto: 'Switch on their own, with a prompt first',
			phasesManual: 'Auto paused: pick one',
			phase: (p: Phase) => PHASE[p],
			people: 'People in the room',
			peopleHint: "Who's here and away; remove someone",
			peopleValue: (n: number, m: number) => `${n} here${m ? `, ${m} away` : ''}`,
			crates: 'Crates',
			cratesHint: 'Make, edit and feature collections',
			lyrics: 'TV look: lyrics',
			lyricsHint: 'Size, style and timing of the words',
			behind: 'Behind the lyrics',
			behindHint: 'What the TV shows behind the words',
			behindValue: { beat: 'Song colours', one: 'One colour', viz: 'Visualizer' },
			onScreen: 'On screen',
			onScreenHint: "Progress, who's next, cheers, join QR",
			sound: 'Sound and output',
			soundHint: 'Where sound plays, test sound',
			soundValue: { tv: 'TV speakers', soundbar: 'Soundbar', box: "Box's speaker" },
			screens: 'Screens',
			screensHint: 'The TV and extra screens',
			outOfSync: (n: number) => `${n} out of sync`,
			featureCrate: 'Feature a crate',
			showNight: 'Show the night',
			showNightHint: 'On the TV',
			showNightBusy: 'Between songs only',
			showNightEmpty: 'After the first song',
			showNightOn: 'On the TV now',
			showNightFailed: "Couldn't show it · Try again",
			endNight: 'End the night',
			endNightHint: 'TV finale, then everyone gets their night'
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
			intro: 'Pick by picture. The preview is the TV, and the TV changes as you tap.',
			styleHead: 'How the words light up',
			style: {
				fill: 'Fill in colour',
				fillHelp: "Sung words fill with the singer's colour",
				bounce: 'Bouncing dot',
				bounceHelp: 'A dot hops over each word',
				line: 'Whole line',
				lineHelp: 'The line lights up at once'
			},
			wordsHead: 'The words',
			size: {
				label: 'Size',
				hint: 'Bigger reads from the back of the room',
				big: 'Big',
				bigger: 'Bigger',
				huge: 'Huge'
			},
			font: { label: 'Letters', hint: "Sign is the night's neon lettering", sign: 'Sign', plain: 'Plain' },
			caps: {
				label: 'Letter case',
				hint: 'Capitals are easier to read but shout a little',
				as: 'As written',
				caps: 'CAPITALS'
			},
			lines: {
				label: 'Lines around the one you sing',
				hint: "More lines help people who don't know the song",
				none: 'None',
				one: 'One each side',
				two: 'One before, two after'
			},
			readingHead: 'Help reading',
			reading: { label: 'Reading under the words', hint: 'How to say lines in another script' },
			translation: { label: 'English under the words', hint: 'For songs in another language' },
			timingHead: 'Timing for every song',
			timing: 'Timing',
			onTime: 'Words right on time',
			laterBy: (s: string) => `Words ${s} s later`,
			earlierBy: (s: string) => `Words ${s} s earlier`,
			earlier: 'Words earlier',
			later: 'Words later',
			reportHint: 'If one song is off, report it from its Song sheet.'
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
			lastOne: 'next: Late night is the last one',
			stays: 'stays until you pick another',
			modeHead: 'How phases change',
			mode: 'Switch phases',
			modeAutoHelp: "On their own: you're asked first, and no answer in 1 min switches anyway",
			modeManualHelp: 'Only when you choose',
			auto: 'On their own',
			manual: 'When I choose',
			pausedLead: 'Auto paused.',
			pausedBody: (phase: string) => ` The night stays in ${phase} until you pick another.`,
			autoBack: 'Turn auto back on',
			pickHead: 'Pick a phase now',
			betweenSongs: 'Changes between songs',
			help: { warmup: 'Gentle, big join QR', peak: 'Bold, anthems first', late: 'Softer, dimmer TV' },
			pickTurnsOff: 'Picking one turns the automatic switch off.',
			timesHead: 'Times',
			timesAuto: "Rough times; the room's energy decides",
			timesManual: 'Used when auto is on',
			peakFrom: 'Peak from',
			lateFrom: 'Late night from',
			about: (time: string) => `About ${time}`,
			earlier: (label: string) => `${label} 30 minutes earlier`,
			later: (label: string) => `${label} 30 minutes later`,
			toastAuto: "Phases switch on their own again. You're asked first.",
			toastManual: (phase: string) => `Auto paused. The night stays in ${phase} until you pick.`,
			toastPicked: (voice: string) => `The lights change: ${voice}`,
			voice: { warmup: 'Come on in', peak: 'Encore!', late: 'One more?' }
		},
		// C-09 Add a screen (§8); the plate's own words (Copy link, Link copied, Added) are `qr.*`.
		addScreen: {
			title: 'Add a screen',
			intro: 'Scan this on the other TV or tablet.',
			caption: 'Screen code',
			waiting: 'Waiting for the screen…',
			on: (name: string) => `${name} is on`,
			// A screen nobody has named yet.
			unnamed: 'The new screen',
			// "Screens" is the link to C-08.
			next: { lead: 'Choose what it shows in ', link: 'Screens', end: '.' },
			copyFailed: "Couldn't copy the link",
			done: 'Done',
			ask: (admin: string) => `Ask ${admin}`
		},
		// C-02 Turns; the option words are the area list's (`room.areas.skipAnyone` / `skipSinger`)
		turns: {
			title: 'Turns',
			group: { skipping: 'Skipping', fair: 'Fair turns', between: 'Between songs', quiet: 'Quiet phones' },
			grabs: { label: 'Up for grabs', hint: 'Ready songs to start from when nobody is in line' },
			handoff: {
				label: 'Now singing card',
				hint: "How long the TV shows who's up before the song",
				off: 'Off',
				sec: (ms: number) => `${ms / 1000} s`
			},
			skip: {
				label: 'Who can skip a song',
				hintAll: 'Anyone can skip from their Now bar, with Undo',
				hintSinger: 'Only the singer can end their own song'
			},
			limit: { label: 'Songs per guest', hint: 'How many songs each guest can line up', none: 'No limit' },
			grace: {
				label: 'Skip a quiet phone after',
				hint: "A guest whose phone is quiet this long moves later. A quiet host's locks lift too.",
				min: (m: number) => `${m} min`
			}
		},
		// C-12 Crates (§8): the room's list. A tile's caption is `caption(n)` plus one suffix.
		crates: {
			title: 'Crates',
			caption: (n: number) => plural(n, 'song', 'songs'),
			featured: '· Featured',
			hidden: '· Hidden',
			notYet: "· Guests can't see it yet",
			startTitle: 'Start from a starter',
			startBody: 'Guests see it once it has 3 ready songs.',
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
				noBody:
					"Check the TV isn't muted and its volume is up. If the TV uses a soundbar, pick Soundbar below. Then play it again.",
				again: 'Play the test sound again',
				worksTitle: 'Sound works.',
				worksBody: (where: string) => ` You heard the test chime on the ${where}.`,
				play: 'Play a test sound',
				uncheckedTitle: 'Not checked yet.',
				uncheckedBody: ' Play a short chime and say if you heard it. This is the only check that needs you.',
				busy: 'The test plays between songs.'
			},
			lockedReason: 'The test is open on Ready for tonight.',
			group: { output: 'Output', every: 'Every song' },
			out: {
				label: 'Where sound plays',
				hint: 'Pick the one plugged into the box',
				tv: 'TV',
				soundbar: 'Soundbar',
				box: 'The box',
				// In sentences (R4C-08: never "the machine").
				where: { tv: 'TV speakers', soundbar: 'soundbar', box: "box's speaker" }
			},
			guide: {
				label: 'Guide voice to start with',
				hint: "The singer's voice, quietly under theirs. Each singer can change it.",
				off: 'Off',
				low: 'Low',
				high: 'High'
			},
			intro: {
				label: 'Song intro',
				hint: 'How long the music plays before the first words',
				short: 'Short',
				full: 'Full'
			}
		},
		// C-10 People (§8, less text: no intro, a shorter Away note and empty card, owner rule)
		people: {
			title: 'People in the room',
			emptyTitle: 'Only you so far',
			emptyBody: 'Guests appear here as they join.',
			showCode: 'Show the join code',
			here: (n: number) => `Here (${n})`,
			away: (n: number) => `Away (${n})`,
			awayNote: 'Their songs wait.',
			you: (name: string) => `${name} (you)`,
			whereYou: 'You',
			whereYouHost: 'You · the host',
			hereSince: (time: string) => `Here since ${time}`,
			awayFor: (m: number) => `Away · phone quiet ${m} min`,
			songs: (n: number) => plural(n, 'song tonight', 'songs tonight')
		},
		// C-13 Crate editor; Feature it's toasts and TV line are H-10's (`toast.crateFeatured`, `notice.crate`)
		crateEdit: {
			name: 'Name',
			saved: 'Saved',
			fewTitle: 'Add at least 3 ready songs.',
			fewBody: (r: number) => ` Guests don't see this crate yet (${r} ready).`,
			add: 'Add songs',
			songs: 'Songs',
			dragHint: 'Drag to reorder',
			empty: 'No songs yet. Add from search or the history shelves.',
			moved: (title: string) => `Moved ${title}`,
			removed: (title: string, crate: string) => `Removed ${title} from ${crate}`,
			showHead: 'Show it',
			feature: 'Feature it',
			featureHelp: 'First on every phone and on the TV',
			hiddenNoFeature: 'Hidden from guests',
			needThree: 'Needs 3 ready songs',
			hide: 'Hide from guests',
			hideHelp: 'Keep it for later without deleting it',
			phase: 'Feature by itself at',
			phaseHelp: 'When the night reaches this phase',
			never: 'Never',
			warmup: 'Warm-up',
			peak: 'Peak',
			late: 'Late',
			delete: 'Delete crate',
			delTitle: 'Delete this crate?',
			delBody: 'Guests stop seeing it on Discover. The songs stay in the library.',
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
			makeHostHelp: 'They get an invite to accept or decline',
			remove: 'Remove from the room',
			confirmTitle: (name: string) => `Remove ${name} from the room?`,
			confirmBody: (name: string) =>
				`${name}'s songs come out of the line and their phone says you took them out. They can join again. The TV says you did it.`,
			confirmYes: 'Remove',
			toastRemoved: (name: string) => `Removed ${name} from the room. Their phone is told.`,
			gone: 'That person has left the room.'
		},
		// C-05 TV look: behind the lyrics. `savedOnTv` is C-04's too.
		behind: {
			title: 'Behind the lyrics',
			intro: 'Pick by picture. The TV changes as you tap.',
			groupLabel: 'Behind the lyrics',
			beat: 'Song colours',
			beatHelp: "The song's colours, pulsing on the beat",
			one: 'One colour',
			oneHelp: "A calm wash in the night's colour",
			viz: 'Visualizer',
			vizHelp: 'Bars that move with the music',
			nightHead: 'With the night',
			dimLate: 'Dim at late night',
			dimLateHelp: 'Softer and slower after the switch to late night',
			savedOnTv: 'Saved · on the TV now'
		},
		// C-06 TV look: on screen; `always` / `off` serve both segmented rows.
		tvScreen: {
			title: 'TV look: on screen',
			intro: 'What the TV shows around the words. Fewer things on screen keeps the lyrics first.',
			duringHead: 'During a song',
			progress: 'Progress bar',
			progressHelp: 'A thin line along the bottom shows how long is left',
			next: 'Who sings next',
			nextHelp: 'Near the end keeps the screen calm until it matters',
			nextEnd: 'Near the end',
			always: 'Always',
			off: 'Off',
			cheersRow: 'Cheers on the TV',
			cheersHelp: "Cheers float up in the sender's colour",
			joinHead: 'Joining',
			qr: 'Join QR',
			qrHelp: 'Between songs it shows big; during a song it hides',
			between: 'Between songs',
			code: 'Room code',
			codeHelp: (code: string) => `For phones that can't scan: ${code}`,
			nextPill: 'Next:',
			cheers: (n: number) => plural(n, 'cheer', 'cheers')
		},
		// C12 CheckRow: the words every check row shares, then each check's own (H-04 §8). The server composes a check's
		// `line` from these (D-13), so the phone, the TV and the admin read one sentence.
		check: {
			tv: {
				name: 'The TV is connected',
				ok: (screen: string) => `${screen} is showing the party.`,
				not: (address: string) =>
					`The TV isn't showing the party yet. Open ${address}/tv on the TV, then pair it from Screens.`,
				down: 'The TV lost its connection. The line still works; reload the TV from Screens.',
				fix: 'Pair the TV'
			},
			sound: {
				name: 'Sound plays on the TV',
				ok: 'You heard the test sound.',
				not: 'Did you hear the test sound on the TV?',
				fix: 'Play it again'
			},
			join: {
				name: 'Phones can join',
				ok: 'Phones on this wifi can open the party.',
				not: "Phones can't open the party yet. The box's admin can switch it to the safe address.",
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
				not: "Can't make new songs right now. Ready songs still play.",
				detail: "The box isn't making songs: nothing is splitting voices or timing lyrics on it."
			},
			space: {
				name: 'Room for new songs',
				ok: (gb: string, n: number) => `${gb} GB free: room for about ${n} more songs.`,
				not: (gb: string) => `Only ${gb} GB free. New songs can’t be saved soon.`
			},
			test: {
				name: 'A test song plays',
				ok: (title: string) => `${title} played on the TV with lyrics.`,
				not: 'Play one short song to check lyrics and sound.',
				fix: 'Play a test song'
			},
			pill: {
				ready: 'Ready',
				notReady: 'Not ready',
				needsYou: 'Needs you',
				checking: 'Checking…',
				skipped: 'Skipped tonight'
			},
			heard: 'Yes, I heard it',
			playAgain: 'No, play it again',
			ask: (who: string) => `Ask ${who}`,
			asked: (who: string, at: string) => ` Asked ${who} at ${at}.`,
			askedAnon: (at: string) => ` Asked the box's admin at ${at}.`,
			hiddenMine: 'Hidden on your phone. ',
			skippedLine: (not: string) => `Skipped for tonight. ${not}`,
			lastChecked: (at: string) => ` Last checked ${at}.`,
			boxJob: (who: string) => `This is the box's job, so ${who} fixes it.`,
			details: 'Details',
			skipTonight: 'Skip for tonight',
			hideMine: 'Hide on my phone',
			showAgain: 'Show it again',
			open: (area: string) => `Open ${area}`
		},
		// H-03 / H-04 §8: the next step above the checks, before the party and once it's on
		next: {
			onToFixSub: 'The party is on. Fix these when you can.',
			allOkTitle: "The party's on.",
			allOkBody: ' Every check is ready.',
			toFix: (n: number) => `Ready for tonight: ${n} to fix`,
			blockedReason: { before: 'The TV and ', after: ' must be ready before guests can come in.' },
			startAnyway: 'Start the party anyway',
			anywayReason: 'The TV and joining are ready, so guests can come in. The rest can wait.',
			start: 'Start the party',
			startReason: 'Every check is ready. The TV will show the join QR.',
			starting: 'Starting…'
		},
		checks: {
			heading: 'Ready for tonight',
			subBefore: 'Only the TV and joining must be ready',
			subStarted: 'Checks keep running all night',
			readyFold: (n: number) => `${n} ready`
		},
		// C-08 Screens (§8)
		screens: {
			title: 'Screens',
			main: 'Main',
			shows: (x: string) => `Shows: ${x}`,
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
			tvDown:
				'The TV lost its connection. The line still works. Reload it from here; it comes back on the same screen.',
			reload: 'Reload the TV',
			pairLine: (addr: string) => `Open ${addr}/tv on the TV. It shows a 4-digit code to type here.`,
			pair: 'Pair the TV',
			behind: (s: number) => `${s.toFixed(1)} s behind the TV, so words land late. Fix lines it up again.`,
			fix: 'Fix',
			onlyTv: 'Only the TV',
			onlyTvBody: 'Add a tablet in the kitchen for the Up next board, or a second TV for the words.',
			goneHead: 'Taken out tonight',
			goneHelp: 'It shows the join page until someone lets it back in',
			letBack: 'Let it back in',
			add: 'Add a screen',
			toastSynced: (n: string) => `${n} is in sync again.`,
			toastReloading: 'Reloading the TV…',
			toastTvBack: 'The TV is back.',
			toastRemoved: (n: string) => `Removed ${n}. It goes back to the join page.`,
			toastBack: (n: string) => `${n} is back in the party.`
		},
		// C-08's one-screen sheet (§8)
		screen: {
			name: 'Name',
			nameHelp: "The name you see here. Guests don't see it.",
			shows: 'What it shows',
			all: 'Everything',
			board: 'Up next',
			words: 'Words only',
			allHelp: "Lyrics, who's singing and the join QR",
			boardHelp: "The line and who's next, big",
			wordsHelp: 'Only the lyrics, for a second room',
			mainNote: "The main TV plays the sound. It can't be removed; pair another TV to replace it.",
			remove: 'Remove this screen',
			save: 'Save name',
			toastSaved: (name: string, x: string) => `Saved ${name}. Shows: ${x}.`,
			goneTitle: 'That screen was removed',
			goneBody: 'It may have just been taken off.',
			goneBack: 'Back to screens'
		},
		// C-14 Add songs to a crate (§8).
		addSongs: {
			title: (crate: string) => `Add songs to ${crate}`,
			// The field's placeholder is G-06's (`search.placeholder`); its name is this, never shown.
			searchLabel: 'Search songs to add',
			history: 'The room loves and sung tonight',
			matches: 'Matches',
			groupLabel: 'Songs to add',
			needsPrep: 'needs prep',
			cant: "can't make tonight",
			held: 'on hold',
			none: "No songs match. Try the artist's name.",
			tick: 'Tick songs to add',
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
			body: 'Being the host locks nothing by itself. On Host controls you lock room controls one at a time, or all at once, so only you can change them.',
			still: { lead: 'Everyone can still', text: ' pick songs, sing, cheer, and move or skip their own songs.' },
			choose: { lead: 'You choose what to lock:', text: ' skip, the line, the TV look and more.' },
			handOver: { lead: 'Hand it over', text: ' or stop being host any time.' },
			quietLift: (n: number) =>
				`If your phone goes quiet for ${n} min, your locks lift and everyone can change things again.`,
			yes: 'Take host',
			otherTitle: (host: string) => `${host} is the host`,
			oneHost: 'One host per room',
			locked: (host: string, n: number) => `${host} locked ${plural(n, 'room control', 'room controls')}`,
			nothingLocked: 'Nothing is locked',
			otherBody: (host: string) =>
				`Everything else is open to everyone. ${host} can hand host to you, or stop being host.`,
			youTitle: "You're the host",
			youBody: (time: string) =>
				`You've been the host since ${time}. Lock controls, hand over or stop on Host controls.`,
			openControls: 'Open Host controls',
			beingHost: 'being the host'
		},
		badge: 'HOST',
		// C-23 Host controls. A plate whose start is bold is its lead and the rest.
		ctl: {
			title: 'Host controls',
			youAre: (time: string) => ({ lead: "You're the host.", text: ` Since ${time}.` }),
			nLocked: (n: number, total: number) =>
				` ${n} of ${total} room controls locked: only you can change ${n === 1 ? 'it' : 'them'}.`,
			nothingLocked: ' Nothing is locked: everyone can change everything.',
			pending: (name: string) => ({
				lead: `Waiting for ${name} to accept.`,
				text: ' The invite expires in 2 min. You stay the host until they say yes.'
			}),
			groupHost: 'Host',
			handLabel: 'Hand over host',
			handHint: 'They get an invite to accept or decline',
			handWaiting: 'An invite is waiting for an answer',
			stopLabel: 'Stop being host',
			stopHint: 'Every lock lifts and room controls open to everyone',
			groupLocks: 'Lock room controls',
			allLabel: 'Lock everything',
			allHint: 'Every room control below, in one go',
			byAll: 'Locked by Lock everything',
			locksNote: (me: string) =>
				`Guests still see a locked control, with a lock and “Ask ${me}”. It's a friendly “please don't touch”, not a password.`,
			groupLine: 'The line',
			lineLabel: 'The line',
			lineHint: 'Move, play next or remove songs',
			waiting: (n: number) => `${n} waiting`,
			announceLocked: (label: string) => `Locked ${label}`,
			announceUnlocked: (label: string) => `Unlocked ${label}`,
			nobody: {
				lead: 'Nobody is the host.',
				text: ' Everyone can change every room control. Take host to lock some of them.'
			},
			otherBody: (host: string) => `Only the host sees these switches. ${host} can hand host to you.`
		},
		// C-23's Hand over host sheet
		hand: {
			title: 'Hand over host',
			sub: 'Your locks stay as they are',
			body: 'They get an invite on their phone. Nothing changes until they accept, and it expires after 2 min.',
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
			body: (host: string) => `${host} locked it. Your own songs still work.`,
			// "{lead}{text}{mins}{end}" with the lead and the minutes bold, as the prototype's plate.
			quiet: {
				lead: (host: string) => `${host}'s phone is quiet.`,
				text: ' If it stays quiet, this opens to everyone in ',
				mins: (n: number) => `${n} min`,
				end: '.'
			},
			openTitle: (label: string) => `${label} is open`,
			openBody: (host: string) => `Anyone can change this now. ${host} hasn't locked it.`,
			openNobody: 'Anyone can change this now. Nobody is the host.',
			plateLead: (host: string) => `${host} is the host`,
			// `what` as it reads mid-sentence ("turns", "TV look"), so a name keeps its capitals.
			plateBody: (host: string, what: string) => `${host} locked ${what}. You can look, not change. Ask ${host}.`,
			plateQuiet: (host: string, label: string, n: number) =>
				`${host}'s phone is quiet. ${label} opens to everyone in ${n} min.`,
			allPlate: (host: string) =>
				`${host} locked every room control. Ready for tonight stays open: anyone can run its checks or ask the box's admin.`,
			tag: 'Locked',
			by: (host: string) => `Locked by ${host}`,
			aria: (label: string, host: string) => `${label}: locked by ${host}. Ask ${host}`
		},
		// C-25 Become host? A row or line with a bold part is its lead and the rest.
		invite: {
			thirty: (name: string) => `The host invite from ${name} expires in 30 seconds.`,
			title: 'Become the host?',
			from: (name: string) => `An invite from ${name}`,
			question: (name: string) => `${name} wants to make you the host`,
			locked: (name: string, n: number) => ({
				lead: `${name} locked ${plural(n, 'control', 'controls')}`,
				text: ' right now. You can change that on Host controls.'
			}),
			nothingLocked: { lead: 'Nothing is locked', text: ' right now. You can change that on Host controls.' },
			still: 'You still pick, sing and cheer like everyone else.',
			expiresLead: 'Expires in ',
			expiresEnd: '. No answer counts as no thanks.',
			accept: 'Accept',
			noThanks: 'No thanks',
			expiredTitle: 'This invite expired',
			expiredBody: (name: string) => ({
				lead: '2 minutes passed.',
				text: ` ${name} is still the host and has been told you didn't answer.`
			})
		},
		endNight: {
			nightLine: (r: { songs: number; singers: number; cheers: number; people: number }) =>
				`${plural(r.songs, 'song', 'songs')}, ${plural(r.singers, 'singer', 'singers')}, ${r.cheers} cheers from ${r.people} people`,
			seeNight: 'See your night'
		}
	},

	// ── C2 · Song card (G-05 §8) ──
	song: {
		add: {
			label: (title: string, artist: string) => `Add ${title}, ${artist}`,
			prepSuffix: ', needs about 2 minutes to get ready',
			cantLabel: (title: string, artist: string) => `Can't add ${title}, ${artist} tonight`,
			mineLabel: (title: string, artist: string) => `${title}, ${artist} is in your songs`,
			doneLabel: (title: string, artist: string) => `Added ${title}, ${artist}`,
			done: 'Added'
		},
		tag: {
			prep: 'Needs ~2 min prep',
			cant: "Can't make tonight",
			held: 'On hold',
			duet: 'Duet',
			sung: (n: number) => `Sung ${n}× here`
		},
		// ── G-10 Song sheet (§8) ──
		sheetLabel: (title: string, artist: string) => `${title}, ${artist}`,
		sub: (artist: string, year: number | undefined, len: string) => [artist, year, len].filter(Boolean).join(' · '),
		when: {
			youdBe: (place: number, min: number) => `You'd be ${ord(place)} · about ${min} min`,
			next: (place: number, min: number) => `Your next turn · ${ord(place)} · about ${min} min`,
			later: 'In your songs · a later round',
			laterRound: 'Goes in your songs, a later round',
			lastCallFits: (n: number) => `Last call: about ${plural(n, 'song', 'songs')} left tonight · you'd be last`,
			lastCallLead: (n: number) => `Last call: about ${plural(n, 'song', 'songs')} left tonight · `,
			lastCallLate: 'might not make it tonight',
			replaces: (title: string) => `Takes the place of ${title}`
		},
		addLabel: 'Add',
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
		cant: {
			title: "This one can't be made tonight",
			body: (kind: 'crate' | 'shelf') =>
				`The box can't make it right now. Here are 3 ready songs from the same ${kind}.`
		},
		cantAdd: "Can't add tonight",
		cantReason: "The box can't make songs right now, and its admin knows. You can still save it for another night.",
		error: "This song didn't load.",
		// ── G-10 Report a lyrics problem (§8) ──
		report: {
			open: 'Report a lyrics problem',
			title: 'Report a lyrics problem',
			sub: (title: string, artist: string) => [title, artist].filter(Boolean).join(' · '),
			intro: "The box's admin fixes lyrics, for every room. Say what's off.",
			group: "What's wrong",
			reason: {
				words: 'The words are wrong',
				timing: 'The words come early or late',
				version: 'Wrong song or version',
				other: 'Something else'
			},
			noteLabel: 'A note for the admin',
			noteOptional: 'if you like',
			notePlaceholder: 'Like: line 2 says hole, not whole',
			noteHelp: 'Up to 140 letters. The admin sees your name with it.',
			send: 'Send to the admin',
			sending: 'Sending…',
			pickFirst: "Pick what's wrong first.",
			failTitle: "Couldn't send",
			failBody: 'Your note is still here. Try again.',
			sentTitle: 'Sent to the admin',
			sentLead: "Thanks. It's on the admin's list.",
			sentPlate: " The box's admin fixes lyrics in the library, so the song is right in every room.",
			sentNote: 'Tonight it plays as it is.',
			done: 'Done'
		}
	},

	// ── C3 · Shelf (G-05 §8 keys the shelf renders) ──
	discover: {
		seeAll: 'See all',
		shelfMore: (title: string) => `More for ${title}`,
		error: "Some ideas didn't load.",
		errorNote: "Search and the host's crates still work.",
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
		status: (n: number, who: string) => `${n} here · ${who} singing`,
		statusIdle: (n: number) => `${n} here · next song soon`,
		whoYou: 'you’re',
		whoOne: (name: string) => `${name} is`,
		whoTwo: (a: string, b: string) => `${a} and ${b} are`,
		lastCallLead: 'Last call:',
		lastCall: (n: number) => ` about ${plural(n, 'song', 'songs')} left`,
		// G-21 swap plate: "Swapping **{title}**. Add a song to put in its place."
		swapPlateLead: 'Swapping ',
		swapPlateEnd: '. Add a song to put in its place.',
		// G-25's turn swap (G-05 `discover.turnSwapPlate`): "**Your turn is waiting.** Pick a ready song …"
		turnSwapPlateLead: 'Your turn is waiting.',
		turnSwapPlateEnd: ' Pick a ready song to sing instead. You keep your spot.',
		lastCallTonight: ' tonight',
		moreCrates: (name: string) => `More crates from ${name}`,
		moreCratesNone: 'More crates',
		playlists: 'Your playlists',
		crateReady: (n: number) => `${n} ready`,
		playlistCount: (n: number) => plural(n, 'song', 'songs'),
		hint: 'Keep songs you love',
		surprise: 'Surprise me',
		surpriseLabel: 'No idea? Surprise me'
	},
	// ── G-11 Surprise me (§8) ──
	surprise: {
		label: 'Surprise me',
		title: 'How about this?',
		meta: (artist: string, year?: number) => (year ? `${artist} · ${year}` : artist),
		add: 'Add',
		another: 'Another',
		added: 'Added · see the line',
		empty: 'Not enough songs for a surprise yet.',
		error: "Couldn't pick one."
	},
	// Server-keyed (D-10): a shelf's `title` and `caption` are `shelf.<id>.title` and `shelf.<id>.caption`.
	shelf: {
		'room-loves': { title: 'The room loves', caption: 'Most sung and cheered' },
		'sung-tonight': { title: 'Sung tonight' },
		'you-sang-last-time': { title: 'You sang last time' },
		'ready-tonight': { title: 'Ready tonight' }
	},
	// ── G-07 See all (§8). The titles are `shelf.<id>.title`; the chips are `chips.filter`. ──
	browse: {
		back: 'Back to Discover',
		search: 'Search',
		sub: {
			'room-loves': 'Most sung and cheered here, tonight and on past nights',
			'sung-tonight': 'Newest first'
		} as Partial<Record<string, string>>,
		noneReady: {
			title: 'None of these are ready now',
			body: 'Songs that need prep take about 2 minutes. Show them all to pick one anyway.',
			action: 'Show all'
		},
		empty: {
			title: 'Nothing here yet',
			body: 'Search also looks online, so try there.',
			search: 'Search for a song',
			back: 'Back to Discover'
		},
		error: "This list didn't load."
	},
	// ── G-09 All crates (§8). The tile caption is `discover.crateReady`, Back is `browse.back`. ──
	crates: {
		title: 'All crates',
		sub: (name: string) => `Hand-picked by ${name} for tonight.`,
		subNone: 'Hand-picked for tonight.',
		featuredSuffix: '· Featured',
		empty: {
			title: 'No crates yet',
			body: 'Nobody has made one yet. Search finds every song.',
			action: 'Search'
		},
		error: "The crates didn't load."
	},

	// ── G-08 Crate (§8); its top row, chips and lines are G-07's `browse` and `chips.filter` ──
	crate: {
		byline: 'made this crate for tonight',
		// No maker known (`CrateSummary.by` absent): owner DL-00-32.
		bylineNone: 'Made for tonight',
		edit: 'Edit crate',
		editLocked: (host: string) => `Edit crate: locked by ${host}. Ask ${host}`,
		// ── H-10 Feature a crate (§8) ──
		feature: {
			title: 'Feature a crate',
			now: (name: string) => `Now: ${name}`,
			none: 'None featured',
			onEveryPhone: 'Featured · on every phone now',
			needs3: 'Needs 3 ready songs',
			ready: (n: number) => `${n} ready`,
			note: 'First on every phone and on the TV.',
			emptyTitle: 'No crates yet',
			emptyBody: 'Start from Duets, Warm-up, Belters or Last call.',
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
			onlineEach: 'about 2 min each',
			cant: "Can't make tonight",
			cantNote: "The box can't make these right now"
		},
		looking: 'Looking…',
		offlineOnline: "Reconnecting… Online search waits until you're back. Songs already here still show above.",
		empty: {
			title: (q: string) => `No match for “${q}”`,
			body: "Check the spelling, or try the artist's name instead. Or pick from one of tonight's crates."
		},
		// ── G-06 Search (§8) ──
		back: 'Back to Discover',
		recent: 'Your recent searches',
		tonight: 'People searched tonight',
		tryCrate: 'Or try a crate:',
		foot: "Not it? Try the artist's name, or ",
		footLink: 'look through the crates',
		footEnd: '.',
		error: "Search didn't load.",
		onlineError: "Can't search online right now. Showing songs here only."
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
		blank: 'Your name',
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
		// E4 · Turns (G-22 to G-28)
		letOthers: 'Let someone go first',
		singSolo: 'Sing it solo',
		leave: 'Leave the line',
		getBackIn: 'Get back in line',
		imReady: "I'm ready",
		notReady: "I'm not ready after all",
		outTitle: "You're out of the line",
		outKept: 'Your songs are kept. Jump back in and you go to the end of the line.',
		// G-24 You're up
		up: {
			label: "You're up",
			title: (name: string) => `You're up, ${name}!`,
			titleDuet: (name: string, mate: string) => `You're up, ${name} and ${mate}!`,
			withMate: (mate: string) => ` · with ${mate}`,
			setNow: (key: string, keyName: string, guide: string) => `Key ${key} (${keyName}) · guide ${guide}`,
			start: 'Start',
			// The number is its own node (bold, tabular), so the sentence comes back in parts around it.
			countdown: (n: number) => ['Starts by itself in ', String(n), n === 1 ? ' second' : ' seconds'] as const,
			waitingConn: 'Waiting for the connection…',
			offlineReason: 'Start comes back when the phone does.',
			partnerTitle: (mate: string) => `${mate} isn't ready.`,
			partnerBody: "Their phone hasn't answered. Sing it solo now, or move your duet later and keep it together.",
			moveLater: 'Move us later'
		},
		// G-24 Singing (End song, Restart and the report reuse room.playback, confirm.endSong and song.report)
		singing: {
			label: 'Singing',
			tag: "You're singing",
			paused: (name: string) => `Paused by ${name}`,
			restartAsk: (title: string) => `Start ${title} again from the top?`,
			keepGoing: 'Keep going',
			onTv: 'On the TV now',
			both: 'Both',
			partPrefix: (name: string) => `${name}: `,
			noLyrics: 'No lyrics for this one. Sing your heart out',
			instrumental: (left: string) => `♪ Instrumental · ${left}`,
			keyGuide: 'Key and guide',
			/** The icon-only way to Search mid-song (#2966), its name never shown. */
			search: 'Search songs'
		},
		// G-26 Sound: key and guide, a sheet over Singing
		sound: {
			title: 'Sound',
			subtitle: 'Key and guide voice',
			label: 'Sound: key and guide',
			key: 'Key',
			keyHint: 'higher or lower than the record',
			guide: 'Guide voice',
			guideHint: 'the singer, quietly underneath',
			remember: (title: string) => `We remember these for ${title} next time you sing it.`,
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
			findAnother: 'Find another song',
			pickNext: 'Pick your next song',
			seeLine: 'See the line'
		},
		// G-22 Waiting (Let someone go first, out of the line and Get back in line are turn.* above)
		waiting: {
			label: 'Your turn',
			// The title is its own bold node, so the line comes back in parts around it.
			yourSong: 'Your song: ',
			with: (name: string) => ` with ${name}`,
			inLine: 'in line',
			eta: (min: number) => [' · about ', String(min), ' min'] as const,
			buzzLine: "We'll buzz you two songs before.",
			beforeYou: 'Before you',
			seeLine: 'See the whole line',
			nowSinging: 'Now singing',
			you: 'YOU',
			pickAnother: 'Pick another song while you wait',
			noneTitle: "You're not in the line yet",
			findSong: 'Find a song',
			backAria: 'Back to Discover'
		},
		// G-23 On deck (I'm ready, Sing it solo, Leave the line and Let someone go first are turn.* above; Key and Guide
		// voice are turn.sound's)
		deck: {
			label: 'On deck',
			eyebrow: 'On deck',
			title: "You're next",
			after: (name: string, title: string) => `After ${name} finishes ${title}`,
			afterDuet: (a: string, b: string, title: string) => `After ${a} and ${b} finish ${title}`,
			about: (min: number) => ` · about ${min} min`,
			asap: 'As soon as the TV is ready',
			together: 'sing it together',
			noPartner: 'No partner yet.',
			noPartnerBody: ' Nobody has claimed your duet.',
			readyTag: (name: string) => `Ready. Waiting for ${name}`,
			readyTagTv: 'Ready. Waiting for the TV',
			waitTurn: 'Wait a turn',
			prepTitle: 'Still getting your song ready',
			prepSingOther: 'Sing another of mine',
			prepGoAfter: 'Go after the next singer'
		},
		// G-25 Song didn't play (the plate's last line is fail.adminTold, the server's own words)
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
		soloNote: 'If nobody says yes, you can still sing it solo.',
		timeout: 'No answer in 2 minutes counts as "not this time".',
		expired: 'That invite ran out.',
		// G-28 Sing together: who to ask, and the invite's answer.
		who: {
			title: 'Sing it with…',
			label: 'Sing it with someone',
			sub: (title: string, artist: string) => (artist ? `${title} · ${artist}` : title),
			group: 'Who with',
			open: 'Open: anyone can join',
			openHint: "Goes on the TV and everyone's Discover",
			send: (name: string) => `Send invite to ${name}`,
			postOpen: 'Post it as open',
			empty: 'Nobody else is here yet'
		},
		invite: {
			title: (name: string) => `${name} wants to sing with you`,
			label: (name: string) => `Duet invite from ${name}`,
			/** `ord` is drawn bold between the two parts. */
			when: (name: string, min: number) =>
				[`${name}'s turn: `, `, in about ${min} min. The TV shows who sings which part.`] as const,
			yes: (name: string) => `Sing it with ${name}`,
			no: 'Not this time',
			noneTitle: 'No invites right now',
			noneBody: 'When someone asks you to sing with them, it shows up here.'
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
			backInLine: "you're back in the line"
		},
		seeLine: 'See the line',
		lineMoved: "Moved. Everyone's phone updates.",
		mineMoved: (title: string, next: string) => `Moved ${title}. Next up: ${next}.`,
		mineRemoved: (title: string) => `Removed ${title}`,
		mineSwapPick: 'Pick a song to swap in',
		mineSwapped: (title: string) => `Swapped in ${title}`,
		mineLater: (n: number) => `Moved back one turn. You're ${ord(n)}.`,
		duetLater: 'Moved your duet back one turn. You keep it together.',
		mineLaterNobody: 'Nobody is behind you yet. You keep your place.',
		mineBack: (n: number) => `Back in the line. You're ${ord(n)}.`,
		playNext: (title: string) => `${title} plays next.`,
		playsAfter: (title: string, name: string) => `${title} plays after ${name}.`,
		removedPerson: (name: string) => `Removed ${name} from the room`,
		paused: 'Paused.',
		playing: 'Playing again.',
		// G-26: `key` is `turn.key.value`.
		keyOnTv: (key: string) => `Key ${key} on the TV now`,
		restarted: (title: string) => `Restarted ${title} from the top.`,
		skipped: (who: string, title: string) => `You skipped ${who}'s ${title}.`,
		skipRule: 'Tonight only the singer can skip their song. Change it in Room settings › Turns.',
		skipRuleAction: 'Turns',
		endNight: 'The TV is playing the finale.',
		lastSong: 'Next song is the last.',
		leftLine: 'You left the line. Your songs are kept.',
		ready: 'Ready. The TV shows it.',
		soloOpen: "You'll sing it solo.",
		kept: 'Kept for next time.',
		partyBack: "The party's back on. The line is kept.",
		restored: "You're back in the room.",
		// H-10
		crateFeatured: (name: string) => `Featured ${name}. On every phone now, and on the TV.`,
		crateStopped: 'Stopped featuring.',
		add: {
			placed: (title: string, n: number, min: number) => `Added ${title}. You're ${ord(n)}, about ${min} min.`,
			prep: (title: string) => `Added. Getting ${title} ready, about 2 min.`,
			held: (title: string) => `Added ${title} · held for now`,
			later: (title: string) => `Added ${title} to your songs.`,
			dup: 'Already in your songs'
		},
		// G-28: a duet asked, answered or claimed. Its "Already in your songs" is `add.dup`.
		duet: {
			inviteSent: (name: string, title: string) => `Invite sent to ${name}. ${title} is in your songs.`,
			inviteIn: (name: string, title: string) => `${name} is in. You're singing ${title} together.`,
			declined: (name: string) => `${name} said not this time.`,
			posted: (me: string, title: string) => `Posted on the TV: ${me} needs a partner for ${title}.`,
			claimed: (name: string) => `${name} claimed your open duet.`,
			yes: (title: string, name: string, n: number) => `You're singing ${title} with ${name}. ${ord(n)} in line.`,
			toldNo: (name: string) => `Told ${name}: not this time.`
		},
		// H-08: the phase prompt, to the one phone asked (D-22).
		phase: {
			soon: (phase: string) => `${phase} in 1 min · changes between songs`,
			notYet: 'Not yet',
			held: (min: number) => `Staying put for ${min} min`,
			switched: (phaseLower: string) => `It's ${phaseLower} now.`
		},
		host: {
			took: "You're the host. Nothing is locked until you choose.",
			expired: (name: string) => `${name} didn't answer. You're still the host.`,
			askedYou: (name: string, what: string) => `${name} asked about ${what}.`,
			asked: (host: string, me: string, what: string) => `Asked ${host}. Their phone shows: ${me} asked about ${what}.`,
			open: (host: string) => `${host}'s phone stayed quiet, so room controls are open again.`,
			youAreNow: (name: string) => `You're the host now. ${name}'s locks stayed; change them on Host controls.`,
			controls: 'Host controls',
			toldNo: (name: string) => `Told ${name}: no thanks. ${name} is still the host.`,
			inviteExpired: (name: string) => `${name}'s host invite expired.`,
			// C-23
			allOn: (me: string) => `Everything is locked. Guests see a lock and “Ask ${me}”.`,
			allOff: 'Lock everything is off. Your single locks are back as they were.',
			inviteSent: (name: string) => `Invite sent to ${name}. You're the host until they accept.`,
			inviteCancelled: (name: string) => `Invite to ${name} cancelled.`,
			accepted: (name: string) => `${name} accepted and is the host now. Your locks stayed.`,
			declined: (name: string) => `${name} said no thanks. You're still the host.`,
			askElse: 'Ask someone else',
			stopped: "You're not the host any more. Room controls are open to everyone."
		},
		check: {
			ready: (name: string) => `${name}: ready`,
			skipped: (name: string) => `Skipped for tonight: ${name.toLowerCase()}.`,
			hiddenMine: "Hidden on your phone. It's still not ready for the room.",
			asked: (who: string, first?: string) => `Asked ${who}. It shows on ${first ? `${first}'s` : 'their'} Admin home.`
		},
		party: { started: "The party's on. The TV shows the join QR." },
		night: { picFailed: "Couldn't save the picture · Try again", picSaved: 'Saved to your photos.' },
		// G-37 §8: after each of the three exits.
		you: {
			left: 'You left the room. Join again any time.',
			loggedOut: 'Logged out on this phone.',
			historyDeleted: 'Your history is deleted.'
		}
	},

	// ── C9 · Confirm (S-06 §8.1): the confirms no screen section holds yet. delpl, rmperson and signout are
	// playlist.delete, line.rmPerson* and you.account.signOutConfirm. ──
	confirm: {
		leave: {
			title: 'Leave the room?',
			body: 'Your songs come out of the line, and the TV stops showing your name. Your playlists stay on this phone.',
			yes: 'Leave the room'
		},
		logout: {
			title: 'Log out on this phone?',
			body: 'This phone forgets you. Your playlists and nights stay with your account, so log in again to get them back.',
			yes: 'Log out'
		},
		delhist: {
			title: 'Delete your history?',
			body: "Your past nights and “You sang last time” are deleted for good. Playlists stay. This can't be undone.",
			yes: 'Delete my history'
		},
		endSong: {
			title: 'End your song early?',
			body: 'The next singer starts. Your cheers so far still count.',
			yes: 'End my song'
		},
		endNight: {
			title: 'End the night for everyone?',
			body: (waiting: number) =>
				`${waiting > 0 ? `${plural(waiting, 'song is', 'songs are')} still waiting. ` : ''}The TV plays the night's highlights and every phone gets its own recap. You can undo for 1 minute.`,
			yes: 'End now',
			alt: 'One more song, then end'
		},
		delCrate: {
			title: (name: string) => `Delete ${name}?`,
			titleGeneric: 'Delete this crate?',
			body: 'Guests stop seeing it on Discover. The songs stay in the library.',
			yes: 'Delete crate'
		},
		rmGuest: {
			body: (name: string) =>
				`${name}'s songs come out of the line and their phone says you took them out. They can join again. The TV says you did it. Undo for 5 seconds.`
		},
		stopHost: {
			title: 'Stop being host?',
			body: 'Every lock lifts and room controls open to everyone again. The TV says so. Undo for 5 seconds.',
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
			emptyTitle: 'Save songs you love for next time',
			emptyBody: 'Open any song and tap Save to playlist, or start a list here.',
			kept: 'Kept with your account, so they last for next time.',
			tonight: 'These last for tonight.',
			offline: "Showing the lists saved on this phone. Changes wait until you're back.",
			keepCta: 'Keep them for next time',
			loadFailed: "Your playlists didn't load"
		},
		page: {
			meta: (count: string) => `${count} · only you see this list`,
			addAll: 'Add all',
			addAllNote: 'They go in one per turn.',
			songs: 'Songs',
			rename: 'Rename',
			delete: 'Delete playlist',
			emptyTitle: 'No songs yet',
			emptyBody: 'Open any song and tap Save to playlist.',
			emptyCta: 'Find a song',
			goneHeading: 'Playlist',
			goneTitle: 'That playlist is gone',
			goneBody: 'It may have been deleted.',
			goneBack: 'Back to Discover',
			loadFailed: "This playlist didn't load"
		},
		row: {
			more: (title: string, artist: string) => `More for ${title}, ${artist}`,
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
			help: 'Up to 24 letters. Only you see it.',
			errTitle: 'Give it a name',
			errBody: "Something you'll recognise later.",
			ideas: 'Ideas',
			ideaChips: ['Go-tos', 'Warm-ups', 'With Priya', 'Big nights'],
			goesIn: 'Goes in first',
			create: 'Create playlist',
			saveName: 'Save name',
			saving: 'Saving…'
		},
		save: {
			title: 'Save to playlist',
			sub: (title: string, artist: string) => `${title} · ${artist}`,
			group: 'Your playlists',
			emptyTitle: 'No playlists yet',
			emptyBody: (title: string) => `Make one and ${title} goes straight in.`,
			note: "Saving keeps a song for later. It doesn't put it in the line.",
			done: 'Done'
		},
		addAll: {
			label: 'Add all to the line',
			title: (name: string) => `Add all of ${name}?`,
			sub: (n: number) => `${n} songs in this playlist`,
			// The summary's rows: [the count's words, in bold; the rest].
			ready: (n: number) => [`${n} ready`, ' to sing now'] as const,
			prep: (n: number) => [`${n} need about 2 min`, ' to get ready'] as const,
			cant: (n: number) => [`${n} can't be made tonight`, ' and will be skipped'] as const,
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
			noneMade: 'Nothing here can be made tonight',
			deleted: (name: string) => `Deleted ${name}`
		}
	},

	// ── E6 · You (G-29 to G-32) ──
	you: {
		home: {
			title: 'You',
			at: (party: string) => `At ${party}`,
			groupRoom: "Tonight's room",
			groupAbout: 'About you',
			groupPhone: 'This phone',
			groupLeave: 'Leave',
			roomSettings: 'Room settings',
			roomNoHost: 'Turns, the TV, phases, people, crates',
			roomYouHost: "You're the host",
			// " · n locked" only when something is (G-29 §8).
			roomOtherHost: (name: string, n: number) => (n ? `${name} is the host · ${n} locked` : `${name} is the host`),
			toFix: (n: number) => `${n} to fix`,
			name: 'Name and colour',
			nameHint: 'Shows on the TV when you sing',
			account: 'Account',
			accountHint: 'Keep your playlists and nights for next time',
			accountTonight: 'Tonight',
			accountKept: 'Kept',
			accountLogin: 'Login set',
			nights: 'Your nights',
			nightsHint: 'Recaps of parties you kept',
			playlists: 'Your playlists',
			playlistsHint: 'Lists of songs you saved',
			bigText: 'Bigger text',
			bigTextHint: 'Every screen at 130%',
			phone: 'Phone settings',
			phoneHint: "Buzz when you're next, motion, lyric size",
			help: 'Help and about',
			helpHint: 'How it works, privacy, credits',
			leave: 'Leave the room',
			leaveHint: 'Your songs come out of the line',
			logout: 'Log out on this phone',
			logoutHint: 'Your account stays; this phone forgets you',
			delhist: 'Delete your history',
			delhistHint: 'Past nights and "You sang last time"',
			noHistory: 'Nothing to delete yet'
		},
		// G-35 Phone settings: this phone's own, never sent to the box.
		phone: {
			title: 'Phone settings',
			groupTurn: 'Your turn',
			buzzLabel: "Buzz when I'm next",
			buzzHint: "A soft buzz two songs before, a strong one when you're next",
			buzzCant: "This phone can't buzz, so we light up the screen instead",
			groupSeeing: 'Seeing',
			bigTextHint: 'Every screen at 130%. Also on You.',
			rmLabel: 'Reduce motion',
			rmHint: 'No flicker, glow pulses or sliding. Colours still change with the night.',
			bigLyrLabel: 'Bigger lyrics on my phone',
			bigLyrHint: "The line you're singing gets much larger",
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
			howHint: 'Three steps',
			how1: ['Pick a song.', ' It goes in your songs.'] as const,
			how2: ['Wait your turn.', ' Turns go round fairly, one song each. We buzz you.'] as const,
			how3: ['Sing.', ' The words are on the TV. Everyone else cheers.'] as const,
			privLabel: 'Privacy',
			privHint: 'What we keep',
			privBody:
				'Your name, colour and songs are only on the box this party plays from, in this room. If you keep your account, your playlists and nights are kept there too. Nothing goes to the internet except online song searches.',
			credLabel: 'Credits',
			credHint: 'Who made what',
			// From the repo's CREDITS.md.
			credits: [
				'shadcn-svelte components, MIT',
				'Lucide icons, ISC (some from Feather, MIT)',
				'svelte-adapter-bun, MIT',
				'Moby Hyphenator word list, public domain',
				'SecLists common passwords, MIT'
			] as const,
			groupAbout: 'About',
			version: 'Version',
			roomCode: 'Room code',
			// AR-38 bans "server" in guest copy; box.adminWho's words instead.
			adminLabel: "The box's admin",
			adminHint: (who: string) => `For ${who}: song makers, library, storage`,
			adminFor: (who: string) => `This is for ${who}`,
			adminBody:
				"It runs the box for every room: song makers, the library, storage, the network and accounts. It needs the admin key. You don't need it to sing.",
			keyQ: "Where's my admin key?",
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
			help: 'Up to 16 letters. The TV and the line update straight away.',
			takenTitle: (name: string) => `${name}'s taken`,
			takenBody: (name: string) => `Someone called ${name} is here tonight. Try another, like ${name} B.`,
			takenLoginTitle: 'That name has a login',
			takenLoginBody: (name: string) => `Someone else logs in with ${name}. Try another name.`,
			colourLabel: 'Your colour',
			colourNote: 'your name always shows with it, so sharing is fine',
			slotTaken: (name: string) => `${name} too`,
			slotAria: (colour: string, name: string) => `${colour}, ${name} has it too`,
			previewNote: "Preview: how you'll show on the TV.",
			previewYou: 'You',
			save: 'Save',
			saving: 'Saving…',
			saved: (name: string) => `Saved. The TV and the line show ${name} now.`
		},
		account: {
			title: 'Account',
			stateTonight: "You're here for tonight only. Playlists and your night go when you leave.",
			stateKept: 'This phone keeps you. Set a password to use another phone.',
			stateLogin: 'You can log in on other phones with your name and password.',
			groupKeep: 'Keep',
			keep: 'Keep me on this phone',
			keepHint: 'Playlists and nights last for next time',
			loginElsewhere: 'Log in on other phones',
			loginElsewhereHint: 'Set a password for your name',
			changePw: 'Change password',
			changePwHint: 'Signs out your other phones',
			pwSet: 'Set',
			signOut: 'Sign out other phones',
			signOutHint: 'This phone stays logged in',
			// The footnote: "Turn on **Keep me on this phone** first, …", the row's own label in bold.
			keepFirst: { before: 'Turn on ', after: ' first, then you can add a password.' },
			signOutConfirm: {
				title: 'Sign out your other phones?',
				body: 'Any other phone logged in as you has to log in again. This phone stays logged in.',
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
			intro: (name: string) => `Pick a password so you can log in as ${name} on another phone.`,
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
			keepHint: 'Save a recap after each party',
			rowMeta: (place: string, n: number, cheers: number) =>
				`${place} · ${plural(n, 'song', 'songs')} · ${cheers} cheers`,
			emptyTitle: 'Your nights show here after a party',
			emptyOn: 'When the night ends, your recap lands here.',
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
			duetThatNight: 'A duet that night',
			loudSub: (who: string, people: number, singers: number, here: number) =>
				`${who} · ${plural(people, 'person', 'people')} cheered · ${singers} singers, ${here} here`,
			singersThatNight: (n: number) => `${n} singers that night`,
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
} as const;
