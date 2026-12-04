// "Everyone's up" (proposal 41, PR 1): the `turn.for-room` label. Who may set it (the owner alone, D-04), on
// what (a waiting song, never the one playing), that it is absolute, that an add can neither mint nor clear it, that it
// survives a reboot, and that it is ONLY a label: the rotation is identical with and without it, under every order.
import { test, expect } from 'bun:test';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { handleQueueCommand, validateCommand, type HubDeps } from '$lib/server/realtime/hub';
import { buildHubDeps, type EncoreApp } from '$lib/server/app';
import { AuthoritativeState } from '$lib/server/state/store';
import { openDb } from '$lib/server/db/index';
import { runMigrations, hydrate } from '$lib/server/db/migrate';
import { migratedDb } from '$lib/server/db/test-db';
import { sqlitePersistence } from '$lib/server/state/persistence';
import { RoomRepository } from '$lib/server/rooms/repository';
import { QueueStore } from '$lib/stores/queue';
import {
	EMPTY_SONG_PROFILE,
	QUEUE_ORDERS,
	type ClientCommand,
	type Media,
	type QueueEntry,
	type QueueOp,
	type QueueOrderId
} from '$lib/contract';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

let _seq = 0;
const entry = (id: string, singerId: string, over: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq: _seq,
	addedAt: ++_seq,
	...over
});

function harness(entries: QueueEntry[], actorSingerId = 'theo') {
	const state = new AuthoritativeState();
	state.hydrate(entries, null);
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media('m1')]]),
		actorSingerId
	};
	return { state, deps };
}

let _op = 0;
const cmd = (op: QueueOp): ClientCommand => ({ clientOpId: `c${++_op}`, op });
const forRoom = (id: string, on: boolean): QueueOp => ({ op: 'turn.for-room', id, on });
const flagOf = (state: AuthoritativeState, id: string) => state.entries.find((e) => e.id === id)?.forRoom;

// ---- who, and on what ------------------------------------------------------------------------------------------

test('the owner marks their waiting song as everyone’s, and takes it back', () => {
	const { state, deps } = harness([entry('a', 'theo')]);
	expect(handleQueueCommand(cmd(forRoom('a', true)), deps)).not.toBeNull();
	expect(flagOf(state, 'a')).toBe(true);
	expect(handleQueueCommand(cmd(forRoom('a', false)), deps)).not.toBeNull();
	expect(flagOf(state, 'a')).toBe(false);
});

test('absolute: a second `on: true` (a resend under a new id) leaves it on rather than toggling it off', () => {
	const { state, deps } = harness([entry('a', 'theo')]);
	handleQueueCommand(cmd(forRoom('a', true)), deps);
	handleQueueCommand(cmd(forRoom('a', true)), deps);
	expect(flagOf(state, 'a')).toBe(true);
});

test('another guest cannot mark or unmark someone else’s song', () => {
	const { state, deps } = harness([entry('a', 'theo'), entry('b', 'maya', { forRoom: true })], 'maya');
	expect(validateCommand(cmd(forRoom('a', true)), deps)).toBe('only the singer can change this entry');
	expect(flagOf(state, 'a')).toBeUndefined();
	// Nor take the room's song back from Theo when Theo marked it.
	const theo = harness([entry('a', 'theo', { forRoom: true })], 'maya');
	expect(validateCommand(cmd(forRoom('a', false)), theo.deps)).toBe('only the singer can change this entry');
	// Their own song is still theirs.
	expect(validateCommand(cmd(forRoom('b', false)), deps)).toBeNull();
});

test('the room’s host gets no extra right: someone else’s song stays theirs (03 D-04, DL-OWN-05)', () => {
	const { deps } = harness([entry('a', 'theo')], 'ana');
	deps.roomGate = () => ({ ok: true });
	expect(validateCommand(cmd(forRoom('a', true)), deps)).toBe('only the singer can change this entry');
});

test('never the playing song', () => {
	const { state, deps } = harness([entry('a', 'theo'), entry('b', 'theo')]);
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(state.playback.currentEntryId).toBe('a');
	expect(validateCommand(cmd(forRoom('a', true)), deps)).toBe('that song is not waiting');
	expect(validateCommand(cmd(forRoom('b', true)), deps)).toBeNull();
});

