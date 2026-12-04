import './svelte-module';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Delta, RoomSnapshot } from '$lib/party/types';
import { at } from '$test';

// ENC-ST-002 (AR-10, AR-11, AR-14): the PartyStore, checked against the FND-004 fixtures at every moment.

const { PartyStore } = await import('$lib/party/store.svelte');
const { watch, flushSync } = await import('./watch.svelte');
type Store = InstanceType<typeof PartyStore>;

const DIR = at('tests/fixtures/party');
const snap = (moment: string): RoomSnapshot => JSON.parse(readFileSync(join(DIR, `${moment}.json`), 'utf8')).snapshot;
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function loaded(moment: string): Store {
	const s = new PartyStore();
	s.applySnapshot(snap(moment));
	return s;
}

/** The deltas a server would send to move a phone from snapshot `a` to snapshot `b`. */
function deltas(a: RoomSnapshot, b: RoomSnapshot): Delta[] {
	const out: Delta[] = [];
	const changed = <T extends object>(x: T, y: T) =>
		Object.fromEntries(
			[...new Set([...Object.keys(x), ...Object.keys(y)])]
				.filter((k) => !same(x[k as keyof T], y[k as keyof T]))
				.map((k) => [k, y[k as keyof T]])
		) as Partial<T>;
	const room = changed(a.room, b.room);
	if (Object.keys(room).length) out.push({ type: 'room.patch', patch: room });
	const me = changed(a.me, b.me);
	if (Object.keys(me).length) out.push({ type: 'me.patch', patch: me });
	const by = <T>(list: T[], id: (x: T) => string) => new Map(list.map((x) => [id(x), x]));
	const people = by(a.people, (p) => p.singerId);
	for (const p of b.people) if (!same(people.get(p.singerId), p)) out.push({ type: 'person.upsert', person: p });
	for (const id of people.keys()) if (!b.people.some((p) => p.singerId === id)) out.push({ type: 'person.remove', id });
	const songs = by(a.songs, (s) => s.id);
	for (const s of b.songs) if (!same(songs.get(s.id), s)) out.push({ type: 'song.upsert', song: s });
	const turns = by(a.turns, (t) => t.id);
	for (const t of b.turns) if (!same(turns.get(t.id), t)) out.push({ type: 'turn.upsert', turn: t });
	for (const id of turns.keys()) if (!b.turns.some((t) => t.id === id)) out.push({ type: 'turn.remove', id });
	const order = b.turns.map((t) => t.id);
	const before = a.turns.map((t) => t.id);
	if (!same(before, order)) out.push({ type: 'line.order', ids: order });
	if (!same(a.now, b.now)) out.push({ type: 'playback', now: b.now });
	if (!same(a.cheers, b.cheers)) out.push({ type: 'cheers', ...b.cheers });
	if (!same(a.tv, b.tv)) out.push({ type: 'tv.status', status: b.tv.status });
	if (!same(a.recap, b.recap)) out.push({ type: 'recap', recap: b.recap });
	return out;
}

/** Everything the store holds. People are keyed rows with no order of their own, so they compare by id. */
function contents(s: Store) {
	return plain({
		room: s.room,
		me: s.me,
		people: [...s.people.values()].sort((x, y) => x.singerId.localeCompare(y.singerId)),
		turns: s.lineOrder.map((id) => s.turns.get(id)),
		lineOrder: s.lineOrder,
		now: s.now,
		cheers: s.cheers,
		tv: s.tv,
		recap: s.recap,
		nextUp: s.nextUp
	});
}

// The night in order on Sam's phone, then the stress moments. Sam isn't in the room at doors or crowd3, so
// no phone of his sees those: they are checked as snapshots only.
const STEPS = [
	['arrive', 'theo'],
	['theo', 'jo'],
	['jo', 'duet'],
	['duet', 'late'],
	['late', 'finale'],
	['theo', 'packed'],
	['theo', 'crowd8'],
	['crowd8', 'crowd13'],
	['crowd13', 'crowd20']
] as const;

