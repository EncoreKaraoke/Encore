import './svelte-module';
import { expect, test } from 'bun:test';
import type { UndoToken } from '$lib/contract';
import type { ServerFrame } from '$lib/contract/socket';
import type { QueuedOp } from '$lib/party/op-store';
import { en } from '$lib/copy/en';

// ENC-ST-005 (01 §5.3; AR-21 to AR-24, AR-23c): the ops queue against a scripted sender, a store and a fake storage.

const { PartyStore } = await import('$lib/party/store.svelte');
const { OpQueue } = await import('$lib/party/ops');
const { QUEUE_KEY, DONE_KEY, forgetQueue, forgetRoomOps } = await import('$lib/party/op-store');
const { opWords } = await import('$lib/client/shell/op-words');

test('#5416 (DL-OWN-21): a removal takes the room’s waiting ops and keeps your playlist edits and lists', () => {
	const edit = { kind: 'http', opId: 'op-edit', method: 'PUT', path: '/api/me/playlists/p1/items', owner: 'p-sam' };
	const add = { kind: 'cmd', opId: 'op-add', nightId: 'n1', singerId: 's-sam', op: { op: 'line.add' } };
	const kept = new Map([
		[QUEUE_KEY, JSON.stringify([add, edit])],
		[DONE_KEY, '["op-0"]'],
		['enc.playlists.v1', '{"owner":"p-sam","lists":[]}']
	]);
	forgetRoomOps({
		getItem: (k) => kept.get(k) ?? null,
		setItem: (k, v) => void kept.set(k, v),
		removeItem: (k) => void kept.delete(k)
	});
	expect(JSON.parse(kept.get(QUEUE_KEY)!)).toEqual([edit]);
	expect(kept.has(DONE_KEY)).toBe(false);
	expect(kept.get('enc.playlists.v1')).toBe('{"owner":"p-sam","lists":[]}');
});

test('#4601: Leave, a new join or a removal takes the last singer’s waiting ops off the phone', () => {
	const kept = new Map([
		[QUEUE_KEY, '[{"opId":"op-1"}]'],
		[DONE_KEY, '["op-0"]'],
		['enc-device', '{}']
	]);
	forgetQueue({ removeItem: (k) => void kept.delete(k) });
	expect([...kept.keys()]).toEqual(['enc-device']);
});

test('#4601: an op queued before ops named their singer is dropped unsent, not replayed as whoever is here', async () => {
	const store = new PartyStore();
	store.connection = 'online';
	store.room = { id: 'r1', nightId: 'n1', host: null } as never;
	store.me = { singerId: 's-me' } as never;
	const old = { kind: 'cmd', opId: 'op-old', nightId: 'n1', op: { op: 'line.add', turnId: 't1', songId: 'm1' } };
	const kept = new Map([[QUEUE_KEY, JSON.stringify([old])]]);
	const storage = {
		getItem: (k: string) => kept.get(k) ?? null,
		setItem: (k: string, v: string) => void kept.set(k, v)
	};
	const sent: object[] = [];
	const client = { send: (f: object) => (sent.push(f), true) };
	const q = new OpQueue({ client, store, storage, words: opWords, sink: { undo() {}, fail() {}, saved() {} } });
	await q.replay();
	expect(sent).toEqual([]);
	expect(JSON.parse(kept.get(QUEUE_KEY)!)).toEqual([]);
});

function harness(
	connection: 'online' | 'reconnecting' = 'online',
	setTimeoutFn?: (fn: () => void, ms: number) => unknown
) {
	const store = new PartyStore();
	store.connection = connection;
	store.room = { id: 'r1', nightId: 'n1', host: null } as never;
	store.me = { singerId: 's-me' } as never;
	store.turns.set('t-mine', { id: 't-mine', mine: true } as never);
	store.turns.set('t-theirs', { id: 't-theirs', mine: false } as never);
	const sent: { t: string; opId: string; op: unknown; nightId?: string }[] = [];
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
		saved: (m: string) => void toasts.push(`saved:${m}`),
		offline: () => void toasts.push('offline')
	};
	let n = 0;
	const q = new OpQueue({ client, store, sink, storage, words: opWords, newId: () => `op-${++n}`, setTimeoutFn });
	const queued = () => JSON.parse(kept.get(QUEUE_KEY) ?? '[]') as QueuedOp[];
	return { store, q, sent, toasts, undos, queued, sink, storage, close: () => (open = false) };
}