test('the reducer itself leaves a playing entry alone, so a client cannot predict a flip the hub refuses', () => {
	const { state, deps } = harness([entry('a', 'theo')]);
	handlePlayerCommand({ cmd: 'play' }, deps);
	state.applyQueueOp(forRoom('a', true));
	expect(flagOf(state, 'a')).toBeUndefined();
});

test('shape: unknown entry, a non-boolean `on`, and no joined singer are refused', () => {
	const { deps } = harness([entry('a', 'theo')]);
	expect(validateCommand(cmd(forRoom('ghost', true)), deps)).toBe('unknown entry: ghost');
	const truthy = { op: 'turn.for-room', id: 'a', on: 'yes' } as unknown as QueueOp;
	expect(validateCommand(cmd(truthy), deps)).toBe('invalid on: yes');
	expect(validateCommand(cmd(forRoom('a', true)), { ...deps, actorSingerId: undefined })).toBe('join the room first');
});

// ---- server-owned through every other door -----------------------------------------------------------------------

test('an add cannot mint the label, and a re-sent add (the optimistic echo) cannot clear it', () => {
	const { state, deps } = harness([]);
	const minted = { ...entry('a', 'theo'), forRoom: true };
	expect(handleQueueCommand(cmd({ op: 'line.add', entry: minted }), deps)).not.toBeNull();
	expect(flagOf(state, 'a')).toBeUndefined();
	handleQueueCommand(cmd(forRoom('a', true)), deps);
	// An older phone's add carries no `forRoom` at all: the server keeps its own value.
	const { forRoom: _drop, ...echo } = state.entries.find((e) => e.id === 'a')!;
	expect(handleQueueCommand(cmd({ op: 'line.add', entry: echo as QueueEntry }), deps)).not.toBeNull();
	expect(flagOf(state, 'a')).toBe(true);
});

test('nothing else about the turn changes: singer, slot, key, guide and the spent Not yet stay', () => {
	const { state, deps } = harness([entry('a', 'theo', { keyShift: -2, guideLevel: 0.2, deferred: true })]);
	const before = { ...state.entries[0]! };
	handleQueueCommand(cmd(forRoom('a', true)), deps);
	expect(state.entries[0]).toEqual({ ...before, forRoom: true });
});

test('the label rides the patch, so every phone gets it without a second sync', () => {
	const { deps } = harness([entry('a', 'theo')]);
	const patch = handleQueueCommand(cmd(forRoom('a', true)), deps);
	expect(patch?.patch.entries?.find((e) => e.id === 'a')?.forRoom).toBe(true);
});

test('the label survives a reboot, and a row written before it existed reads as not everyone’s', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	const state = new AuthoritativeState(sqlitePersistence(db, 'room1'));
	state.hydrate([entry('a', 'theo', { forRoom: true }), entry('b', 'maya')], null);
	state.flushNow();
	const rows = hydrate(db, 'room1').entries;
	expect(rows.find((e) => e.id === 'a')?.forRoom).toBe(true);
	expect(rows.find((e) => e.id === 'b')?.forRoom).toBe(false);
});

// ---- only a label -------------------------------------------------------------------------------------------------

/** A night of adds and plays, with every waiting song flipped on and off along the way when `flip` is set. Returns
 *  the order songs came up in and the queue's order after each step. */
function night(order: QueueOrderId, flip: boolean) {
	const state = new AuthoritativeState(undefined, 250, () => ({ order }));
	const base: Omit<HubDeps, 'actorSingerId'> = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media('m1')]]),
		getSettings: () => ({ room: { queueOrder: order } }) as ReturnType<NonNullable<HubDeps['getSettings']>>
	};
	const as = (singer: string): HubDeps => ({ ...base, actorSingerId: singer });
	const orders: string[][] = [];
	const played: string[] = [];
	const snap = () => orders.push(state.entries.filter((e) => e.status === 'queued').map((e) => e.id));
	let t = 0;
	const add = (id: string, singer: string) => {
		handleQueueCommand(
			cmd({
				op: 'line.add',
				entry: { id, mediaId: 'm1', singerId: singer, status: 'queued', rotationSeq: 0, addedAt: ++t }
			}),
			as(singer)
		);
		if (flip) handleQueueCommand(cmd(forRoom(id, true)), as(singer));
		snap();
	};
	for (const [id, singer] of [
		['t1', 'theo'],
		['t2', 'theo'],
		['m1', 'maya'],
		['a1', 'ana'],
		['m2', 'maya'],
		['t3', 'theo'],
		['a2', 'ana']
	] as const)
		add(id, singer);
	if (flip) handleQueueCommand(cmd(forRoom('t2', false)), as('theo'));
	snap();
	handlePlayerCommand({ cmd: 'play' }, as('theo'));
	for (let i = 0; i < 7; i++) {
		const current = state.playback.currentEntryId;
		if (!current) break;
		played.push(current);
		snap();
		handlePlayerCommand({ cmd: 'skip', entryId: current }, as('theo'));
	}
	return { played, orders, flags: state.entries.some((e) => e.forRoom) };
}

