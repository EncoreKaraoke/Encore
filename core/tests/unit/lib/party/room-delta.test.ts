import './svelte-module';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { at } from '$test';
import type { Media, PlaybackState, PublicSinger, QueueEntry } from '$lib/contract';
import type { RoomSnapshot } from '$lib/party/types';
import { buildRoomSnapshot, keyChangeOf, type RoomFacts, type Sync } from '$lib/server/realtime/room-snapshot';
import { diffSnapshots, same } from '$lib/server/realtime/room-diff';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { factsFor, nothingSung, WARMUP } from '../../server/realtime/room-facts';

// ENC-API-002 AC3 (D-01): the deltas the server emits, applied by the real client store to the previous snapshot, give
// the next snapshot. A seeded random walk over today's room state: songs made, singers coming and going, turns added,
// moved, sung and removed, the stage changing.

const { PartyStore } = await import('$lib/party/store.svelte');
type Store = InstanceType<typeof PartyStore>;

function rng(seed: number) {
	let s = seed >>> 0;
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0;
		return s / 2 ** 32;
	};
}

const MEDIA: Media[] = Array.from({ length: 8 }, (_, i) => ({
	id: `m${i}`,
	source: 'youtube',
	sourceRef: `r${i}`,
	title: `Song ${i}`,
	artist: `Artist ${i}`,
	durationSec: 180 + i,
	stemStatus: 'queued'
}));
const SINGERS: PublicSinger[] = ['Ana', 'Ben Ode', 'Cy', 'Dee'].map((n, i) => ({
	id: `s${i}`,
	displayName: n,
	slot: 1,
	color: '#e5484d',
	joinedAt: 1_000 + i
}));

const IDLE: PlaybackState = {
	currentEntryId: null,
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null
};

interface World {
	media: Media[];
	entries: QueueEntry[];
	here: string[];
	away: string[];
	playback: PlaybackState;
	seq: number;
}

function step(w: World, r: () => number): void {
	const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
	const queued = w.entries.filter((e) => e.status === 'queued');
	switch (Math.floor(r() * 7)) {
		case 0: {
			const singer = pick(SINGERS).id;
			if (!w.here.includes(singer)) w.here = [...w.here.filter((s) => s !== singer), singer];
			w.away = w.away.filter((s) => s !== singer);
			const id = `e${w.seq++}`;
			w.entries.push({
				id,
				mediaId: pick(w.media).id,
				singerId: singer,
				status: 'queued',
				rotationSeq: w.seq,
				addedAt: 0
			});
			break;
		}
		case 1:
			if (queued.length) w.entries = w.entries.filter((e) => e !== pick(queued));
			break;
		case 2:
			if (queued.length > 1) {
				const a = pick(queued);
				const b = pick(queued);
				[a.rotationSeq, b.rotationSeq] = [b.rotationSeq, a.rotationSeq];
			}
			break;
		case 3: {
			const m = pick(w.media);
			w.media = w.media.map((x) => (x.id === m.id ? { ...x, stemStatus: 'ready', instrumentalRef: `i/${x.id}` } : x));
			break;
		}
		case 4: {
			const cur = w.entries.find((e) => e.id === w.playback.currentEntryId);
			if (cur) cur.status = 'done';
			const next = queued.sort((a, b) => a.rotationSeq - b.rotationSeq)[0];
			if (next) next.status = 'playing';
			w.playback = { ...w.playback, currentEntryId: next?.id ?? null, isPlaying: !!next, positionSec: 0 };
			break;
		}
		case 5: {
			const s = pick(SINGERS).id;
			if (w.here.includes(s)) {
				w.here = w.here.filter((x) => x !== s);
				w.away = [...w.away, s];
			} else w.away = w.away.filter((x) => x !== s);
			break;
		}
		case 6:
			w.playback = { ...w.playback, isPlaying: !w.playback.isPlaying, positionSec: r() * 100 };
			break;
	}
}

function syncOf(w: World): Sync {
	const named = new Set(w.entries.filter((e) => e.status !== 'done').map((e) => e.mediaId));
	return {
		type: 'queue:sync',
		rev: w.seq,
		entries: w.entries.map((e) => ({ ...e })),
		singers: SINGERS,
		media: w.media.filter((m) => named.has(m.id)),
		online: w.here,
		away: w.away
	};
}

/** `people`: how many are here or away, the count tonight's recap starts from (D-17). */
const facts = (viewer: string | undefined, now: number, people = 0): RoomFacts =>
	factsFor({
		roomId: 'r1',
		code: 'ABC123',
		viewer,
		tvStatus: 'ok',
		now,
		cheers: EMPTY_CHEERS,
		started: true,
		canKey: true,
		cap: 20,
		phase: WARMUP,
		recap: nothingSung(people)
	});