/** `fetch` answered by `answer` for each call, recording the calls; returns a restore. */
function fakeFetch(answer: (i: number) => Promise<Response>) {
	const seen: { url: string; key: string | null }[] = [];
	const real = globalThis.fetch;
	globalThis.fetch = (async (url: string, init: RequestInit) => {
		seen.push({ url, key: new Headers(init.headers).get('idempotency-key') });
		return answer(seen.length - 1);
	}) as typeof fetch;
	return { seen, restore: () => (globalThis.fetch = real) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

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

test('#4479: the Undo toast gets the op icon and its TV line; neither, and it gets no line', () => {
	const h = harness();
	const lines: unknown[] = [];
	const q = new OpQueue({
		client: { send: () => true },
		store: h.store,
		words: opWords,
		sink: { undo: (_m, _t, o) => void lines.push(o), fail: () => {}, saved: () => {} },
		newId: (() => {
			let n = 0;
			return () => `op-${++n}`;
		})()
	});
	const icon = (() => {}) as never;
	q.run({ op: 'line.remove', turnId: 't-mine' }, { message: 'Removed Kai', icon, tv: 'Sam took Kai out' });
	q.run({ op: 'line.remove', turnId: 't-mine' }, { message: 'Removed Valerie' });
	q.onFrame(ack('op-1', token));
	q.onFrame(ack('op-2', token));
	expect(lines).toEqual([{ icon, tv: 'Sam took Kai out' }, undefined]);
});

test('#4133: `sending` holds from an op sent until its ack or reject, so a phone does not reload over it', () => {
	const h = harness();
	expect(h.q.sending).toBe(false);
	const a = h.q.run({ op: 'line.remove', turnId: 't-mine' }, { apply: () => () => {} })!;
	const b = h.q.run({ op: 'line.remove', turnId: 't-theirs' }, { apply: () => () => {} })!;
	expect(h.q.sending).toBe(true);
	h.q.onFrame(ack(a));
	expect(h.q.sending).toBe(true);
	h.q.onFrame(reject(b, 'not_found'));
	expect(h.q.sending).toBe(false);
});

test('G-24 §6: onSettled hears the ack as true and a refusal as false, once each, and the refusal still toasts', () => {
	const h = harness();
	const heard: boolean[] = [];
	const landed = h.q.run({ op: 'play.resume' }, { onSettled: (ok) => heard.push(ok) })!;
	h.q.onFrame(ack(landed));
	const refused = h.q.run({ op: 'line.let-others-first', turnId: 't-mine' }, { onSettled: (ok) => heard.push(ok) })!;
	h.q.onFrame(reject(refused, 'stale'));
	h.q.onFrame(reject(refused, 'stale'));
	expect(heard).toEqual([true, false]);
	expect(h.toasts.filter((x) => x.startsWith('fail:'))).toHaveLength(1);
});

test('IN-02: refusalCopy null silences only the refusal it names; the op still rolls back and settles', () => {
	const h = harness();
	const heard: boolean[] = [];
	const quiet = {
		refusalCopy: (c: string) => (c === 'stale' ? null : undefined),
		onSettled: (ok: boolean) => heard.push(ok)
	};
	const a = h.q.run({ op: 'play.skip', turnId: 't-maya' }, quiet)!;
	h.q.onFrame(reject(a, 'stale'));
	expect(h.toasts).toEqual([]);
	const b = h.q.run({ op: 'play.skip', turnId: 't-maya' }, quiet)!;
	h.q.onFrame(reject(b, 'locked'));
	expect(heard).toEqual([false, false]);
	expect(h.toasts.filter((x) => x.startsWith('fail:'))).toHaveLength(1);
});

test('refusalCopy: a refusal in the op’s own words; other codes keep their usual words', () => {
	const h = harness();
	const own = { refusalCopy: (c: string) => (c === 'stale' ? 'Tap again' : undefined) };
	h.q.onFrame(reject(h.q.run({ op: 'play.skip', turnId: 't-maya' }, own)!, 'stale'));
	h.q.onFrame(reject(h.q.run({ op: 'play.skip', turnId: 't-maya' }, own)!, 'not_found'));
	const fails = h.toasts.filter((x) => x.startsWith('fail:'));
	expect(fails[0]).toBe('fail:Tap again');
	expect(fails[1]).not.toBe('fail:Tap again');
});

test('G-05 §7: a message function is read on the ack; with no undo token the toast is a plain one', () => {
	const h = harness();
	let place = 0;
	const opId = h.q.run({ op: 'line.add', turnId: 't-new', songId: 'm1' }, { message: () => `You're ${place}` })!;
	// The server's turn.upsert lands before its ack: the sentence names the place it gave.
	place = 3;
	h.q.onFrame(ack(opId));
	expect(h.toasts).toEqual(["saved:You're 3"]);
	expect(h.undos).toEqual([]);
});

test('#4641: a message function that reads empty on the ack shows no toast (a Resume back into the intro)', () => {
	const h = harness();
	let state = 'paused';
	const opId = h.q.run({ op: 'play.resume' }, { message: () => (state === 'intro' ? '' : 'Playing') })!;
	state = 'intro';
	h.q.onFrame(ack(opId));
	expect(h.toasts).toEqual([]);
});

test('G-05 §6: an op with an inverse and no token gets Undo that sends the inverse', () => {
	const h = harness();
	const inverses: { message: string; run: () => void }[] = [];
	const q = new OpQueue({
		client: { send: (f: object) => (h.sent.push(f as never), true) },
		store: h.store,
		words: opWords,
		sink: {
			undo: () => {},
			fail: () => {},
			saved: () => {},
			inverse: (message, run) => inverses.push({ message, run })
		},
		newId: (() => {
			let n = 0;
			return () => `x-${++n}`;
		})()
	});
	const opId = q.run(
		{ op: 'line.add', turnId: 't-new', songId: 'm1' },
		{ message: 'Added Valerie', inverse: { op: 'line.remove', turnId: 't-new' } }
	)!;
	q.onFrame(ack(opId));
	expect(inverses.map((i) => i.message)).toEqual(['Added Valerie']);
	inverses[0]!.run();
	expect(h.sent.at(-1)).toEqual({ t: 'cmd', opId: 'x-2', op: { op: 'line.remove', turnId: 't-new' } });
});

test('S-05 §6 (#5019): the inverse says whether the queue holds it offline; Take a break’s step-in it does not', () => {
	const h = harness();
	const queues: [string, boolean | undefined][] = [];
	let n = 0;
	const q = new OpQueue({
		client: { send: (f: object) => (h.sent.push(f as never), true) },
		store: h.store,
		words: opWords,
		sink: { undo: () => {}, fail: () => {}, saved: () => {}, inverse: (m, _r, _o, qs) => queues.push([m, qs]) },
		newId: () => `x-${++n}`
	});
	const re = q.run(
		{ op: 'line.remove', turnId: 't-a' },
		{ message: 'Removed', inverse: { op: 'line.add', turnId: 't-a', songId: 'm1' } }
	);
	q.onFrame(ack(re!));
	const brk = q.run({ op: 'line.step-out' }, { message: 'You left the line', inverse: { op: 'line.step-in' } });
	q.onFrame(ack(brk!));
	expect(queues).toEqual([
		['Removed', true],
		['You left the line', false]
	]);
});

test('H-05 §6-§7: a playback toast carries the TV line, and its inverse Undo sends nothing once the song changed', () => {
	const h = harness();
	const inverses: { message: string; run: () => void; tv?: string }[] = [];
	let n = 0;
	const q = new OpQueue({
		client: { send: (f: object) => (h.sent.push(f as never), true) },
		store: h.store,
		words: opWords,
		sink: {
			undo: () => {},
			fail: () => {},
			saved: () => {},
			inverse: (message, run, o) => inverses.push({ message, run, tv: o?.tv })
		},
		newId: () => `p-${++n}`
	});
	let onStage = 't-on';
	const opId = q.run(
		{ op: 'play.pause' },
		{ message: 'Paused.', tv: 'Paused by Sam', inverse: { op: 'play.resume' }, inverseWhile: () => onStage === 't-on' }
	)!;
	q.onFrame(ack(opId));
	expect(inverses.map(({ message, tv }) => ({ message, tv }))).toEqual([{ message: 'Paused.', tv: 'Paused by Sam' }]);
	onStage = 't-next';
	inverses[0]!.run();
	expect(h.sent).toHaveLength(1);
	onStage = 't-on';
	inverses[0]!.run();
	expect(h.sent.at(-1)).toEqual({ t: 'cmd', opId: 'p-2', op: { op: 'play.resume' } });
});

test('a reject `locked` rolls back and shows the C-24 copy, naming the host', () => {
	const h = harness();
	h.store.room = { id: 'r1', nightId: 'n1', host: { by: { singerId: 's-alex' } } } as never;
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

test('C-24-AT-08: with a `locked` sink, a refused op rolls back and opens the sheet instead of the toast', () => {
	const h = harness();
	const seen: string[] = [];
	const q = new OpQueue({
		client: { send: () => true },
		store: h.store,
		words: opWords,
		sink: {
			undo: () => {},
			fail: (m) => void seen.push(`fail:${m}`),
			saved: () => {},
			locked: (op) => (seen.push(`locked:${op.op}`), op.op === 'line.move')
		},
		newId: () => 'op-x'
	});
	let applied = false;
	q.run(
		{ op: 'line.move', turnId: 't-theirs', toIndex: 0 },
		{ apply: () => ((applied = true), () => (applied = false)) }
	);
	q.onFrame(reject('op-x', 'locked'));
	expect(applied).toBe(false);
	expect(seen).toEqual(['locked:line.move']);
	// A control the sink can't name falls back to the toast.
	q.run({ op: 'react', turnId: 't-theirs', kind: 'clap' });
	q.onFrame(reject('op-x', 'locked'));
	expect(seen.at(-1)).toStartWith('fail:');
});

test('AR-27: any other reject rolls back in the code’s own words, and an unknown code is Couldn’t save', () => {
	const h = harness();
	const a = h.q.run({ op: 'line.play-next', turnId: 't-theirs' })!;
	const b = h.q.run({ op: 'line.play-next', turnId: 't-theirs' })!;
	h.q.onFrame(reject(a, 'stale'));
	h.q.onFrame(reject(b, 'internal'));
	expect(h.toasts).toEqual([`fail:${en.errors.stale}`, `fail:${en.state.couldntSaveShort}`]);
});

test('#5332: a room op that hits the flood limit says to try again in a moment; the toast promises no button', () => {
	const h = harness();
	const a = h.q.run({ op: 'line.play-next', turnId: 't-theirs' })!;
	h.q.onFrame(reject(a, 'rate_limited'));
	expect(h.toasts).toEqual([`fail:${en.errors.tooManyTaps}`]);
	expect(en.state.couldntSaveShort).not.toContain('Try again');
});

test('#5373 review: a playlist write the server rate-limits keeps the code’s own words, not the socket’s moment', async () => {
	const h = harness();
	const limited = { ok: false, code: 'rate_limited', retryable: true };
	const f = fakeFetch(async () => new Response(JSON.stringify(limited), { status: 429 }));
	try {
		expect(await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'remove', itemId: 'i1' })).toBe(false);
	} finally {
		f.restore();
	}
	expect(h.toasts).toEqual([`fail:${en.errors.rate_limited}`]);
});

test('AR-23: a short drop (deltas, no snapshot) replays on the open; its snapshot then sends nothing twice', async () => {
	const h = harness('reconnecting');
	h.q.run({ op: 'line.add', turnId: 't-new', songId: 'm1' });
	h.store.connection = 'online';
	await h.q.resume();
	expect(h.sent.map((f) => f.opId)).toEqual(['op-1']);
	// The same socket's snapshot finds it already on its way.
	await h.q.replay();
	expect(h.sent).toHaveLength(1);
	// The socket drops before the ack: the next open sends it again, with its own opId.
	await h.q.resume();
	expect(h.sent.map((f) => f.opId)).toEqual(['op-1', 'op-1']);
	h.q.onFrame(ack('op-1'));
	await h.q.resume();
	expect(h.sent).toHaveLength(2);
});

test('a drop before the ack: Start goes again once with its opId, your own Add and Remove are kept, a replay stays queued', async () => {
	const h = harness();
	const settled: boolean[] = [];
	let applied = false;
	h.q.run(
		{ op: 'play.resume' },
		{ apply: () => ((applied = true), () => (applied = false)), onSettled: (ok) => void settled.push(ok) }
	);
	let kept = 0;
	h.q.run({ op: 'line.add', turnId: 't-new', songId: 'm1' }, { apply: () => (kept++, () => kept--) });
	// Your own Remove: its tick takes the turn off this phone at once, before any drop.
	h.q.run(
		{ op: 'line.remove', turnId: 't-mine' },
		{ apply: () => (h.store.turns.delete('t-mine'), kept++, () => kept--) }
	);
	expect(settled).toEqual([]);
	h.store.connection = 'reconnecting';
	h.q.dropped();
	// #5204: its ack may have been lost with the socket, so Start is held, still applied and with no "Couldn't save".
	expect(settled).toEqual([]);
	expect(applied).toBe(true);
	// Your own Add and Remove are kept on the phone with their opIds (AR-23), still applied, never "Couldn't save".
	expect(kept).toBe(2);
	expect(h.toasts).toEqual([`saved:${en.line.offlineMine}`]);
	expect(h.queued().map((x) => x.opId)).toEqual(['op-2', 'op-3']);
	// The next open sends them again with the same opIds, which the server dedupes (D-20): Start first, once.
	h.store.connection = 'online';
	await h.q.resume();
	// One at a time: the Remove goes once the Add is answered.
	expect(h.sent.map((f) => f.opId)).toEqual(['op-1', 'op-2', 'op-3', 'op-1', 'op-2']);
	expect(h.sent[3]).toEqual(h.sent[0]!);
	// Core's first ack, sent again from its memo: Start settles as saved.
	expect(h.q.onFrame(ack('op-1'))).toBe(true);
	expect(settled).toEqual([true]);
	expect(applied).toBe(true);
	h.q.onFrame(ack('op-2'));
	await tick();
	expect(h.sent.map((f) => f.opId)).toEqual(['op-1', 'op-2', 'op-3', 'op-1', 'op-2', 'op-3']);
	expect(h.toasts).toEqual([`saved:${en.line.offlineMine}`]);

	// A queued replay sent before the drop is still kept on the phone: the next open sends it again.
	const r = harness('reconnecting');
	r.q.run({ op: 'line.add', turnId: 't-new', songId: 'm1' });
	r.store.connection = 'online';
	await r.q.resume();
	r.store.connection = 'reconnecting';
	r.q.dropped();
	expect(r.toasts).toEqual([`saved:${en.line.offlineMine}`]);
	expect(r.queued().map((x) => x.opId)).toEqual(['op-1']);
	r.store.connection = 'online';
	await r.q.resume();
	expect(r.sent.map((f) => f.opId)).toEqual(['op-1', 'op-1']);
});

test('#5204: a held op fails only once it is really lost: no open in time, or a second drop after its one resend', async () => {
	const h = harness();
	const timers: { fn: () => void; ms: number }[] = [];
	const settled: boolean[] = [];
	let n = 0;
	const q = new OpQueue({
		client: { send: (f: object) => (h.sent.push(f as never), true) },
		store: h.store,
		words: opWords,
		sink: { undo() {}, fail: (m) => void h.toasts.push(`fail:${m}`), saved() {} },
		newId: () => `op-${++n}`,
		setTimeoutFn: (fn, ms) => void timers.push({ fn, ms })
	});
	const start = () => q.run({ op: 'play.resume' }, { onSettled: (ok) => void settled.push(ok) });
	// No socket comes back within ANSWER_MS: "Couldn't save" then, so no spinner waits for good.
	start();
	q.dropped();
	expect(h.toasts).toEqual([]);
	expect(timers.map((t) => t.ms)).toEqual([10_000]);
	timers.shift()!.fn();
	expect(settled).toEqual([false]);
	expect(h.toasts).toEqual([`fail:${en.state.couldntSaveShort}`]);
	// Resent once on the next open; a drop before that answer too fails it, with no third send.
	start();
	q.dropped();
	await q.resume();
	expect(h.sent.map((f) => f.opId)).toEqual(['op-1', 'op-2', 'op-2']);
	// The held wait is spent: only the resend's own counts.
	timers.shift()!.fn();
	expect(settled).toEqual([false]);
	q.dropped();
	expect(settled).toEqual([false, false]);
	await q.resume();
	expect(h.sent.map((f) => f.opId)).toEqual(['op-1', 'op-2', 'op-2']);
});

test('AR-23: an offline own-song removal is kept on this phone and sent once on reconnect with its original opId', async () => {
	const h = harness('reconnecting');
	const opId = h.q.run({ op: 'line.remove', turnId: 't-mine' }, { apply: () => () => {} });
	expect(opId).toBe('op-1');
	expect(h.sent).toEqual([]);
	expect(h.toasts).toEqual([`saved:${en.line.offlineMine}`]);
	expect(h.queued().map((x) => x.opId)).toEqual(['op-1']);

	h.store.connection = 'online';
	await h.q.replay();
	expect(h.sent).toEqual([{ t: 'cmd', opId: 'op-1', op: { op: 'line.remove', turnId: 't-mine' }, nightId: 'n1' }]);
	h.q.onFrame(ack('op-1'));
	expect(h.queued()).toEqual([]);
	// Once: a second snapshot finds nothing left to send.
	await h.q.replay();
	expect(h.sent).toHaveLength(1);
});

test('AR-23: offline, nothing but your own ops queues; a refused replay is dropped, quietly when the turn is gone', async () => {
	const h = harness('reconnecting');
	expect(h.q.run({ op: 'line.remove', turnId: 't-theirs' })).toBeNull();
	expect(h.q.run({ op: 'line.move', turnId: 't-mine', toIndex: 0 })).toBeNull();
	expect(h.q.run({ op: 'play.pause' })).toBeNull();
	// #5348: each refusal says why, as its dimmed control would.
	expect(h.toasts).toEqual(['offline', 'offline', 'offline']);
	const add = h.q.run({ op: 'line.add', turnId: 't-new', songId: 'm1' })!;
	const gone = h.q.run({ op: 'line.remove', turnId: 't-mine' })!;
	h.toasts.length = 0;
	h.store.connection = 'online';
	await h.q.replay();
	h.q.onFrame(reject(add, 'pick_limit'));
	h.q.onFrame(reject(gone, 'not_found'));
	expect(h.toasts).toEqual([`fail:${en.errors.pick_limit}`]);
	expect(h.queued()).toEqual([]);
});

test('AR-23: a replayed removal the socket answers stale (the turn is gone) is dropped quietly; a live one still says why', async () => {
	const h = harness('reconnecting');
	const gone = h.q.run({ op: 'line.remove', turnId: 't-mine' })!;
	h.toasts.length = 0;
	h.store.connection = 'online';
	await h.q.replay();
	h.q.onFrame(reject(gone, 'stale'));
	expect(h.toasts).toEqual([]);
	expect(h.queued()).toEqual([]);
	const live = h.q.run({ op: 'line.remove', turnId: 't-mine' })!;
	h.q.onFrame(reject(live, 'stale'));
	expect(h.toasts).toHaveLength(1);
});

test('AR-24: Undo sends line.undo with the token; undo_expired is the reason alone, anything else rejects', async () => {
	const h = harness();
	const first = h.q.undo(token);
	expect(h.sent.at(-1)).toEqual({ t: 'cmd', opId: 'op-1', op: { op: 'line.undo', undo: token } });
	h.q.onFrame(ack('op-1'));
	expect(await first).toEqual({ ok: true });
	// C9 renders "Too late to undo: {why}.", so `why` is the reason only.
	const late = h.q.undo(token);
	h.q.onFrame(reject('op-2', 'undo_expired'));
	expect(await late).toEqual({ ok: false, why: en.toast.why.songChanged });
	expect(en.toast.tooLate(en.toast.why.songChanged)).toBe('Too late to undo: the song has changed.');
	// Any other refusal, or no open socket, rejects at once (the toast's failed state), never hangs.
	const refused = h.q.undo(token);
	h.q.onFrame(reject('op-3', 'internal'));
	await expect(refused).rejects.toThrow('internal');
	// #4985: a lock is C-24's sheet, so it resolves for the sender to open it, never the toast's Couldn't save.
	const locked = h.q.undo(token);
	h.q.onFrame(reject('op-4', 'locked'));
	expect(await locked).toEqual({ ok: false, locked: true });
	h.close();
	await expect(h.q.undo(token)).rejects.toThrow();
});

test("#5150: an Undo is this phone moving the line, so the On deck bump it causes isn't told back", async () => {
	const h = harness();
	expect(h.q.lineOpAt).toBe(0);
	const done = h.q.undo(token);
	expect(Date.now() - h.q.lineOpAt).toBeLessThan(1_000);
	h.q.onFrame(ack('op-1'));
	await done;
});

test("#4743: past the singer's cap, an add and an Undo both say the cap's one line", async () => {
	const h = harness();
	const capped = (opId: string) =>
		({ t: 'reject', opId, code: 'bad_request', detail: { reason: 'over-limit' } }) as ServerFrame;
	const add = h.q.run({ op: 'line.add', turnId: 't-new', songId: 's1' })!;
	h.toasts.length = 0;
	h.q.onFrame(capped(add));
	expect(h.toasts).toEqual([`fail:${en.errors.overLimit}`]);
	// A plain bad_request keeps its usual words.
	const other = h.q.run({ op: 'line.add', turnId: 't-other', songId: 's1' })!;
	h.toasts.length = 0;
	h.q.onFrame(reject(other, 'bad_request'));
	expect(h.toasts).not.toEqual([`fail:${en.errors.overLimit}`]);
	const undo = h.q.undo(token);
	h.q.onFrame(capped(h.sent.at(-1)!.opId));
	expect(await undo).toEqual({ ok: false, line: en.errors.overLimit });
});

test('a send with no open socket rolls back at once; your own op is kept for the replay instead (AR-23)', () => {
	const h = harness();
	h.close();
	let applied = false;
	h.q.run({ op: 'line.remove', turnId: 't-theirs' }, { apply: () => ((applied = true), () => (applied = false)) });
	expect(applied).toBe(false);
	expect(h.toasts).toEqual([`fail:${en.state.couldntSaveShort}`]);
	const mine = h.q.run({ op: 'line.remove', turnId: 't-mine' }, { apply: () => ((applied = true), () => {}) })!;
	expect(applied).toBe(true);
	expect(h.queued().map((q) => q.opId)).toEqual([mine]);
	expect(h.toasts.at(-1)).toBe(`saved:${en.line.offlineMine}`);
});

test('your own live Add behind a queue no pass is running for starts one, and goes out in order', async () => {
	const h = twoQueuedAdds(); // online, both Adds still queued, no pass yet
	const live = h.q.run({ op: 'line.add', turnId: 't-c', songId: 'third' })!;
	await tick();
	expect(h.sentIds()).toEqual(['op-1']);
	h.q.onFrame(ack('op-1'));
	await tick();
	h.q.onFrame(ack('op-2'));
	await tick();
	expect(h.sentIds()).toEqual(['op-1', 'op-2', live]);
	h.q.onFrame(ack(live));
	expect(h.queued()).toEqual([]);
});

test('your own live Add waits behind a replay the flood guard holds, and still toasts as a tap', async () => {
	const h = twoQueuedAdds();
	const toasts: string[] = [];
	await h.q.replay();
	h.q.onFrame(reject('op-1', 'rate_limited'));
	let applied = false;
	const live = h.q.run(
		{ op: 'line.add', turnId: 't-c', songId: 'third' },
		{
			apply: () => ((applied = true), () => (applied = false)),
			message: 'Added',
			onSettled: (ok) => toasts.push(`${ok}`)
		}
	)!;
	expect(applied).toBe(true);
	expect(h.sentIds()).toEqual(['op-1']); // not sent past the held first Add
	h.timers.shift()!.fn();
	await tick();
	h.q.onFrame(ack('op-1'));
	await tick();
	h.q.onFrame(ack('op-2'));
	await tick();
	expect(h.sentIds()).toEqual(['op-1', 'op-1', 'op-2', live]);
	h.q.onFrame(reject(live, 'not_found'));
	expect(applied).toBe(false);
	expect(toasts).toEqual(['false']);
	// Not dropped quietly as a replay's would be: the tap hears it failed.
	expect(h.toasts).toEqual([`fail:${en.state.couldntSaveShort}`]);
	expect(h.queued()).toEqual([]);
});

test("#5292: `waiting` reads a path's own kept edits in order, for the page to show them", async () => {
	const h = harness('reconnecting');
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'remove', itemId: 'i1' });
	await h.q.write('PUT', '/api/me/playlists/p2/items', { op: 'remove', itemId: 'i9' });
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'move', itemId: 'i2', toIndex: 0 });
	expect(h.q.waiting('/api/me/playlists/p1/items')).toEqual([
		{ op: 'remove', itemId: 'i1' },
		{ op: 'move', itemId: 'i2', toIndex: 0 }
	]);
	// Someone else on the phone now: not theirs.
	h.store.me = { singerId: 's-next' } as never;
	expect(h.q.waiting('/api/me/playlists/p1/items')).toEqual([]);
});

