// The deltas that take one `RoomSnapshot` to the next (03 D-01, ENC-API-002). The server emits them from the same
// broadcast point today's events leave from, and applying them to the previous snapshot gives the next one
// (tests/unit/server/realtime/room-diff.test.ts). Relative imports only: server.ts reaches this.

import type { Cheers, Delta, Now, PhoneCheers, PhoneRoom } from '../../contract/state';
import { drifted } from './playhead-jump';

/** Equal as JSON reads them, without building either string: stringifying both sides of every row for every socket
 *  was 14% of core's CPU at 30 guests (#4243). A key holding undefined is a key left out, and an undefined in an array
 *  is null. Key order is no difference, where JSON's was; one builder makes every row, so it never was one. Snapshots
 *  are plain data: no toJSON, no non-finite numbers. */
export function same(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
	if (Array.isArray(a)) {
		if (!Array.isArray(b) || a.length !== b.length) return false;
		for (let i = 0; i < a.length; i++) if (!same(a[i] ?? null, b[i] ?? null)) return false;
		return true;
	}
	if (Array.isArray(b)) return false;
	const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
	let keys = 0;
	for (const k in x) {
		if (x[k] === undefined) continue;
		keys++;
		if (y[k] === undefined || !same(x[k], y[k])) return false;
	}
	for (const k in y) if (y[k] !== undefined) keys--;
	return keys === 0;
}

// The playhead moves between broadcasts without one (the TV clock carries it), so it is no reason for a delta; a seek,
// or the TV falling off where the phones were told it would be, is (`drifted`, #3586).
const stage = (n: Now | null) => n && { ...n, positionSec: 0, positionAt: '' };

function byId<T>(rows: readonly T[], id: (r: T) => string): Map<string, T> {
	return new Map(rows.map((r) => [id(r), r]));
}

/** Rows a reader needs before the rows that name them: songs and people, then turns, then the order and stage. */
export function diffSnapshots(prev: PhoneRoom, next: PhoneRoom): Delta[] {
	const d: Delta[] = [];

	const songsWere = byId(prev.songs, (s) => s.id);
	for (const song of next.songs) if (!same(songsWere.get(song.id), song)) d.push({ type: 'song.upsert', song });

	const peopleWere = byId(prev.people, (p) => p.singerId);
	const peopleNow = byId(next.people, (p) => p.singerId);
	for (const person of next.people)
		if (!same(peopleWere.get(person.singerId), person)) d.push({ type: 'person.upsert', person });
	for (const id of peopleWere.keys()) if (!peopleNow.has(id)) d.push({ type: 'person.remove', id });

	const turnsWere = byId(prev.turns, (t) => t.id);
	const turnsNow = byId(next.turns, (t) => t.id);
	for (const turn of next.turns) if (!same(turnsWere.get(turn.id), turn)) d.push({ type: 'turn.upsert', turn });
	for (const id of turnsWere.keys()) if (!turnsNow.has(id)) d.push({ type: 'turn.remove', id });
	// A stepped-out turn (D-37) keeps its row in `turns` but is not in the line.
	const lineOf = (s: PhoneRoom) => s.turns.filter((t) => !t.out).map((t) => t.id);
	const order = lineOf(next);
	const orderWas = lineOf(prev);
	if (!same(orderWas, order)) d.push({ type: 'line.order', ids: order });

	if (!same(stage(prev.now), stage(next.now)) || drifted(prev.now, next.now))
		d.push({ type: 'playback', now: next.now });
	if (!same(prev.cheers, next.cheers)) d.push({ type: 'cheers', ...next.cheers });
	if (!same(prev.tv, next.tv)) d.push({ type: 'tv.status', ...next.tv });
	if (!same(prev.recap, next.recap)) d.push({ type: 'recap', recap: next.recap });

	const room = changed(prev.room, next.room);
	// The night ending is its own delta, sent at once (D-23); only its clearing (an Undo, the close) is a patch.
	if (room?.ended) {
		d.push({ type: 'room.ended', ...room.ended });
		delete room.ended;
	}
	if (room && Object.keys(room).length) d.push({ type: 'room.patch', patch: room });
	const me = changed(prev.me, next.me);
	if (me) d.push({ type: 'me.patch', patch: me });
	return d;
}

/** The top-level fields that differ, or null. A field that went away (`MeView.hostInvite` once the invite is settled)
 *  goes as null: JSON carries no undefined, and a patch that left it out would keep the old value on the phone. */
function changed<T extends object>(prev: T, next: T): Partial<T> | null {
	const out: Partial<T> = {};
	let any = false;
	for (const k of Object.keys(next) as (keyof T)[])
		if (!same(prev[k], next[k])) {
			out[k] = next[k];
			any = true;
		}
	for (const k of Object.keys(prev) as (keyof T)[])
		if (!(k in next) && prev[k] != null) {
			out[k] = null as T[keyof T];
			any = true;
		}
	return any ? out : null;
}

/** A phone's copy of the cheers (#4308): each burst's `kind` and `at`, and no one's own count (NEW-08); only the TV
 *  (T-04) names who. */
export function phoneCheers(c: PhoneCheers & Pick<Cheers, 'senders'>): PhoneCheers {
	const { senders: _, ...rest } = c;
	return { ...rest, recent: c.recent.map(({ kind, at }) => ({ kind, at })) };
}

/** A room-wide delta as one viewer reads it: `Turn.mine`, and a phone's cheers without who (#4308). */
export function deltasFor(d: readonly Delta[], viewer: string | undefined): Delta[] {
	return d.map((x) => {
		if (x.type === 'cheers') return { type: 'cheers', ...phoneCheers(x) };
		if (x.type !== 'turn.upsert') return x;
		// As the snapshot's `turnRole`: the singer, or the partner of a joined duet (#4855).
		const t = x.turn;
		const mine =
			!!viewer && (t.singer.singerId === viewer || (t.duet?.state === 'joined' && t.partner?.singerId === viewer));
		return x.turn.mine === mine ? x : { ...x, turn: { ...x.turn, mine } };
	});
}
