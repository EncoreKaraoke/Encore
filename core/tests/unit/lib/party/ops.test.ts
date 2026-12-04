import './svelte-module';
import { expect, test } from 'bun:test';
import type { UndoToken } from '$lib/contract';
import type { ServerFrame } from '$lib/contract/socket';
import type { QueuedOp } from '$lib/party/ops';
import { en } from '$lib/copy/en';

// ENC-ST-005 (01 §5.3; AR-21 to AR-24, AR-23c): the ops queue against a scripted sender, a store and a fake storage.

const { PartyStore } = await import('$lib/party/store.svelte');
const { OpQueue, QUEUE_KEY } = await import('$lib/party/ops');

function harness(connection: 'online' | 'reconnecting' = 'online') {
	const store = new PartyStore();
	store.connection = connection;
	store.turns.set('t-mine', { id: 't-mine', mine: true } as never);
	store.turns.set('t-theirs', { id: 't-theirs', mine: false } as never);
	const sent: { t: string; opId: string; op: unknown }[] = [];
	let open = true;
	const client = { send: (f: object) => (open ? (sent.push(f as never), true) : false) };
	const kept = new Map<string, string>();
	const storage = {
		getItem: (k: string) => kept.get(k) ?? null,
		setItem: (k: string, v: string) => void kept.set(k, v)
	};
	const toasts: string[] = [];
	const undos: { message: string; token: UndoToken }[] = [];
	const sink = {
		undo: (message: string, token: UndoToken) => void undos.push({ message, token }),
		fail: (m: string) => void toasts.push(`fail:${m}`),
		saved: (m: string) => void toasts.push(`saved:${m}`)
	};
	let n = 0;
	const q = new OpQueue({ client, store, sink, storage, newId: () => `op-${++n}` });
	const queued = () => JSON.parse(kept.get(QUEUE_KEY) ?? '[]') as QueuedOp[];
	return { store, q, sent, toasts, undos, queued, close: () => (open = false) };
}

const token: UndoToken = {
	id: 'u1',
	kind: 'remove',
	turnId: 't-mine',
	before: { prevId: null, nextId: null },
	epochNowTurnId: null,
	expiresAt: '2026-12-04T21:00:10Z'
};
const ack = (opId: string, undo?: UndoToken): ServerFrame => ({ t: 'ack', opId, rev: 9, ...(undo && { undo }) });
const reject = (opId: string, code: string): ServerFrame => ({ t: 'reject', opId, code }) as ServerFrame;

test('AR-21, AR-22: an op applies at once, is sent with its opId, and its ack shows the Undo toast with the token', () => {
	const h = harness();
	let applied = false;
	const opId = h.q.run(
		{ op: 'line.remove', turnId: 't-mine' },
		{ apply: () => ((applied = true), () => (applied = false)), message: 'Removed Valerie' }
	)!;
	expect(applied).toBe(true);
	expect(h.sent).toEqual([{ t: 'cmd', opId, op: { op: 'line.remove', turnId: 't-mine' } }]);
	expect(h.q.onFrame(ack(opId, token))).toBe(true);
	expect(applied).toBe(true);
	expect(h.undos).toEqual([{ message: 'Removed Valerie', token }]);
	// A frame for an op it never sent is not this queue's.
	expect(h.q.onFrame(ack('elsewhere'))).toBe(false);
});

test('a reject `locked` rolls back and shows the C-24 copy, naming the host', () => {
	const h = harness();
	h.store.room = { host: { by: { singerId: 's-alex' } } } as never;
	h.store.people.set('s-alex', { firstName: 'Alex' } as never);
	let applied = false;
	const opId = h.q.run(
		{ op: 'line.move', turnId: 't-theirs', toIndex: 0 },
		{ apply: () => ((applied = true), () => (applied = false)) }
	);
	h.q.onFrame(reject(opId!, 'locked'));
	expect(applied).toBe(false);
	expect(h.toasts).toEqual([`fail:${en.host.locked.body('Alex')}`]);
});

test('AR-27: any other reject rolls back in the code’s own words, and an unknown code is Couldn’t save', () => {
	const h = harness();
	const a = h.q.run({ op: 'line.play-next', turnId: 't-theirs' })!;
	const b = h.q.run({ op: 'line.play-next', turnId: 't-theirs' })!;
	h.q.onFrame(reject(a, 'stale'));
	h.q.onFrame(reject(b, 'internal'));
	expect(h.toasts).toEqual([`fail:${en.errors.stale}`, `fail:${en.state.couldntSave}`]);
});

