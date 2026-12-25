// T-03 Singer intro (screens/tv/T-03 §5, §7, §9): what the screen says, from the TV snapshot alone. Pure, so every
// state is unit-tested; `TvApp` draws it as the You're up splash or `IntroColumn` (#6057).
import type { PersonRef, TvSnapshot, TvTurn } from '$lib/contract';
import { t } from '$lib/copy/en-tv';

/** Then chips at most (§3). */
export const THEN_MAX = 3;
/** The room song's chips of people here at most (§3). */
export const ROOM_MAX = 7;

export interface IntroView {
	kind: 'solo' | 'duet' | 'room';
	kicker: string;
	/** §5 Calling (DL-BLD-315, #5161): the singer is being called, so the kicker reads "Calling" and the dots dim. */
	calling: boolean;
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
	/** The room song's people here, newest first, at most 7; the row fits them and counts the rest from `here`. */
	room: PersonRef[];
}

/** #6053: T-03 is the You're up splash for a singer's song that is not the night's last; it shows no room notice. */
export const splashes = (v: IntroView): boolean => v.kind !== 'room' && !v.last && !!v.song;

export function introView(tv: TvSnapshot): IntroView {
	const now = tv.now;
	const first = (id: string | undefined) => (id && tv.people[id]?.firstName) || '';
	const busy = new Set([now?.singer.singerId, now?.partner?.singerId].filter((x): x is string => !!x));
	const kind = now?.forRoom ? 'room' : now?.partner ? 'duet' : 'solo';
	const after = tv.line.turns.filter(
		(x) => x.id !== now?.turnId && !busy.has(x.singer.singerId) && !(x.partner && busy.has(x.partner.singerId))
	);
	const last = tv.room.lastCall && tv.line.turns.length === 0;
	// The 7 newest, newest first (§3, #5003), so the last to fold is the one who just walked in.
	const room = kind === 'room' ? tv.here.newest.slice(0, ROOM_MAX) : [];
	// The room song shows the people here instead (§5); the last song has nothing after it.
	const noThen = last || kind === 'room';
	const calling = kind !== 'room' && now?.calling === true;
	return {
		kind,
		kicker: calling ? t.tv.t03.calling : kind === 'duet' ? t.tv.t03.together : t.tv.t03.nowSinging,
		calling,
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
