// What the Now bar pill says and offers (02 C1, DL-BLD-09). Pure, so the precedence is unit-tested.
import type { MyStatus, NowView } from '$lib/party/types';
import { t } from '$lib/copy';
import { SEP } from '$lib/copy/sep';
import { formatClock } from '$lib/clock';

export interface PillInput {
	/** The song on stage; while offline, the last one the phone knew. */
	now: NowView | null;
	me: MyStatus;
	/** This phone's singer, so a duet's partner reads "You + {lead}". */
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
}

/** A line split where the prototype bolds it: `strong` first, then `rest`. */
export interface PillLine {
	strong: string;
	rest: string;
}

export interface Pill {
	line1: string;
	line2: PillLine;
	/** "You're next" over a song: line 1 in the sign face. */
	signLine1: boolean;
	tone: 'offline' | 'next' | null;
	action: 'clap' | 'ready' | null;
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

const split = (s: string): PillLine => {
	const i = s.indexOf(SEP);
	return i < 0 ? { strong: s, rest: '' } : { strong: s.slice(0, i), rest: s.slice(i) };
};
const plain = (s: string): PillLine => ({ strong: '', rest: s });
const text = (l: PillLine) => l.strong + l.rest;

function whoSings(now: NowView, me: MyStatus, meId?: string): string {
	// §11: as the duet's partner, "You + {the lead}" (#4962).
	if (me.kind === 'singing' && now.partner && now.partner.id === meId)
		return t.nowbar.duet(t.singer.you, now.singer.firstName);
	const lead = me.kind === 'singing' ? t.singer.you : now.singer.firstName;
	return now.partner ? t.nowbar.duet(lead, now.partner.firstName) : lead;
}

export function pill(p: PillInput): Pill {
	const n = t.nowbar;
	const { now, me } = p;
	const inLine = me.kind === 'in-line' || me.kind === 'next';
	const offline = p.connection === 'reconnecting';
	const tvDown = p.tv === 'reconnecting';
	const paused = !!now && p.paused;
	// G-18 §5 (prototype F12): before the party nothing plays, and the bar says what setup still needs.
	const pre = !p.room.started;
	// #4513: once the night is on, a TV that can't play sound is the whole pill. Before it, Sound check says so.
	const soundOff = p.tv === 'sound-off' && !offline && !pre;
	const problem = me.kind === 'next' ? me.problem : undefined;
	// R5-26: over Waiting or On deck, which say your place and that you're next, line 2 drops them.
	const onWait = !!p.room.onTurn && inLine;

	// G-18's edge cases: a failed song on stage (D-11) is "Nobody's singing" until the swap plays.
	const sung = now && now.state !== 'failed' ? now : null;
	const who = sung ? whoSings(sung, me, p.meId) : '';
	const song = sung ? sung.song.title + (paused ? n.paused : '') : '';
	// G-18 §5: You're next over a song is line 1, and line 2 whose song it follows; with nobody on, line 2 says it.
	const nextUp = me.kind === 'next' && !problem && !offline && !tvDown && !soundOff && !pre && !onWait;
	const signLine1 = nextUp && !!sung;
	const line1 = soundOff
		? n.tvSoundOff
		: pre
			? n.preParty
			: signLine1
				? n.youreNext
				: sung
					? n.line1(who, song)
					: n.nobody;
	const forRoom = !pre && !soundOff && !signLine1 && !!sung?.forRoom;

	// Line 2: the first that holds wins. Offline > TV reconnecting > Pre-party > Singing > Over Waiting > You're next >
	// In line > the rest.
	let line2: PillLine;
	// #4080: the connection banner, shown with this tone on the same timer, says "Reconnecting…" and "Connected again";
	// the bar only keeps your place.
	if (offline) line2 = plain(inLine && me.place && !onWait ? t.state.conn.pillPlace(me.place) : '');
	else if (tvDown) line2 = split(n.tvReconnecting);
	else if (soundOff) line2 = plain(n.pressOk);
	else if (pre)
		line2 = { strong: p.room.onHub ? '' : p.room.toFix ? n.setupToFix(p.room.toFix) : n.readyToStart, rest: '' };
	else if (me.kind === 'singing') line2 = plain(n.singingLeft(formatClock(me.leftSec ?? 0)));
	else if (onWait) line2 = plain('');
	// No dead ends (D-11, D-12): a next turn whose song can't be made says so, never "You're next".
	else if (problem) line2 = { strong: problem === 'failed' ? n.cantMake : n.held, rest: '' };
	else if (signLine1 && now) line2 = plain(n.afterSong(now.singer.firstName) + (me.ready ? n.readySuffix : ''));
	else if (me.kind === 'next') line2 = { strong: n.youreNext, rest: '' };
	else if (me.kind === 'in-line' && me.place) line2 = split(n.you3rd(me.place, me.etaMin ?? 0));
	else if (me.kind === 'out') line2 = plain(n.outKept);
	else if (now) line2 = plain(n.notInLine);
	// #5195: no "Be first: add a song" under Nobody's singing; the Add buttons on the page say it.
	else line2 = plain('');

	const blocked = offline || tvDown || soundOff;
	const action =
		pre || me.kind === 'singing'
			? null
			: // G-18 §5: Get ready is You're next's over a song; with nobody on, the pill has no action. It stays offline
				// (#5348): it only opens /turn, which the phone has.
				me.kind === 'next' && now && p.getReady !== false
				? problem || tvDown || soundOff
					? null
					: 'ready'
				: !blocked && now && now.state !== 'failed' && p.reactions !== false
					? 'clap'
					: null;
	// The pill's name still says it when focused: the banner is read once, as it shows.
	const status = offline ? [n.reconnecting, text(line2)].filter(Boolean).join(SEP) : text(line2);
	return {
		line1,
		line2,
		signLine1,
		// G-18 §5: next with nobody on stage isn't pink: there's no song to be next after.
		tone: offline ? 'offline' : signLine1 ? 'next' : null,
		action,
		singer: sung?.singer.firstName ?? '',
		aria: soundOff
			? `${n.tvSoundOff}${n.join} ${n.pressOk}${n.join} ${n.openLine}`
			: pre
				? n.pillAriaPre(status)
				: signLine1
					? n.pillAriaNext(status)
					: sung
						? n.pillAria(who, forRoom ? `${song} (${t.line.forRoomAria})` : song, status)
						: n.pillAriaNobody(status),
		opens: inLine ? 'line' : 'song',
		forRoom,
		soundOff
	};
}
