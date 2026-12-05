// T-03 Singer intro (screens/tv/T-03 §5, §7, §9): what the screen says, from the TV snapshot alone. Pure, so every
// state is unit-tested; T03Intro renders it.
import type { PersonRef, TvSnapshot, TvTurn } from '$lib/contract';
import { t } from '$lib/copy/en-tv';

/** Then chips at most (§3). */
export const THEN_MAX = 3;
/** The room song's chips of people here at most (§3). */
export const ROOM_MAX = 7;

export interface IntroView {
	kind: 'solo' | 'duet' | 'room';
	kicker: string;
	/** The sign's two names; `b` only for a duet. */
	a: string;
	b: string;
	song: { title: string; artist: string } | null;
	/** The night's last song: its plate, and no Then row. */
	last: boolean;
	/** Turns after this one with nobody from the stage in them (R4C-19), at most 3, in line order. */
	then: TvTurn[];
	/** How many more turns than the Then chips show. */
	thenMore: number;
	/** The room song's people here, in join order, at most 7; the row fits them and counts the rest from `here`. */
	room: PersonRef[];
}

export function introView(tv: TvSnapshot): IntroView {
	const now = tv.now;
	const first = (id: string | undefined) => (id && tv.people[id]?.firstName) || '';
	const busy = new Set([now?.singer.singerId, now?.partner?.singerId].filter((x): x is string => !!x));
	const kind = now?.forRoom ? 'room' : now?.partner ? 'duet' : 'solo';
	const after = tv.line.turns.filter(
		(x) => x.id !== now?.turnId && !busy.has(x.singer.singerId) && !(x.partner && busy.has(x.partner.singerId))
	);
	const last = tv.room.lastCall && tv.line.turns.length === 0;
	// Join order, as the prototype draws "Everyone's up!" (#2873). shortcut: the TV holds only the 8 newest, so over 8
	// here these are those 8 in join order, not the room's first 7; send the first joiners if that ever matters.
	const room = kind === 'room' ? [...tv.here.newest].reverse().slice(0, ROOM_MAX) : [];
	// The room song shows the people here instead (§5); the last song has nothing after it.
	const noThen = last || kind === 'room';
	return {
		kind,
		kicker: kind === 'duet' ? t.tv.t03.together : t.tv.t03.nowSinging,
		a: kind === 'room' ? t.tv.t03.roomSign : first(now?.singer.singerId),
		b: kind === 'duet' ? first(now?.partner?.singerId) : '',
		song: now?.song ?? null,
		last,
		then: noThen ? [] : after.slice(0, THEN_MAX),
		thenMore: noThen ? 0 : Math.max(0, after.length - THEN_MAX) + tv.line.more,
		room
	};
}

/** §7: whole seconds left, `ceil((introEndsAt - now) / 1000)`; 0 is "Here we go". */
export const introLeft = (endsAt: number, now: number): number => Math.max(0, Math.ceil((endsAt - now) / 1000));

/** When the count next changes: the next whole second before the end, or the end itself. */
export const nextStep = (endsAt: number, now: number): number => endsAt - (introLeft(endsAt, now) - 1) * 1000;

export const countText = (left: number): string => (left > 0 ? t.tv.t03.startingIn(left) : t.tv.t03.hereWeGo);