test('AR-23c: a playlist edit offline is kept with its opId and replayed with Idempotency-Key', async () => {
	const h = harness('reconnecting');
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'add', songId: 'm1' });
	expect(h.queued()).toEqual([
		{
			kind: 'http',
			opId: 'op-1',
			nightId: '',
			singerId: '',
			method: 'PUT',
			path: '/api/me/playlists/p1/items',
			body: { op: 'add', songId: 'm1' },
			owner: 's-me'
		}
	]);
	const f = fakeFetch(async () => Response.json({ ok: true, data: {} }));
	try {
		h.store.connection = 'online';
		await h.q.replay();
	} finally {
		f.restore();
	}
	expect(f.seen).toEqual([{ url: '/api/me/playlists/p1/items', key: 'op-1' }]);
	expect(h.queued()).toEqual([]);
});

test("#5315 review: a replayed playlist edit the flood guard refuses (429) stays queued, with no Couldn't save", async () => {
	// #5611: the 429's retry is held here, not left on a real 200 ms timer that refetches after the fake is restored.
	const retries: number[] = [];
	const h = harness('reconnecting', (_fn, ms) => retries.push(ms));
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'remove', itemId: 'i1' });
	h.store.connection = 'online';
	const f = fakeFetch(async () =>
		Response.json({ ok: false, code: 'rate_limited', message: 'slow down', retryable: true }, { status: 429 })
	);
	try {
		await h.q.replay();
	} finally {
		f.restore();
	}
	expect(f.seen).toHaveLength(1);
	expect(retries).toEqual([200]);
	expect(h.queued().map((q) => q.opId)).toEqual(['op-1']);
	// Only the offline save's own word: no Couldn't save.
	expect(h.toasts).toEqual([`saved:${en.line.offlineMine}`]);
});

