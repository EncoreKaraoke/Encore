// T-01 Attract (§5, §9): which state the screen is in and what its lines say, from the TV snapshot and the screen's
// own two holds. Pure, so every state and headcount is tested without a page.
import type { TvSnapshot } from '$lib/contract';
import type { PersonRef } from '$lib/contract/roles';
import { t } from '$lib/copy/en-tv';
import { plainName, type NameMark } from '../names';

export type AttractState = 'default' | 'joined' | 'waiting' | 'expired' | 'full';

/** How long "Joined" shows after the newest arrival, and the struck old code after a rotation (T-01 §5). */
export const JOINED_MS = 2_000;
export const EXPIRED_MS = 4_000;

/** The screen's holds: the newcomer while "Joined" shows, the old code while it shows struck. */
export interface AttractHolds {
	newcomer: string | null;
	oldCode: string | null;
}

/** The box starting up wins, then the room full, then a code change, then a newcomer. */
export function attractState(tv: TvSnapshot, holds: AttractHolds): AttractState {
	if (tv.scene === 'waiting') return 'waiting';
	if (tv.room.full) return 'full';
	if (holds.oldCode) return 'expired';
	if (holds.newcomer) return 'joined';
	return 'default';
}

/** The newcomer "Joined" greets: the newest one here when they weren't among the newest before (#5002), so the newest
 *  leaving greets nobody. `before` undefined is the first paint, not an arrival. */
export function arrival(before: readonly string[] | undefined, newest: TvSnapshot['here']['newest']): string | null {
	const id = newest[0]?.singerId;
	return before && id && !before.includes(id) ? id : null;
}

/** The OPEN sign lit, the hero's halo humming: only while the door is open (R4C-04). */
export const lit = (s: AttractState): boolean => s === 'default' || s === 'joined';

/** The live line in the default and joined states (T-01 §5). T-01 never has a song on stage (DL-BLD-152), so it
 *  reads the line, never `now`. A name not in `people` drops its clause: with no singer named the line falls back to
 *  the pick line, and a duet with no partner named reads as a solo. */
export function liveLine(tv: TvSnapshot, mark: NameMark = plainName): string {
	const nameOf = (id: string | undefined) => {
		const name = id && tv.people[id]?.firstName;
		return name ? mark(name) : null;
	};
	const n = tv.here.count;
	if (n === 0) return t.tv.t01.live.none;
	const one = n === 1 ? nameOf(tv.here.newest[0]?.singerId) : null;
	if (one) return t.tv.t01.live.one(one);
	// A duet first in line names both singers: "{a} & {b} sing first" (#5271 nit 3).
	const who = (turn: { singer: PersonRef; partner: PersonRef | null }) => {
		const a = nameOf(turn.singer.singerId);
		const b = turn.partner && nameOf(turn.partner.singerId);
		return a && { who: b ? `${a} ${t.tv.chip.and} ${b}` : a, duet: !!b };
	};
	const first = n > 1 && tv.line.turns[0] && who(tv.line.turns[0]);
	if (first) return t.tv.t01.live.first(n, first.who, first.duet);
	return t.tv.t01.live.pick(n);
}

/** Each state's words: the hero, the address line around the bold address, and the live line. */
export function attractCopy(tv: TvSnapshot, s: AttractState, mark: NameMark = plainName) {
	const copy = attractWords(tv, s, mark);
	// #5273: no address phones can open, so no "go to" line and nothing to scan (the waiting hero); the plate says it
	// can't show a code.
	if (tv.room.address) return copy;
	const hero = copy.hero === t.tv.t01.hero ? t.tv.t01.waiting.hero : copy.hero;
	return { ...copy, hero, address: ['', '', ''] as const };
}

function attractWords(tv: TvSnapshot, s: AttractState, mark: NameMark) {
	const addr = tv.room.address;
	if (s === 'waiting')
		return { hero: t.tv.t01.waiting.hero, address: t.tv.t01.waiting.address(addr), live: t.tv.t01.waiting.live };
	if (s === 'expired')
		return { hero: t.tv.t01.expired.hero, address: t.tv.t01.expired.address(addr), live: t.tv.t01.expired.live };
	if (s === 'full')
		return { hero: t.tv.t01.full.hero, address: t.tv.t01.full.address(addr), live: t.tv.t01.full.live(tv.room.cap) };
	return { hero: t.tv.t01.hero, address: t.tv.t01.address(addr), live: liveLine(tv, mark) };
}
