// "Everyone's up" (proposal 41, PR 1): the `for-room` label. Who may set it (the owner, or the host verified NOW), on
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
import { HostKey, ADMIN_SESSION_MS } from '$lib/server/host-key';
import { readDeviceToken } from '$lib/server/host-check';
import { PeopleRepository } from '$lib/server/people/repository';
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

function harness(entries: QueueEntry[], actorSingerId = 'theo', actorIsHost?: () => boolean) {
	const state = new AuthoritativeState();
	state.hydrate(entries, null);
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media('m1')]]),
		actorSingerId,
		actorIsHost
	};
	return { state, deps };
}

let _op = 0;
const cmd = (op: QueueOp): ClientCommand => ({ clientOpId: `c${++_op}`, op });
const forRoom = (id: string, on: boolean): QueueOp => ({ op: 'for-room', id, on });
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
	expect(validateCommand(cmd(forRoom('a', true)), deps)).toBe('only the singer or the host can change this');
	expect(flagOf(state, 'a')).toBeUndefined();
	// Nor take the room's song back from Theo when Theo marked it.
	const theo = harness([entry('a', 'theo', { forRoom: true })], 'maya');
	expect(validateCommand(cmd(forRoom('a', false)), theo.deps)).toBe('only the singer or the host can change this');
	// Their own song is still theirs.
	expect(validateCommand(cmd(forRoom('b', false)), deps)).toBeNull();
});

test('the host may mark or unmark anyone’s waiting song, but only when the host session verifies NOW', () => {
	let live = true;
	const { state, deps } = harness([entry('a', 'theo')], 'host-phone', () => live);
	expect(handleQueueCommand(cmd(forRoom('a', true)), deps)).not.toBeNull();
	expect(flagOf(state, 'a')).toBe(true);
	live = false; // signed out, or the session lapsed after the socket opened
	expect(validateCommand(cmd(forRoom('a', false)), deps)).toBe('only the singer or the host can change this');
});

test('no `actorIsHost` hook is never the host: a caller that cannot verify cannot grant it', () => {
	const { deps } = harness([entry('a', 'theo')], 'maya');
	expect(deps.actorIsHost).toBeUndefined();
	expect(validateCommand(cmd(forRoom('a', true)), deps)).toBe('only the singer or the host can change this');
});

test('never the playing song', () => {
	const { state, deps } = harness([entry('a', 'theo'), entry('b', 'theo')]);
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(state.playback.currentEntryId).toBe('a');
	expect(validateCommand(cmd(forRoom('a', true)), deps)).toBe('that song is not waiting');
	// Not even the host can flip the one on stage.
	const host = { ...deps, actorSingerId: 'host-phone', actorIsHost: () => true };
	expect(validateCommand(cmd(forRoom('a', false)), host)).toBe('that song is not waiting');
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
	const truthy = { op: 'for-room', id: 'a', on: 'yes' } as unknown as QueueOp;
	expect(validateCommand(cmd(truthy), deps)).toBe('invalid on: yes');
	expect(validateCommand(cmd(forRoom('a', true)), { ...deps, actorSingerId: undefined })).toBe('join the room first');
});

// ---- server-owned through every other door -----------------------------------------------------------------------

test('an add cannot mint the label, and a re-sent add (the optimistic echo) cannot clear it', () => {
	const { state, deps } = harness([]);
	const minted = { ...entry('a', 'theo'), forRoom: true };
	expect(handleQueueCommand(cmd({ op: 'add', entry: minted }), deps)).not.toBeNull();
	expect(flagOf(state, 'a')).toBeUndefined();
	handleQueueCommand(cmd(forRoom('a', true)), deps);
	// An older phone's add carries no `forRoom` at all: the server keeps its own value.
	const { forRoom: _drop, ...echo } = state.entries.find((e) => e.id === 'a')!;
	expect(handleQueueCommand(cmd({ op: 'add', entry: echo as QueueEntry }), deps)).not.toBeNull();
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
				op: 'add',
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
	expect(sent.at(-1)?.op).toEqual({ op: 'for-room', id: 'a', on: true });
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

// ---- the host, verified against the live sessions ----------------------------------------------------------------

test('buildHubDeps: `actorIsHost` checks the socket’s token against the live host sessions on every call', () => {
	const db = migratedDb();
	const hostKey = new HostKey(db, 'a-fixed-host-key-of-plenty-length');
	let now = 1_700_000_000_000;
	const token = hostKey.open(now);
	const app = {
		state: new AuthoritativeState(),
		mediaById: new Map(),
		hostKey,
		now: () => now
	} as unknown as EncoreApp;
	const perFrame = {
		broadcast: () => {},
		actorSingerId: 'host-phone',
		listOnline: () => [],
		listAway: () => [],
		seenOp: () => false,
		hasOp: () => false
	};
	expect(buildHubDeps(app, { ...perFrame, actorHostToken: token }).actorIsHost?.()).toBe(true);
	expect(buildHubDeps(app, { ...perFrame, actorHostToken: 'forged' }).actorIsHost?.()).toBe(false);
	expect(buildHubDeps(app, perFrame).actorIsHost?.()).toBe(false);
	const deps = buildHubDeps(app, { ...perFrame, actorHostToken: token });
	now += ADMIN_SESSION_MS; // the session lapses while the socket stays open
	expect(deps.actorIsHost?.()).toBe(false);
	hostKey.revokeAll();
	expect(buildHubDeps(app, { ...perFrame, actorHostToken: token }).actorIsHost?.()).toBe(false);
});

test('buildHubDeps: a socket from a phone kept by an admin login is the host, as over HTTP (#1730)', () => {
	const db = migratedDb();
	const people = new PeopleRepository(db);
	const now = 1_700_000_000_000;
	const app = {
		state: new AuthoritativeState(),
		mediaById: new Map(),
		hostKey: new HostKey(db, 'a-fixed-host-key-of-plenty-length'),
		people,
		now: () => now
	} as unknown as EncoreApp;
	const perFrame = {
		broadcast: () => {},
		actorSingerId: 'admin-phone',
		listOnline: () => [],
		listAway: () => [],
		seenOp: () => false,
		hasOp: () => false
	};
	const { person, token } = people.create('Dana', '#a796ff', now);
	people.setLogin(person.id, 'dana', '$argon2id$stub', now);
	const asHost = () => buildHubDeps(app, { ...perFrame, actorDeviceToken: token }).actorIsHost?.();
	// A login without the flag is a guest, as any kept phone is.
	expect(asHost()).toBe(false);
	people.setAdmin(person.id, true, now);
	// Checked at each frame: the flag on, then off again, with the same socket.
	expect(asHost()).toBe(true);
	expect(buildHubDeps(app, { ...perFrame, actorDeviceToken: 'planted-token-matching-no-device' }).actorIsHost?.()).toBe(
		false
	);
	people.setAdmin(person.id, false, now);
	expect(asHost()).toBe(false);
});

test('readDeviceToken takes the device cookie from a raw Cookie header, the __Host- one first', () => {
	expect(readDeviceToken(null)).toBeUndefined();
	expect(readDeviceToken('encore_singer=s; encore_device=d1')).toBe('d1');
	expect(readDeviceToken('encore_device=d1; __Host-encore_device=d2')).toBe('d2');
	expect(readDeviceToken('encore_host=h')).toBeUndefined();
});