test('#5315: a playlist edit outlives the night and still replays; a line op of that night does not', async () => {
	const h = harness('reconnecting');
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'remove', itemId: 'i1' });
	h.q.run({ op: 'line.add', turnId: 't-a', songId: 'm1' });
	expect(h.queued().map((q) => q.kind)).toEqual(['http', 'cmd']);
	// The night ends and a new one starts before the phone is back.
	h.store.room = { id: 'r1', nightId: 'n2', host: null } as never;
	h.store.connection = 'online';
	const f = fakeFetch(async () => Response.json({ ok: true, data: { items: [] } }));
	try {
		await h.q.replay();
	} finally {
		f.restore();
	}
	expect(f.seen.map((s) => s.key)).toEqual(['op-1']);
	// The last night's Add is dropped, never sent into the new one.
	expect(h.sent).toEqual([]);
	expect(h.queued()).toEqual([]);
});

test('#5315: offline before any snapshot, a playlist edit is kept for its owner and sent on the first pass', async () => {
	const h = harness('reconnecting');
	h.store.room = null as never;
	h.store.me = null as never;
	// Who this phone last was, as `phoneOwner` reads it offline.
	let owner: string | null = 'p-sam';
	const q = new OpQueue({
		client: { send: () => true },
		store: h.store,
		words: opWords,
		sink: h.sink,
		storage: h.storage,
		owner: () => owner
	});
	expect(await q.write('PUT', '/api/me/playlists/p1/items', { op: 'remove', itemId: 'i1' })).toBe(true);
	expect(q.waiting('/api/me/playlists/p1/items')).toEqual([{ op: 'remove', itemId: 'i1' }]);
	// Someone else on the phone: neither shown nor sent, and dropped once they are known.
	owner = 'p-bo';
	expect(q.waiting('/api/me/playlists/p1/items')).toEqual([]);
	owner = 'p-sam';
	h.store.connection = 'online';
	const f = fakeFetch(async () => Response.json({ ok: true, data: { items: [] } }));
	try {
		await q.replay();
	} finally {
		f.restore();
	}
	expect(f.seen.map((s) => s.url)).toEqual(['/api/me/playlists/p1/items']);
	// No owner at all: nothing to keep it for.
	owner = null;
	h.store.connection = 'reconnecting';
	expect(await q.write('PUT', '/api/me/playlists/p1/items', { op: 'remove', itemId: 'i2' })).toBe(false);
});