/** What the store holds, in the snapshot's own shape and order. The playhead is the TV clock's, not a delta's. */
function held(s: Store): unknown {
	const stage = s.now && { ...s.now, positionSec: 0, positionAt: '' };
	return {
		room: s.room,
		me: s.me,
		people: [...s.people.values()].sort((a, b) => a.singerId.localeCompare(b.singerId)),
		turns: s.lineOrder.map((id) => s.turns.get(id)),
		now: stage,
		songs: [...s.songs.values()].sort((a, b) => a.id.localeCompare(b.id)),
		cheers: s.cheers,
		tv: { status: s.tv, canKey: s.canKey, keyChange: s.keyChange },
		recap: s.recap
	};
}
function expected(snap: RoomSnapshot): unknown {
	return JSON.parse(
		JSON.stringify({
			...snap,
			people: [...snap.people].sort((a, b) => a.singerId.localeCompare(b.singerId)),
			now: snap.now && { ...snap.now, positionSec: 0, positionAt: '' },
			songs: [...snap.songs].sort((a, b) => a.id.localeCompare(b.id))
		})
	);
}

/** The diff's `same` gives the answer of the JSON compare it replaced (#4243). */
const asJson = (a: unknown, b: unknown) =>
	expect(same(a, b), `${JSON.stringify(a)} vs ${JSON.stringify(b)}`).toBe(JSON.stringify(a) === JSON.stringify(b));