describe('applySnapshot', () => {
	test.each(['doors', 'crowd3', ...new Set(STEPS.flat())])('%s: holds exactly what the snapshot says', (moment) => {
		const s = loaded(moment);
		const want = snap(moment);
		expect(plain(s.room)).toEqual(want.room);
		expect(plain(s.me)).toEqual(want.me);
		expect(plain([...s.people.values()])).toEqual(want.people);
		expect(plain([...s.songs.values()])).toEqual(want.songs);
		expect(plain(s.lineOrder.map((id) => s.turns.get(id)))).toEqual(want.turns);
		expect([plain(s.now), plain(s.cheers), s.tv, plain(s.recap)]).toEqual([
			want.now,
			want.cheers,
			want.tv.status,
			want.recap
		]);
	});
});

describe('applyDelta (AR-11)', () => {
	test.each(STEPS)('%s → %s: deltas on the first snapshot equal the next snapshot', (from, to) => {
		const s = loaded(from);
		const ds = deltas(snap(from), snap(to));
		expect(ds.length).toBeGreaterThan(0);
		for (const d of ds) s.applyDelta(d);
		expect(contents(s)).toEqual(contents(loaded(to)));
		// No delta removes a song, so the store keeps the earlier ones; every song the next snapshot has matches.
		for (const song of snap(to).songs) expect(plain(s.songs.get(song.id))).toEqual(song);
	});
});

describe('granular updates (AR-14)', () => {
	test('a turn.upsert changing status updates only that row: no row or array replaced', () => {
		const s = loaded('theo');
		const [first, second] = s.lineOrder;
		const row = s.turns.get(first!)!;
		const other = s.turns.get(second!)!;
		const order = s.lineOrder;
		const status = watch(() => s.turns.get(first!)!.status);
		const song = watch(() => s.turns.get(first!)!.songId);
		const singer = watch(() => s.turns.get(first!)!.singer);
		const otherRow = watch(() => s.turns.get(second!)!.status);
		const line = watch(() => s.lineOrder);

		s.applyDelta({ type: 'turn.upsert', turn: { ...plain(row), status: 'held' } });
		flushSync();

		expect(s.turns.get(first!)).toBe(row);
		expect(row.status).toBe('held');
		expect(s.turns.get(second!)).toBe(other);
		expect(s.lineOrder).toBe(order);
		expect([status.runs, song.runs, singer.runs, otherRow.runs, line.runs]).toEqual([2, 1, 1, 1, 1]);
		for (const w of [status, song, singer, otherRow, line]) w.stop();
	});

	test('a line.order replaces only lineOrder', () => {
		const s = loaded('theo');
		const rows = s.lineOrder.map((id) => s.turns.get(id));
		const reversed = [...s.lineOrder].reverse();
		const line = watch(() => s.lineOrder);
		const statuses = watch(() => [...s.turns.values()].map((t) => t.status));
		const now = watch(() => s.now?.turnId);

		s.applyDelta({ type: 'line.order', ids: reversed });
		flushSync();

		expect(s.lineOrder).toEqual(reversed);
		expect(reversed.map((id) => s.turns.get(id))).toEqual([...rows].reverse());
		reversed.forEach((id, i) => expect(s.turns.get(id)).toBe(rows[rows.length - 1 - i]));
		expect([line.runs, statuses.runs, now.runs]).toEqual([2, 1, 1]);
		for (const w of [line, statuses, now]) w.stop();
	});

	test('a resync snapshot keeps the rows and wakes only what changed', () => {
		const s = loaded('theo');
		const row = s.turns.get(s.lineOrder[0]!)!;
		const songId = watch(() => row.songId);
		s.applySnapshot(snap('theo'));
		flushSync();
		expect(s.turns.get(row.id)).toBe(row);
		expect(songId.runs).toBe(1);
		songId.stop();
	});

	test('nextUp follows the line through the derive.ts rule (R4C-19)', () => {
		const s = loaded('arrive');
		expect(s.nextUp).toEqual({ turnId: 'turn-jo-dancing-queen', again: false });
		s.applyDelta({ type: 'line.order', ids: [...s.lineOrder].reverse() });
		expect(s.nextUp).toEqual({ turnId: 'turn-priya-shallow', again: false });
	});
});