test("#5315: another owner's kept playlist edit is never sent, and goes once this phone's owner is known", async () => {
	const h = harness('reconnecting');
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'remove', itemId: 'i1' });
	h.store.me = { singerId: 's-next' } as never;
	h.store.connection = 'online';
	const f = fakeFetch(async () => Response.json({ ok: true, data: { items: [] } }));
	try {
		await h.q.replay();
	} finally {
		f.restore();
	}
	expect(f.seen).toEqual([]);
	expect(h.queued()).toEqual([]);
});

test('#5315: `adopt` carries kept playlist writes over once, each with its own opId', async () => {
	const h = harness('reconnecting');
	const w = {
		opId: 'old-1',
		owner: 's-me',
		method: 'PUT' as const,
		path: '/api/me/playlists/p1/items',
		body: { op: 'remove', itemId: 'i1' }
	};
	h.q.adopt([w]);
	h.q.adopt([w]);
	expect(h.queued().map((q) => q.opId)).toEqual(['old-1']);
	h.store.connection = 'online';
	const f = fakeFetch(async () => Response.json({ ok: true, data: { items: [] } }));
	try {
		await h.q.replay();
	} finally {
		f.restore();
	}
	expect(f.seen).toEqual([{ url: '/api/me/playlists/p1/items', key: 'old-1' }]);
});

