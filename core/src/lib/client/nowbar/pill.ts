// What the mini-player says and offers (rules.md § Mini-player rule, NG-037; 02 C1). Pure, so the table is unit-tested.
// Line 1 is the song playing now; line 2 its singer, then your status. Your own song takes it over only while it plays
// or in the gap between songs (your turn starting, or failed), and only then is it highlighted. The connection, the
// TV and the night not started yet still come first, as before (G-18 §5, #4080, #4513).
import type { MyStatus, NowView } from '$lib/party/types';
import { t } from '$lib/copy';
import { SEP } from '$lib/copy/sep';
import { formatClock } from '$lib/clock';

export interface PillInput {
	/** The song on stage; while offline, the last one the phone knew. */
	now: NowView | null;
	me: MyStatus;
	/** This phone's singer: whether the song on stage is yours, and a duet partner's Pause (DL-OWN-11). */
	meId?: string;
	/** `onHub`: Room settings itself (C-01), whose checks say the count, so the bar's line 2 stays empty (R5-70).
	 *  `onTurn`: Waiting or On deck (/turn's own bar), which show your place, so the bar doesn't (R5-26). */
	room: { started: boolean; toFix: number; onHub?: boolean; onTurn?: boolean };
	paused: boolean;
	connection: 'online' | 'reconnecting' | 'back';
	/** `sound-off`: the room's TV can't play sound until someone presses OK on it (#4513); the bar's caller sets it
	 *  only for the host and the next singer. */
	tv: 'ok' | 'reconnecting' | 'sound-off';
	/** The room's reactions switch; off means no Clap (G-27 §11). Default on. */
	reactions?: boolean;
	/** Get ready replaces Clap on "You're next", except on /turn, which is where it goes (G-18 §5). Default on. */
	getReady?: boolean;
	/** Your next turn's song ("You're next · Purple Rain", "Nice one · Jolene is 6th"). */
	mySong?: string;
	/** Your song just ended and the next one plays: "Nice one" and your next place. */
	justSang?: boolean;
	/** Your turn starts after the song that's playing ("0:12 left · You're up after this"): its seconds left. */
	upAfter?: number;
	/** Your song in its intro: the seconds until it starts by itself (D-37). */
	startsInSec?: number;
}

/** Line 2: the singer, which may be cut with "…", then the status, which never is (NG-056). */
export interface PillLine {
	lead: string;
	status: string;
}

export interface Pill {
	line1: string;
	line2: PillLine;
	/** Its content is your song (rule 5): playing, or the gap with your turn starting or failed. */
	mine: boolean;
	tone: 'offline' | null;
	/** `pause`: your song's Pause, or Play while paused (rule 4). */
	action: 'clap' | 'ready' | 'pause' | null;
	/** The singer's first name, for Clap's name; '' when nobody sings. */
	singer: string;
	/** The pill's whole accessible name (C-NOW-05). */
	aria: string;
	/** Where opening lands (C-DRW-01): the line when you're in it, else the song. */
	opens: 'song' | 'line';
	/** Line 1 names a room song (D-12 `forRoom`, #2982): the line row's People tag follows it. */
	forRoom: boolean;
	/** The pill is #4513's TV sound is off row: the dimmed speaker in the singer's place (no muted one is signed off). */
	soundOff: boolean;
}

const whoSings = (now: NowView): string =>
	now.partner ? t.nowbar.duet(now.singer.firstName, now.partner.firstName) : now.singer.firstName;