for (const { id: order } of QUEUE_ORDERS) {
	test(`rotation under '${order}' is identical with and without the label`, () => {
		const plain = night(order, false);
		const marked = night(order, true);
		expect(plain.flags).toBe(false);
		expect(marked.played.length).toBe(7);
		expect(marked.played).toEqual(plain.played);
		expect(marked.orders).toEqual(plain.orders);
	});
}

// ---- the phone's half ---------------------------------------------------------------------------------------------

test('the store flips the row this frame, sends the absolute op, and rolls back on a refusal', () => {
	const sent: ClientCommand[] = [];
	const store = new QueueStore({ sendCommand: (c) => sent.push(c), singerId: 'theo', mintId: () => `id${++_op}` });
	store.onServerEvent({ type: 'queue:sync', rev: 1, entries: [entry('a', 'theo')], media: [] });
	store.setForRoom('a', true);
	expect(store.entries[0]?.forRoom).toBe(true);
	expect(sent.at(-1)?.op).toEqual({ op: 'turn.for-room', id: 'a', on: true });
	// A label, not a move: nothing is shown as waiting on the server.
	expect(store.pendingKindById.size).toBe(0);
	store.onServerEvent({ type: 'op:reject', clientOpId: sent.at(-1)!.clientOpId, reason: 'that song is not waiting' });
	expect(store.entries[0]?.forRoom).toBeUndefined();
});

test('an older phone ignores the field: an entry carrying it passes through a store that never reads it', () => {
	const store = new QueueStore({ sendCommand: () => {}, singerId: 'maya' });
	store.onServerEvent({ type: 'queue:sync', rev: 1, entries: [entry('a', 'theo', { forRoom: true })], media: [] });
	// Every other op applies over it unchanged, which is all an older build ever does with an unknown field.
	store.moveToIndex('a', 0);
	expect(store.entries[0]).toMatchObject({ id: 'a', singerId: 'theo', forRoom: true });
});

// ---- the room's host and its locks, read on every frame (D-02) ----------------------------------------------------

test('buildHubDeps: `roomGate` reads the room’s stored host on every call, and an admin socket counts for nothing', () => {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(1_700_000_000_000);
	const app = {
		state: new AuthoritativeState(),
		mediaById: new Map(),
		rooms,
		activeRoomId: room.id,
		now: () => 1_700_000_000_000
	} as unknown as EncoreApp;
	const perFrame = {
		broadcast: () => {},
		listOnline: () => [],
		listAway: () => [],
		seenOp: () => false,
		hasOp: () => false
	};
	const as = (actorSingerId: string | undefined) => buildHubDeps(app, { ...perFrame, actorSingerId });
	// No host: every control is everyone's who joined; a socket with no singer is never let in.
	expect(as('maya').roomGate?.('line')).toEqual({ ok: true });
	expect(as(undefined).roomGate?.('line')).toEqual({ ok: false, code: 'not_joined' });
	// Taking host locks nothing; locking `line` keeps the host in and everyone else out, from the same socket's next frame.
	rooms.takeHost(room.id, 'ana', 1_700_000_000_000);
	const maya = as('maya');
	expect(maya.roomGate?.('line')).toEqual({ ok: true });
	rooms.setHostLocks(room.id, ['line']);
	expect(maya.roomGate?.('line')).toMatchObject({ ok: false, code: 'locked', host: { by: { singerId: 'ana' } } });
	expect(maya.roomGate?.('skip')).toEqual({ ok: true });
	expect(as('ana').roomGate?.('line')).toEqual({ ok: true });
	rooms.releaseHost(room.id);
	expect(maya.roomGate?.('line')).toEqual({ ok: true });
});