test('AR-23c: a network failure on replay keeps the edit for the next snapshot; a real refusal drops it', async () => {
	const h = harness('reconnecting');
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'add', songId: 'm1' });
	h.toasts.length = 0;
	h.store.connection = 'online';
	const down = fakeFetch(async () => {
		throw new TypeError('Failed to fetch');
	});
	try {
		await h.q.replay();
	} finally {
		down.restore();
	}
	expect(h.queued().map((x) => x.opId)).toEqual(['op-1']);
	expect(h.toasts).toEqual([]);
	const gone = fakeFetch(async () =>
		Response.json({ ok: false, code: 'not_found', retryable: false }, { status: 404 })
	);
	try {
		await h.q.replay();
	} finally {
		gone.restore();
	}
	expect(gone.seen.map((s) => s.key)).toEqual(['op-1']);
	expect(h.queued()).toEqual([]);
	expect(h.toasts).toEqual([`fail:${en.state.couldntSaveShort}`]);
});

test('#5277: a replayed Add answered duplicate has landed: dropped with no word; a duplicate Undo still reads', async () => {
	const h = harness('reconnecting');
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'add', songId: 'm1' });
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'undo', undo: 'tok' });
	h.toasts.length = 0;
	h.store.connection = 'online';
	const dup = fakeFetch(async () => Response.json({ ok: false, code: 'duplicate', retryable: false }, { status: 409 }));
	try {
		await h.q.replay();
	} finally {
		dup.restore();
	}
	expect(dup.seen.map((s) => s.key)).toEqual(['op-1', 'op-2']);
	expect(h.queued()).toEqual([]);
	// Only the Undo's refusal is a word: its item could not go back.
	expect(h.toasts).toEqual([`fail:${en.state.couldntSaveShort}`]);
});

test('AR-23c: two queued edits and two snapshots go out once each, one at a time, in order', async () => {
	const h = harness('reconnecting');
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'add', songId: 'm1' });
	await h.q.write('PATCH', '/api/me/playlists/p1', { name: 'Late night' });
	h.store.connection = 'online';
	const replies: ((r: Response) => void)[] = [];
	const f = fakeFetch(() => new Promise<Response>((r) => replies.push(r)));
	try {
		const pass = h.q.replay();
		// A resync's snapshot during the pass starts no second one.
		void h.q.replay();
		await tick();
		expect(f.seen.map((s) => s.key)).toEqual(['op-1']);
		replies[0]!(Response.json({ ok: true, data: {} }));
		await tick();
		expect(f.seen.map((s) => s.key)).toEqual(['op-1', 'op-2']);
		replies[1]!(Response.json({ ok: true, data: {} }));
		await pass;
	} finally {
		f.restore();
	}
	expect(f.seen.map((s) => s.key)).toEqual(['op-1', 'op-2']);
	expect(h.queued()).toEqual([]);
});

