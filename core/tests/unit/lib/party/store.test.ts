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
const byId = (x: { id: string }, y: { id: string }) => x.id.localeCompare(y.id);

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
		s.applyDeltas(ds);
		expect(contents(s)).toEqual(contents(loaded(to)));
		// After the batch the store keeps only the songs the line and `now` use (DL-BLD-27), as the snapshot has them.
		const next = snap(to);
		const used = new Set([...next.turns.map((t) => t.songId), ...(next.now ? [next.now.songId] : [])]);
		expect(plain([...s.songs.values()]).sort(byId)).toEqual(next.songs.filter((x) => used.has(x.id)).sort(byId));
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

	test('patchTurn (AR-22): the change and its rollback, then a snapshot, each reach the row’s readers', () => {
		const s = loaded('duet');
		const id = s.nextUp!.turnId;
		const ready = watch(() => s.turns.get(id)!.ready);
		expect(s.turns.get(id)!.ready).toBe(false);

		// I'm ready, shown at once; the server refuses it, so it is put back.
		const rollback = s.patchTurn(id, { ready: true });
		flushSync();
		expect(s.turns.get(id)!.ready).toBe(true);
		rollback();
		flushSync();
		expect(s.turns.get(id)!.ready).toBe(false);

		// Newer room data says ready: On deck's reader sees it (#3258 found it stale after a refused I'm ready).
		const next = snap('duet');
		next.turns = next.turns.map((t) => (t.id === id ? { ...t, ready: true } : t));
		s.applySnapshot(next);
		flushSync();
		expect(s.turns.get(id)!.ready).toBe(true);
		expect(ready.runs).toBe(4);
		ready.stop();
	});

	test('nextUp follows the line through the derive.ts rule (R4C-19)', () => {
		const s = loaded('arrive');
		expect(s.nextUp).toEqual({ turnId: 'turn-jo-dancing-queen', again: false });
		s.applyDelta({ type: 'line.order', ids: [...s.lineOrder].reverse() });
		expect(s.nextUp).toEqual({ turnId: 'turn-priya-shallow', again: false });
	});
});

describe('cached views (DL-BLD-26)', () => {
	test('an unrelated delta returns referentially equal views', () => {
		const s = loaded('theo');
		const [a, b] = s.lineOrder as [string, string];
		const [turnA, turnB, sam, valerie] = [s.turnView(a)!, s.turnView(b)!, s.personView('sam'), s.songView('valerie')];
		s.applyDeltas([
			{ type: 'cheers', people: 3, cheering: ['jo'], recent: [] },
			{ type: 'turn.upsert', turn: { ...plain(s.turns.get(b)!), status: 'held' } }
		]);
		expect(s.turnView(a)).toBe(turnA);
		expect(s.personView('sam')).toBe(sam);
		expect(s.songView('valerie')).toBe(valerie);
		const changed = s.turnView(b)!;
		expect(changed).not.toBe(turnB);
		expect(changed.status).toBe('held');
		expect(changed.song).toBe(turnB.song);
		expect(changed.singer).toBe(turnB.singer);
	});

	test("a person's change renews their view and their turns' views, and nothing else", () => {
		const s = loaded('theo');
		const jo = s.lineOrder.find((id) => s.turns.get(id)!.singer.singerId === 'jo')!;
		const other = s.lineOrder.find((id) => id !== jo)!;
		const [joTurn, otherTurn] = [s.turnView(jo)!, s.turnView(other)!];
		s.applyDelta({ type: 'person.upsert', person: { ...plain(s.people.get('jo')!), away: true } });
		expect(s.turnView(jo)).not.toBe(joTurn);
		expect(s.turnView(jo)!.singer.away).toBe(true);
		expect(s.turnView(other)).toBe(otherTurn);
	});

	test('a reader of a view reruns when its row changes, not on an unrelated delta', () => {
		const s = loaded('theo');
		const [a, b] = s.lineOrder as [string, string];
		const reader = watch(() => s.turnView(a));
		s.applyDelta({ type: 'turn.upsert', turn: { ...plain(s.turns.get(b)!), status: 'held' } });
		flushSync();
		expect(reader.runs).toBe(1);
		s.applyDelta({ type: 'turn.upsert', turn: { ...plain(s.turns.get(a)!), status: 'held' } });
		flushSync();
		expect(reader.runs).toBe(2);
		reader.stop();
	});

	test('the same snapshot again (a reconnect) keeps every view as the same object', () => {
		const s = loaded('theo');
		const views = () => [
			...s.lineOrder.map((id) => s.turnView(id)),
			...[...s.people.keys()].map((id) => s.personView(id)),
			...[...s.songs.keys()].map((id) => s.songView(id))
		];
		const before = views();
		expect(before.every(Boolean)).toBe(true);
		s.applySnapshot(snap('theo'));
		views().forEach((v, i) => expect(v).toBe(before[i]!));
	});

	test('a view of a row that is gone is null', () => {
		const s = loaded('theo');
		const id = s.lineOrder[0]!;
		s.applyDelta({ type: 'turn.remove', id });
		expect(s.turnView(id)).toBeNull();
		expect(s.personView('nobody')).toBeNull();
	});
});