test('AR-23: an offline own-song removal is kept on this phone and sent once on reconnect with its original opId', () => {
	const h = harness('reconnecting');
	const opId = h.q.run({ op: 'line.remove', turnId: 't-mine' }, { apply: () => () => {} });
	expect(opId).toBe('op-1');
	expect(h.sent).toEqual([]);
	expect(h.toasts).toEqual([`saved:${en.line.offlineMine}`]);
	expect(h.queued().map((x) => x.opId)).toEqual(['op-1']);

	h.store.connection = 'online';
	h.q.replay();
	expect(h.sent).toEqual([{ t: 'cmd', opId: 'op-1', op: { op: 'line.remove', turnId: 't-mine' } }]);
	h.q.onFrame(ack('op-1'));
	expect(h.queued()).toEqual([]);
	// Once: a second snapshot finds nothing left to send.
	h.q.replay();
	expect(h.sent).toHaveLength(1);
});

test('AR-23: offline, nothing but your own ops queues; a refused replay is dropped, quietly when the turn is gone', () => {
	const h = harness('reconnecting');
	expect(h.q.run({ op: 'line.remove', turnId: 't-theirs' })).toBeNull();
	expect(h.q.run({ op: 'line.move', turnId: 't-mine', toIndex: 0 })).toBeNull();
	expect(h.q.run({ op: 'play.pause' })).toBeNull();
	const add = h.q.run({ op: 'line.add', turnId: 't-new', songId: 'm1' })!;
	const gone = h.q.run({ op: 'line.remove', turnId: 't-mine' })!;
	h.toasts.length = 0;
	h.store.connection = 'online';
	h.q.replay();
	h.q.onFrame(reject(add, 'pick_limit'));
	h.q.onFrame(reject(gone, 'not_found'));
	expect(h.toasts).toEqual([`fail:${en.errors.pick_limit}`]);
	expect(h.queued()).toEqual([]);
});

test('AR-24: Undo sends line.undo with the token; undo_expired comes back as its copy', async () => {
	const h = harness();
	const first = h.q.undo(token);
	expect(h.sent.at(-1)).toEqual({ t: 'cmd', opId: 'op-1', op: { op: 'line.undo', undo: token } });
	h.q.onFrame(ack('op-1'));
	expect(await first).toEqual({ ok: true });
	const late = h.q.undo(token);
	h.q.onFrame(reject('op-2', 'undo_expired'));
	expect(await late).toEqual({ ok: false, why: en.errors.undo_expired });
	// No open socket: it settles at once as Couldn't save, never hangs.
	h.close();
	expect(await h.q.undo(token)).toEqual({ ok: false, why: en.state.couldntSave });
});

test('a send with no open socket rolls back at once', () => {
	const h = harness();
	h.close();
	let applied = false;
	h.q.run({ op: 'line.remove', turnId: 't-mine' }, { apply: () => ((applied = true), () => (applied = false)) });
	expect(applied).toBe(false);
	expect(h.toasts).toEqual([`fail:${en.state.couldntSave}`]);
});

test('AR-23c: a playlist edit offline is kept with its opId and replayed with Idempotency-Key', async () => {
	const h = harness('reconnecting');
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'add', songId: 'm1' });
	expect(h.queued()).toEqual([
		{ kind: 'http', opId: 'op-1', method: 'PUT', path: '/api/me/playlists/p1/items', body: { op: 'add', songId: 'm1' } }
	]);
	const seen: { url: string; key: string | null }[] = [];
	const real = globalThis.fetch;
	globalThis.fetch = (async (url: string, init: RequestInit) => {
		seen.push({ url, key: new Headers(init.headers).get('idempotency-key') });
		return Response.json({ ok: true, data: {} });
	}) as typeof fetch;
	try {
		h.store.connection = 'online';
		h.q.replay();
		await new Promise((r) => setTimeout(r, 0));
	} finally {
		globalThis.fetch = real;
	}
	expect(seen).toEqual([{ url: '/api/me/playlists/p1/items', key: 'op-1' }]);
	expect(h.queued()).toEqual([]);
});