test('the queue is the night’s: a line op queued on night A is dropped unsent after a snapshot of night B; a playlist edit is not', async () => {
	const h = harness('reconnecting');
	h.q.run({ op: 'line.add', turnId: 't-new', songId: 'm1' });
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'add', songId: 'm1' });
	h.toasts.length = 0;
	// The phone comes back to the same room (a box keeps one), on the next night.
	h.store.room = { id: 'r1', nightId: 'n2', host: null } as never;
	h.store.connection = 'online';
	const f = fakeFetch(async () => Response.json({ ok: true, data: {} }));
	try {
		await h.q.replay();
	} finally {
		f.restore();
	}
	expect(h.sent).toEqual([]);
	// The person's own list outlives the night (#5315).
	expect(f.seen.map((s) => s.url)).toEqual(['/api/me/playlists/p1/items']);
	expect(h.queued()).toEqual([]);
	expect(h.toasts).toEqual([]);
	// With no night known yet, no line op is kept offline; a playlist edit is, for its owner (#5315).
	h.store.room = null;
	h.store.connection = 'reconnecting';
	expect(h.q.run({ op: 'line.add', turnId: 't-2', songId: 'm2' })).toBeNull();
	expect(await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'add', songId: 'm2' })).toBe(true);
	expect(h.queued().map((q) => q.kind)).toEqual(['http']);
});

test('D-49, G-06 §12: a song_banned reject rolls back and opens the popup, never a toast, a replayed Add too', async () => {
	const h = harness();
	const popups: unknown[] = [];
	const q = new OpQueue({
		client: { send: (f: object) => (h.sent.push(f as never), true) },
		store: h.store,
		words: opWords,
		sink: {
			undo: () => {},
			fail: (m) => void h.toasts.push(`fail:${m}`),
			saved: (m) => void h.toasts.push(`saved:${m}`),
			banned: (shame, songId, title) => void popups.push({ shame, songId, title })
		},
		storage: { getItem: () => null, setItem: () => {} },
		newId: () => `b-${h.sent.length}`
	});
	let applied = false;
	const opId = q.run(
		{ op: 'line.add', turnId: 't-new', songId: 'caroline' },
		{ apply: () => ((applied = true), () => (applied = false)), title: 'Sweet Caroline' }
	)!;
	const banned = (id: string, shame: string): ServerFrame =>
		({ t: 'reject', opId: id, code: 'song_banned', detail: { shame } }) as ServerFrame;
	expect(q.onFrame(banned(opId, 'builtin'))).toBe(true);
	expect(applied).toBe(false);
	expect(popups).toEqual([{ shame: 'builtin', songId: 'caroline', title: 'Sweet Caroline' }]);
	expect(h.toasts).toEqual([]);
	// A swap to a banned song is the same popup.
	const swap = q.run({ op: 'line.swap', turnId: 't-mine', songId: 'wonderwall' })!;
	q.onFrame(banned(swap, 'custom'));
	expect(popups.at(-1)).toEqual({ shame: 'custom', songId: 'wonderwall', title: undefined });
	expect(h.toasts).toEqual([]);

	// An Add queued offline lands banned once the phone is back, after a reload: the popup names the song, once, and
	// the queue is empty. The title survives in the queued record, since the store may not hold the song by then.
	const off = harness('reconnecting');
	const shown: unknown[] = [];
	const kept = new Map<string, string>();
	const queueOn = () =>
		new OpQueue({
			client: { send: (f: object) => (off.sent.push(f as never), true) },
			store: off.store,
			words: opWords,
			sink: {
				undo: () => {},
				fail: (m) => void off.toasts.push(`fail:${m}`),
				saved: (m) => void off.toasts.push(`saved:${m}`),
				banned: (shame, songId, title) => void shown.push({ shame, songId, title })
			},
			storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) },
			newId: () => 'queued-1'
		});
	queueOn().run({ op: 'line.add', turnId: 't-q', songId: 'wonderwall' }, { title: 'Wonderwall' });
	off.toasts.length = 0;
	off.store.connection = 'online';
	const oq = queueOn();
	await oq.replay();
	expect(oq.onFrame(banned('queued-1', 'custom'))).toBe(true);
	expect(shown).toEqual([{ shame: 'custom', songId: 'wonderwall', title: 'Wonderwall' }]);
	expect(off.toasts).toEqual([]);
	expect(JSON.parse(kept.get(QUEUE_KEY) ?? '[]')).toEqual([]);
});

test('without a popup to open (the old phone), song_banned is the plain toast', () => {
	const h = harness();
	const opId = h.q.run({ op: 'line.add', turnId: 't-new', songId: 'caroline' })!;
	h.q.onFrame({ t: 'reject', opId, code: 'song_banned', detail: { shame: 'builtin' } } as ServerFrame);
	expect(h.toasts).toHaveLength(1);
	expect(h.toasts[0]).toMatch(/^fail:/);
});

test('#3834: an own Add replayed on a socket that dropped mid-pass is sent again on the next open', async () => {
	const h = harness('reconnecting');
	// Offline: your Add, then a playlist edit, both kept on the phone.
	h.q.run({ op: 'line.add', turnId: 't-new', songId: 'm1' });
	await h.q.write('PUT', '/api/me/playlists/p1/items', { op: 'add', songId: 'm1' });
	let answer: (r: Response) => void = () => {};
	const f = fakeFetch(() => new Promise<Response>((r) => (answer = r)));
	try {
		// The socket opens: the Add goes on it, and the playlist write waits for its answer.
		h.store.connection = 'online';
		await h.q.resume();
		expect(h.sent.map((s) => s.opId)).toEqual(['op-1']);
		expect(f.seen).toHaveLength(0);
		// That socket drops before the Add's ack, and the next one opens (a short drop: deltas, no snapshot).
		h.store.connection = 'reconnecting';
		h.q.dropped();
		h.store.connection = 'online';
		await h.q.resume();
		// The Add was only ever sent on the dead socket: the new one carries it too (D-20 dedupes by opId).
		expect(h.sent.map((s) => s.opId)).toEqual(['op-1', 'op-1']);
		// Its ack lets the pass go on to the playlist write, which a snapshot meanwhile does not send twice.
		h.q.onFrame(ack('op-1'));
		await tick();
		await h.q.replay();
		answer(new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 }));
		await tick();
		await h.q.replay();
	} finally {
		f.restore();
	}
	expect(h.sent.map((s) => s.opId)).toEqual(['op-1', 'op-1']);
	expect(f.seen).toHaveLength(1);
});