describe('applying the deltas to the previous snapshot equals the next snapshot (ENC-API-002 AC3)', () => {
	for (const viewer of ['s0', undefined])
		for (const seed of [1, 7, 42, 2024, 99991])
			test(`seed ${seed}, viewer ${viewer ?? 'a TV'}`, () => {
				const r = rng(seed);
				const w: World = {
					media: MEDIA,
					entries: [],
					here: [],
					away: [],
					playback: IDLE,
					seq: 0
				};
				let prev = buildRoomSnapshot(syncOf(w), w.playback, facts(viewer, 0));
				const store = new PartyStore();
				store.applySnapshot(prev);
				for (let i = 1; i <= 200; i++) {
					step(w, r);
					const people = w.here.length + w.away.length;
					const next = buildRoomSnapshot(syncOf(w), w.playback, facts(viewer, i * 1000, people));
					// #4243: the diff's compare answers as the JSON compare it replaced did, row by row and part by part.
					for (const k of ['songs', 'people', 'turns'] as const)
						for (const a of prev[k]) for (const b of next[k]) asJson(a, b);
					for (const k of Object.keys(next) as (keyof RoomSnapshot)[]) asJson(prev[k], next[k]);
					store.applyDeltas(diffSnapshots(prev, next));
					expect(JSON.parse(JSON.stringify(held(store)))).toEqual(expected(next));
					prev = next;
				}
			});

	test('#4243: the compare is JSON equality: undefined keys left out, undefined array slots null, key order aside', () => {
		const cases: [unknown, unknown][] = [
			[{ a: 1, b: undefined }, { a: 1 }],
			[{ a: null }, {}],
			[{ a: null }, { a: undefined }],
			[
				[1, undefined],
				[1, null]
			],
			[[1], [1, 2]],
			[{ a: [1, { b: 'x' }] }, { a: [1, { b: 'y' }] }],
			[[], {}],
			[{ 0: 'x' }, ['x']],
			[null, undefined],
			[0, false],
			['1', 1],
			[{ a: { b: { c: true } } }, { a: { b: { c: true } } }],
			[undefined, undefined]
		];
		for (const [a, b] of cases) asJson(a, b);
	});

	test('a snapshot that did not change gives no deltas', () => {
		const w = { media: MEDIA, entries: [] as QueueEntry[], here: ['s0'], away: [] };
		const pb = IDLE;
		const a = buildRoomSnapshot(syncOf({ ...w, playback: pb, seq: 0 }), pb, facts('s0', 0));
		const b = buildRoomSnapshot(syncOf({ ...w, playback: pb, seq: 0 }), { ...pb, positionSec: 42 }, facts('s0', 9000));
		expect(diffSnapshots(a, b)).toEqual([]);
	});

	test('#5645: a key the box made plays on a TV that cannot shift, so the phone is sent that key, not 0', () => {
		const inst = 'derived/stems/m0-instrumental.flac';
		const m0: Media = {
			...MEDIA[0]!,
			stemStatus: 'ready',
			instrumentalRef: inst,
			madeKeys: { from: inst, made: [{ key: 2, instrumental: 'derived/stems/m0-j1kp2-instrumental.flac' }] }
		};
		const turn = (id: string, status: QueueEntry['status'], seq: number): QueueEntry =>
			({ id, mediaId: 'm0', singerId: 's0', status, rotationSeq: seq, addedAt: 0, keyShift: 2 }) as QueueEntry;
		const w = { media: [m0], entries: [turn('e1', 'playing', 1), turn('e2', 'queued', 2)], here: ['s0'], away: [] };
		const pb: PlaybackState = { ...IDLE, currentEntryId: 'e1', isPlaying: true, keyShift: 2, bakedKey: 2 };
		const snap = buildRoomSnapshot(syncOf({ ...w, playback: pb, seq: 0 }), pb, { ...facts('s0', 0), canKey: false });
		expect([snap.tv.canKey, snap.now?.canKey, snap.now?.bakedKey]).toEqual([false, false, 2]);
		expect(snap.turns.map((t) => [t.id, t.keyShift, t.madeKey])).toEqual([['e2', 2, 2]]);
		// The original files: no baked key, so a phone on that TV shows 0.
		const flat = buildRoomSnapshot(syncOf({ ...w, playback: IDLE, seq: 0 }), { ...pb, bakedKey: 0 }, facts('s0', 0));
		expect(flat.now?.bakedKey).toBeUndefined();
	});

	test("#5645: the TV's key answer reaches the phone with nobody on stage, and each change of it is one delta", () => {
		const w = { media: MEDIA, entries: [] as QueueEntry[], here: ['s0'], away: [], playback: IDLE, seq: 0 };
		const can = buildRoomSnapshot(syncOf(w), IDLE, facts('s0', 0));
		const cant = buildRoomSnapshot(syncOf(w), IDLE, { ...facts('s0', 0), canKey: false });
		expect([can.now, can.tv.canKey, cant.tv.canKey]).toEqual([null, true, false]);
		const store = new PartyStore();
		store.applySnapshot(cant);
		expect(store.canKey).toBe(false);
		const back = diffSnapshots(cant, can);
		expect(back).toEqual([{ type: 'tv.status', status: 'ok', canKey: true, keyChange: 'live' }]);
		store.applyDeltas(back);
		expect(store.canKey).toBe(true);
		store.applyDeltas(diffSnapshots(can, cant));
		expect(store.canKey).toBe(false);
	});

	test('#5645: the key mode is the TV first, then a worker that makes keys ahead; no info keeps the key on', () => {
		const table: [boolean | undefined, boolean | undefined, ReturnType<typeof keyChangeOf>][] = [
			[undefined, undefined, 'live'],
			[true, false, 'live'],
			[false, true, 'made'],
			[false, undefined, 'made'],
			[false, false, 'off']
		];
		for (const [canKey, canShift, mode] of table)
			expect(keyChangeOf(canKey, canShift), `${canKey} ${canShift}`).toBe(mode);
		const w = { media: MEDIA, entries: [] as QueueEntry[], here: ['s0'], away: [], playback: IDLE, seq: 0 };
		const made = buildRoomSnapshot({ ...syncOf(w), canShift: true }, IDLE, { ...facts('s0', 0), canKey: false });
		const off = buildRoomSnapshot({ ...syncOf(w), canShift: false }, IDLE, { ...facts('s0', 0), canKey: false });
		const store = new PartyStore();
		store.applySnapshot(made);
		expect([store.canKey, store.keyChange]).toEqual([false, 'made']);
		store.applyDeltas(diffSnapshots(made, off));
		expect(store.keyChange).toBe('off');
	});

	test('#5645: a turn whose key came back unmade says so; a made one or one at 0 never does', () => {
		const e = (id: string, keyShift: number) =>
			({
				id,
				singerId: 's0',
				mediaId: MEDIA[0]!.id,
				status: 'queued',
				rotationSeq: Number(id.slice(1)),
				keyShift
			}) as QueueEntry;
		const w = { media: MEDIA, entries: [e('e1', 2), e('e2', 0)], here: ['s0'], away: [], playback: IDLE, seq: 0 };
		const snap = buildRoomSnapshot(syncOf(w), IDLE, { ...facts('s0', 0), keyUnmade: () => true });
		expect(snap.turns.map((t) => [t.id, t.keyUnmade])).toEqual([
			['e1', true],
			['e2', undefined]
		]);
	});

	test('#5645: the song on stage says its key came back unmade only on a TV that can’t shift, off the key heard', () => {
		const e = { id: 'e1', singerId: 's0', mediaId: MEDIA[0]!.id, status: 'playing', rotationSeq: 1 } as QueueEntry;
		const at = (keyShift: number, bakedKey: number, canKey: boolean) => {
			const playback = { ...IDLE, currentEntryId: 'e1', isPlaying: true, keyShift, bakedKey };
			const w = { media: MEDIA, entries: [e], here: ['s0'], away: [], playback, seq: 0 };
			return buildRoomSnapshot(syncOf(w), playback, { ...facts('s0', 0), canKey, keyUnmade: () => true }).now
				?.keyUnmade;
		};
		expect([at(2, 0, false), at(2, 2, false), at(2, 0, true)]).toEqual([true, undefined, undefined]);
	});

	test('#2154: a seek is a playback delta, paused or playing; the playhead playing on is none', () => {
		const jo = JSON.parse(readFileSync(join(at('tests/fixtures/party'), 'jo.json'), 'utf8')).snapshot as RoomSnapshot;
		const now = jo.now;
		if (!now) throw new Error('jo has someone singing');
		const t0 = Date.parse(now.positionAt);
		const stage = (state: 'playing' | 'paused', positionSec: number, dt: number): RoomSnapshot => ({
			...jo,
			now: { ...now, state, positionSec, positionAt: new Date(t0 + dt * 1000).toISOString() }
		});
		expect(diffSnapshots(stage('playing', 10, 0), stage('playing', 19, 9))).toEqual([]);
		expect(diffSnapshots(stage('paused', 10, 0), stage('paused', 10, 9))).toEqual([]);
		for (const [prev, next] of [
			[stage('paused', 0.15, 0), stage('paused', 33.95, 2)],
			[stage('playing', 0.04, 0), stage('playing', 30, 0.2)]
		] as const)
			expect(diffSnapshots(prev, next)).toEqual([{ type: 'playback', now: next.now }]);
		// #3586: a TV that started 0.4 s late is a re-anchor for the phones; 0.25 s off (a report's lag) is none.
		expect(diffSnapshots(stage('playing', 10, 0), stage('playing', 10.6, 1))).toEqual([
			{ type: 'playback', now: stage('playing', 10.6, 1).now }
		]);
		expect(diffSnapshots(stage('playing', 10, 0), stage('playing', 10.75, 1))).toEqual([]);
		// Held, a playhead has no report lag: where the TV really paused is a re-anchor however near.
		expect(diffSnapshots(stage('paused', 10, 0), stage('paused', 10.2, 1))).toEqual([
			{ type: 'playback', now: stage('paused', 10.2, 1).now }
		]);
	});

	test('#4052: a restart at 0 is a playback delta by its headRev; the song playing on at 0 is none', () => {
		const jo = JSON.parse(readFileSync(join(at('tests/fixtures/party'), 'jo.json'), 'utf8')).snapshot as RoomSnapshot;
		const now = jo.now;
		if (!now) throw new Error('jo has someone singing');
		const t0 = Date.parse(now.positionAt);
		const at0 = (dt: number, headRev: number): RoomSnapshot => ({
			...jo,
			now: { ...now, state: 'playing', positionSec: 0, positionAt: new Date(t0 + dt * 1000).toISOString(), headRev }
		});
		expect(diffSnapshots(at0(0, 3), at0(3, 7))).toEqual([{ type: 'playback', now: at0(3, 7).now }]);
		// Another change (a line.add) broadcasts the same playhead later, before the TV's first report.
		expect(diffSnapshots(at0(0, 3), at0(0.44, 3))).toEqual([]);
	});

	test('#2066: a field that goes away (the invitee’s hostInvite, cancelled) reaches the phone as null', () => {
		const w = { media: MEDIA, entries: [] as QueueEntry[], here: ['s0'], away: [] };
		const base = buildRoomSnapshot(syncOf({ ...w, playback: IDLE, seq: 0 }), IDLE, facts('s0', 0));
		const invite = { id: 'i1', from: { singerId: 's1' }, expiresAt: '2026-12-05T22:40:00.000Z' };
		const asked = { ...base, me: { ...base.me!, hostInvite: invite } };
		const store = new PartyStore();
		store.applySnapshot(asked);
		expect(store.me?.hostInvite).toEqual(invite);
		const d = diffSnapshots(asked, base);
		// The wire's `Partial<MeView>` has no null for an optional field; null is how its removal travels.
		expect(d as unknown[]).toEqual([{ type: 'me.patch', patch: { hostInvite: null } }]);
		store.applyDeltas(JSON.parse(JSON.stringify(d)));
		expect(store.me?.hostInvite ?? null).toBeNull();
	});
});