describe('song pruning (DL-BLD-27)', () => {
	const turnOf = (s: Store, id: string) => plain(s.turns.get(id)!);

	test('a removed line entry drops its song; a song another turn still uses stays', () => {
		const s = loaded('theo');
		const [first, second, third] = s.lineOrder as [string, string, string];
		const gone = s.turns.get(first)!.songId;
		const shared = s.turns.get(second)!.songId;
		s.applyDeltas([{ type: 'turn.upsert', turn: { ...turnOf(s, third), songId: shared } }]);
		s.applyDeltas([
			{ type: 'turn.remove', id: first },
			{ type: 'turn.remove', id: second }
		]);
		expect(s.songs.has(gone)).toBe(false);
		expect(s.songs.has(shared)).toBe(true);
	});

	test('the song on stage stays after its turn leaves the line, and goes when the next one starts', () => {
		const s = loaded('arrive');
		const onStage = s.now!.songId;
		const next = turnOf(s, s.lineOrder[0]!);
		s.applyDeltas([
			{ type: 'playback', now: { ...plain(s.now!), turnId: next.id, singer: next.singer, songId: next.songId } },
			{ type: 'turn.remove', id: next.id }
		]);
		expect(s.songs.has(onStage)).toBe(false);
		expect(s.songs.has(next.songId)).toBe(true);
	});

	test('a held shelf keeps its songs until it lets go', () => {
		const s = loaded('theo');
		const id = s.lineOrder[0]!;
		const song = s.turns.get(id)!.songId;
		const release = s.hold([song]);
		s.applyDelta({ type: 'turn.remove', id });
		expect(s.songs.has(song)).toBe(true);
		release();
		expect(s.songs.has(song)).toBe(false);
	});

	test('the song map stays bounded over 3 songs in a row', () => {
		const s = loaded('arrive');
		const sizes: number[] = [];
		for (let i = 0; i < 3; i++) {
			const next = turnOf(s, s.lineOrder[0]!);
			const fresh = { ...plain(s.songs.get(next.songId)!), id: `new-${i}`, title: `New ${i}` };
			const added = { ...next, id: `turn-new-${i}`, songId: fresh.id };
			s.applyDeltas([
				{ type: 'playback', now: { ...plain(s.now!), turnId: next.id, singer: next.singer, songId: next.songId } },
				{ type: 'turn.remove', id: next.id },
				{ type: 'song.upsert', song: fresh },
				{ type: 'turn.upsert', turn: added },
				{ type: 'line.order', ids: [...s.lineOrder.filter((id) => id !== next.id), added.id] }
			]);
			sizes.push(s.songs.size);
			expect(s.songs.size).toBe(new Set([...s.turns.values()].map((t) => t.songId).concat(s.now!.songId)).size);
		}
		expect(Math.max(...sizes)).toBe(Math.min(...sizes));
	});

	test('#2989: the next turn going on stage, through the coalescer, keeps its song for the Now view', async () => {
		const { createCoalescer } = await import('$lib/party/coalesce');
		const s = loaded('arrive');
		const next = turnOf(s, s.lineOrder[0]!);
		// Its turn is the only thing naming the song, as for a song first made tonight.
		expect([...s.turns.values()].filter((t) => t.songId === next.songId)).toHaveLength(1);
		const c = createCoalescer(250, (b) => s.applyDeltas(b));
		// The server's order: the turn leaves the line, then the stage names its song (an immediate delta).
		c.push({ type: 'turn.remove', id: next.id });
		c.push({ type: 'playback', now: { ...plain(s.now!), turnId: next.id, singer: next.singer, songId: next.songId } });
		expect(s.songView(next.songId)?.id).toBe(next.songId);
	});

	test('#3000: a song that fails on stage comes back as a held turn with its song, through the coalescer', async () => {
		const { createCoalescer } = await import('$lib/party/coalesce');
		const s = loaded('arrive');
		const [next, after] = [turnOf(s, s.lineOrder[0]!), turnOf(s, s.lineOrder[1]!)];
		const c = createCoalescer(250, (b) => s.applyDeltas(b));
		const stage = (t: typeof next) => ({ ...plain(s.now!), turnId: t.id, singer: t.singer, songId: t.songId });
		c.push({ type: 'turn.remove', id: next.id });
		c.push({ type: 'playback', now: stage(next) });
		// The server's frame for the failure: the turn back, held for a new pick; the next one on stage.
		c.push({ type: 'turn.upsert', turn: { ...next, status: 'picking' } });
		c.push({ type: 'turn.remove', id: after.id });
		c.push({ type: 'playback', now: stage(after) });
		expect(s.turns.get(next.id)?.status).toBe('picking');
		// What G-25 on `/turn` draws: the held turn and its song.
		expect(s.turnView(next.id)?.song.id).toBe(next.songId);
	});
});