/** Two Adds kept offline, then the phone back online with a timer it drives itself. */
function twoQueuedAdds() {
	const h = harness('reconnecting');
	// The flood waits (200 ms to 3.2 s) apart from the waits on a replay's answer.
	const timers: { fn: () => void; ms: number }[] = [];
	const answers: { fn: () => void; ms: number }[] = [];
	const kept = new Map<string, string>();
	let n = 0;
	let redials = 0;
	const q = new OpQueue({
		client: { send: (f: object) => (h.sent.push(f as never), true) },
		store: h.store,
		words: opWords,
		onStuck: () => void redials++,
		sink: { undo() {}, fail: (m) => void h.toasts.push(`fail:${m}`), saved() {} },
		storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) },
		newId: () => `op-${++n}`,
		setTimeoutFn: (fn, ms) => (ms > 3_200 ? answers : timers).push({ fn, ms })
	});
	q.run({ op: 'line.add', turnId: 't-a', songId: 'first' });
	q.run({ op: 'line.add', turnId: 't-b', songId: 'second' });
	h.store.connection = 'online';
	const queued = () => (JSON.parse(kept.get(QUEUE_KEY) ?? '[]') as QueuedOp[]).map((x) => x.opId);
	return { ...h, q, timers, answers, queued, redials: () => redials, sentIds: () => h.sent.map((s) => s.opId) };
}

test('a replayed op with no answer goes again, then redials; nothing behind it goes first', async () => {
	const h = twoQueuedAdds();
	await h.q.replay();
	expect(h.sentIds()).toEqual(['op-1']);
	expect(h.answers.map((t) => t.ms)).toEqual([10_000]);
	// No ack and no reject: the same command goes again, same opId, and the second Add still waits.
	h.answers.shift()!.fn();
	await tick();
	expect(h.sentIds()).toEqual(['op-1', 'op-1']);
	expect(h.redials()).toBe(0);
	// Silence again: the socket is redialed. Its open (PartyClient: onDrop, then onOpen) replays from the top.
	h.answers.shift()!.fn();
	expect(h.redials()).toBe(1);
	expect(h.sentIds()).toEqual(['op-1', 'op-1']);
	h.q.dropped();
	await h.q.resume();
	expect(h.sentIds()).toEqual(['op-1', 'op-1', 'op-1']);
	h.q.onFrame(ack('op-1'));
	await tick();
	expect(h.sentIds()).toEqual(['op-1', 'op-1', 'op-1', 'op-2']);
	h.q.onFrame(ack('op-2'));
	expect(h.queued()).toEqual([]);
	expect(h.toasts).toEqual([]);
});

test('an answer in time stops the wait: no resend, no redial', async () => {
	const h = twoQueuedAdds();
	await h.q.replay();
	h.q.onFrame(ack('op-1'));
	await tick();
	expect(h.sentIds()).toEqual(['op-1', 'op-2']);
	// op-1's wait runs out after its ack: nothing.
	h.answers.shift()!.fn();
	// op-2's own wait, after its ack, does nothing either.
	h.q.onFrame(ack('op-2'));
	h.answers.shift()!.fn();
	expect(h.sentIds()).toEqual(['op-1', 'op-2']);
	expect(h.redials()).toBe(0);
});

test('a late ack after the resend settles it once: the next op goes, and its second wait does nothing', async () => {
	const h = twoQueuedAdds();
	await h.q.replay();
	h.answers.shift()!.fn(); // silence: op-1 goes again
	await tick();
	expect(h.sentIds()).toEqual(['op-1', 'op-1']);
	// The first send's ack arrives late, after the resend.
	expect(h.q.onFrame(ack('op-1'))).toBe(true);
	await tick();
	expect(h.sentIds()).toEqual(['op-1', 'op-1', 'op-2']);
	expect(h.queued()).toEqual(['op-2']);
	// The resend's own ack is a no-op, and its wait running out drops nothing.
	expect(h.q.onFrame(ack('op-1'))).toBe(false);
	h.answers.shift()!.fn();
	expect(h.redials()).toBe(0);
	expect(h.sentIds()).toEqual(['op-1', 'op-1', 'op-2']);
});

test('two offline Adds replay one at a time, so a rate-limited first one still lands first', async () => {
	const h = twoQueuedAdds();
	await h.q.replay();
	expect(h.sentIds()).toEqual(['op-1']); // the second waits for the first's answer
	h.q.onFrame(reject('op-1', 'rate_limited'));
	await h.q.replay(); // a snapshot meanwhile: still nothing past the first
	h.timers.shift()!.fn();
	await tick();
	expect(h.sentIds()).toEqual(['op-1', 'op-1']);
	h.q.onFrame(ack('op-1'));
	await tick();
	expect(h.sentIds()).toEqual(['op-1', 'op-1', 'op-2']);
	h.q.onFrame(ack('op-2'));
	expect(h.queued()).toEqual([]);
	expect(h.toasts).toEqual([]);
});

test("another op's ack does not reset the flood wait: only the turned-away op's answer does", async () => {
	const h = twoQueuedAdds();
	await h.q.replay();
	h.q.onFrame(reject('op-1', 'rate_limited'));
	expect(h.timers.map((t) => t.ms)).toEqual([200]);
	// A live tap (not your own op, so it doesn't queue) lands while the replay waits.
	const live = h.q.run({ op: 'line.remove', turnId: 't-theirs' })!;
	h.q.onFrame(ack(live));
	h.timers.shift()!.fn();
	await tick();
	h.q.onFrame(reject('op-1', 'rate_limited'));
	expect(h.timers.map((t) => t.ms)).toEqual([400]);
	// The turned-away op lands: the next flood starts from 200 again.
	h.timers.shift()!.fn();
	await tick();
	h.q.onFrame(ack('op-1'));
	await tick();
	h.q.onFrame(reject('op-2', 'rate_limited'));
	expect(h.timers.map((t) => t.ms)).toEqual([200]);
});

test('a song_banned refusal tells a screen waiting on the answer, as any refusal does', () => {
	const h = harness();
	const settled: boolean[] = [];
	const q = new OpQueue({
		client: { send: () => true },
		store: h.store,
		words: opWords,
		sink: { undo() {}, fail() {}, saved() {}, banned() {} },
		storage: { getItem: () => null, setItem: () => {} },
		newId: () => 'op-ban'
	});
	q.run({ op: 'line.add', turnId: 't-new', songId: 'caroline' }, { onSettled: (ok) => void settled.push(ok) });
	q.onFrame({ t: 'reject', opId: 'op-ban', code: 'song_banned', detail: { shame: 'builtin' } } as ServerFrame);
	expect(settled).toEqual([false]);
});