export function pill(p: PillInput): Pill {
	const n = t.nowbar;
	const { now, me } = p;
	const inLine = me.kind === 'in-line' || me.kind === 'next';
	const offline = p.connection === 'reconnecting';
	const tvDown = p.tv === 'reconnecting';
	const paused = !!now && p.paused;
	const pre = !p.room.started;
	const soundOff = p.tv === 'sound-off' && !offline && !pre;
	const problem = me.kind === 'next' ? me.problem : undefined;
	const onWait = !!p.room.onTurn && inLine;
	const isMe = !!now && !!p.meId && (now.singer.id === p.meId || now.partner?.id === p.meId);

	// What's on stage: a failed song is nobody's (D-11), unless it's yours in the gap (the table's last row).
	const sung = now && now.state !== 'failed' ? now : null;
	const failedMine = !!now && now.state === 'failed' && isMe && !pre;
	const singing = me.kind === 'singing' && !pre;
	const intro = singing && now?.state === 'intro';
	const mine = !soundOff && (singing || failedMine);
	const title = now ? now.song.title + (paused ? n.paused : '') : '';
	const line1 = soundOff ? n.tvSoundOff : pre ? n.preParty : sung || failedMine ? title : n.nobody;
	const forRoom = !pre && !soundOff && !mine && !!sung?.forRoom;

	// The status: the first that holds wins.
	const place = me.place ?? 0;
	let lead = sung && !mine ? whoSings(sung) : '';
	let status: string;
	if (offline) status = inLine && me.place && !onWait ? t.state.conn.pillPlace(me.place) : '';
	else if (tvDown) [lead, status] = ['', n.tvReconnecting];
	else if (soundOff) [lead, status] = ['', n.pressOk];
	else if (pre) [lead, status] = ['', p.room.onHub ? '' : p.room.toFix ? n.setupToFix(p.room.toFix) : n.readyToStart];
	else if (intro) status = p.startsInSec !== undefined ? n.upStarts(p.startsInSec) : t.turn.up.label;
	else if (singing) status = n.singingLeft(formatClock(me.leftSec ?? 0));
	// "Couldn't play" is only for your song that failed on stage, in the gap; a next song whose stems failed never
	// played, so it says what the line row and the TV say (D-11).
	// shortcut: no client signal yet for "another song plays after yours failed on stage" (the table's failed-over
	// row), so that row reads as the line does; give `pill()` an input for it when the server sends one.
	else if (failedMine) [lead, status] = ['', n.failedKept];
	else if (problem === 'failed') status = n.cantMake;
	else if (onWait) status = '';
	else if (problem === 'held') status = n.held;
	else if (p.justSang && sung) status = n.niceOne(p.mySong ?? '', inLine ? place : undefined);
	else if (p.upAfter !== undefined && sung) status = n.upAfter(formatClock(p.upAfter));
	else if (me.kind === 'next') status = n.nextSong(p.mySong ?? '');
	else if (me.kind === 'in-line' && me.place) status = n.inLine(place, Math.max(0, place - 1));
	else if (me.kind === 'out') status = n.outKept;
	else status = now && sung ? n.notInLine : '';
	const line2: PillLine = { lead: lead && status ? lead + SEP : lead, status };

	const blocked = offline || tvDown || soundOff;
	// Get ready over a song. A next song that can't be made has nothing to get ready for: Clap, as the frame's.
	// Offline it stays (#5348): it only opens On deck, which the phone has.
	const upNext = me.kind === 'next' && !!sung && p.getReady !== false && p.upAfter === undefined;
	const ready = upNext && !problem && !tvDown && !soundOff;
	// Your song's Pause (#5615); offline it doesn't queue, so there is none (AR-23). Not in its intro: Start is Now's.
	const action =
		singing && !intro
			? offline
				? null
				: 'pause'
			: pre || mine
				? null
				: ready
					? 'ready'
					: // G-27 §4 (#5133): no Clap while the song waits for its Start; the server refuses it there.
						!blocked && sung && sung.state !== 'intro' && p.reactions !== false
						? 'clap'
						: null;
	const said = offline ? [t.state.conn.chip, line2.lead + status].filter(Boolean).join(SEP) : line2.lead + status;
	const named = forRoom ? `${line1} (${t.line.menuForRoom})` : line1;
	return {
		line1,
		line2,
		mine,
		tone: offline ? 'offline' : null,
		action,
		singer: sung?.singer.firstName ?? '',
		aria: soundOff ? `${n.tvSoundOff}${n.join} ${n.pressOk}${n.join} ${n.openNow}` : n.pillAria(named, said, n.openNow),
		opens: inLine ? 'line' : 'song',
		forRoom,
		soundOff
	};
}
