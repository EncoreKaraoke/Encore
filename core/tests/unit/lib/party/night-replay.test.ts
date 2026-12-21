import './svelte-module';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { RoomSnapshot, ServerFrame } from '$lib/party/types';
import type { PartySocket } from '$lib/party/client';
import { at } from '$test';

// #4027 (D-20 / AR-23, ops.ts's QueuedOp): an op kept on this phone offline replays only on its own night. Wired as
// shell/session.ts wires it, the open's resume() replays before the server has said which night it is now, so the
// replay carries the night it was made in and the server refuses it `room_ended` once that night is over.

const { PartyStore } = await import('$lib/party/store.svelte');
const { PartyClient } = await import('$lib/party/client');
const { OpQueue } = await import('$lib/party/ops');
const { opWords } = await import('$lib/client/shell/op-words');

class FakeSocket implements PartySocket {
	sent: { t: string }[] = [];
	readyState = 0;
	onopen: (() => void) | null = null;
	onclose: ((ev?: { code?: number }) => void) | null = null;
	onmessage: ((ev: { data: string }) => void) | null = null;
	send(data: string) {
		this.sent.push(JSON.parse(data));
	}
	close() {}
	open() {
		this.readyState = 1;
		this.onopen?.();
	}
	frame(f: ServerFrame) {
		this.onmessage?.({ data: JSON.stringify(f) });
	}
	drop() {
		this.readyState = 3;
		this.onclose?.({});
	}
}

const tick = () => new Promise((r) => setTimeout(r, 0));

const snapOf = (nightId: string, singerId?: string): RoomSnapshot => {
	const s = JSON.parse(readFileSync(at('tests/fixtures/party/arrive.json'), 'utf8')).snapshot as RoomSnapshot;
	return { ...s, room: { ...s.room, nightId }, ...(singerId && { me: { ...s.me!, singerId } }) };
};

test('an Add queued offline on night n1 goes back tagged n1; refused room_ended, it is dropped quietly', async () => {
	const store = new PartyStore();
	const socks: FakeSocket[] = [];
	const kept = new Map<string, string>();
	const storage = {
		getItem: (k: string) => kept.get(k) ?? null,
		setItem: (k: string, v: string) => void kept.set(k, v)
	};
	let queue: InstanceType<typeof OpQueue> | null = null;
	const client = new PartyClient({
		role: 'phone',
		store,
		bindLifecycle: false,
		connect: () => (socks.push(new FakeSocket()), socks.at(-1)!),
		setTimeoutFn: () => 0,
		clearTimeoutFn: () => {},
		onFrame: (f) => void queue?.onFrame(f),
		onSnapshot: () => void (store.connection === 'online' && queue?.replay()),
		onOpen: () => void (store.connection === 'online' && queue?.resume()),
		onDrop: () => queue?.dropped()
	});
	const failed: string[] = [];
	queue = new OpQueue({
		client,
		store,
		storage,
		words: opWords,
		sink: { undo() {}, fail: (m) => void failed.push(m), saved() {} }
	});
	client.open();
	socks[0]!.open();
	socks[0]!.frame({ t: 'snapshot', epoch: 'e1', rev: 5, room: snapOf('n1') } as ServerFrame);
	expect(store.room?.nightId).toBe('n1');

	// The phone goes offline on night n1 and its singer adds a song: it waits on the phone (AR-23).
	await tick();
	socks[0]!.drop();
	expect(queue.run({ op: 'line.add', turnId: 't-late', songId: 'm1' })).not.toBeNull();

	// The night ends while the phone is away and the next one starts. The socket comes back (the backoff's redial).
	client.reconnectNow();
	socks[1]!.open();
	await tick();
	// The server says so: the next night's room, whole.
	socks[1]!.frame({ t: 'snapshot', epoch: 'e2', rev: 1, room: snapOf('n2') } as ServerFrame);
	expect(store.room?.nightId).toBe('n2');

	// Night n1's Add went once, tagged with its own night, so the server can refuse it.
	const cmds = () => socks[1]!.sent.filter((f) => f.t === 'cmd') as unknown as { opId: string; nightId?: string }[];
	expect(cmds().map((f) => f.nightId)).toEqual(['n1']);
	socks[1]!.frame({ t: 'reject', opId: cmds()[0]!.opId, code: 'room_ended' } as ServerFrame);
	// Dropped with no toast, and gone from the phone: the next snapshot sends nothing.
	expect(failed).toEqual([]);
	socks[1]!.frame({ t: 'snapshot', epoch: 'e2', rev: 2, room: snapOf('n2') } as ServerFrame);
	await tick();
	expect(cmds()).toHaveLength(1);
	expect([...kept.values()].some((v) => v.includes('t-late'))).toBe(false);
});

test('#4664: a replayed Add refused rate_limited stays queued with no toast, and the next pass sends it again', async () => {
	const store = new PartyStore();
	const socks: FakeSocket[] = [];
	const kept = new Map<string, string>();
	const storage = {
		getItem: (k: string) => kept.get(k) ?? null,
		setItem: (k: string, v: string) => void kept.set(k, v)
	};
	let queue: InstanceType<typeof OpQueue> | null = null;
	const client = new PartyClient({
		role: 'phone',
		store,
		bindLifecycle: false,
		connect: () => (socks.push(new FakeSocket()), socks.at(-1)!),
		setTimeoutFn: () => 0,
		clearTimeoutFn: () => {},
		onFrame: (f) => void queue?.onFrame(f),
		onSnapshot: () => void (store.connection === 'online' && queue?.replay()),
		onOpen: () => void (store.connection === 'online' && queue?.resume()),
		onDrop: () => queue?.dropped()
	});
	const failed: string[] = [];
	const timers: { fn: () => void; ms: number }[] = [];
	queue = new OpQueue({
		client,
		store,
		storage,
		words: opWords,
		sink: { undo() {}, fail: (m) => void failed.push(m), saved() {} },
		// The flood waits only (200 ms to 3.2 s), not the wait on each replay's answer.
		setTimeoutFn: (fn, ms) => void (ms <= 3_200 && timers.push({ fn, ms }))
	});
	client.open();
	socks[0]!.open();
	socks[0]!.frame({ t: 'snapshot', epoch: 'e1', rev: 5, room: snapOf('n1') } as ServerFrame);
	await tick();
	socks[0]!.drop();
	expect(queue.run({ op: 'line.add', turnId: 't-flood', songId: 'm1' })).not.toBeNull();

	client.reconnectNow();
	socks[1]!.open();
	await tick();
	socks[1]!.frame({ t: 'snapshot', epoch: 'e1', rev: 5, room: snapOf('n1') } as ServerFrame);
	await tick();
	const cmds = () => socks[1]!.sent.filter((f) => f.t === 'cmd') as unknown as { opId: string }[];
	expect(cmds()).toHaveLength(1);
	// The flood guard turns this resend away: not the Add's own refusal, so nothing is said and nothing is lost.
	socks[1]!.frame({ t: 'reject', opId: cmds()[0]!.opId, code: 'rate_limited' } as ServerFrame);
	expect(failed).toEqual([]);
	expect([...kept.values()].some((v) => v.includes('t-flood'))).toBe(true);
	// #4732: on the same socket, no snapshot needed: a pass after the bucket refills sends it again, same opId.
	expect(timers.map((t) => t.ms)).toEqual([200]);
	timers.shift()!.fn();
	await tick();
	expect(cmds()).toHaveLength(2);
	expect(cmds()[1]!.opId).toBe(cmds()[0]!.opId);
	// Turned away again: the wait doubles, and one wait at a time.
	socks[1]!.frame({ t: 'reject', opId: cmds()[0]!.opId, code: 'rate_limited' } as ServerFrame);
	expect(timers.map((t) => t.ms)).toEqual([400]);
	timers.shift()!.fn();
	await tick();
	expect(cmds()).toHaveLength(3);
	// It lands: off the queue, and the next flood starts from 200 again.
	socks[1]!.frame({ t: 'ack', opId: cmds()[0]!.opId, rev: 6 } as ServerFrame);
	expect([...kept.values()].some((v) => v.includes('t-flood'))).toBe(false);
	expect(failed).toEqual([]);
	socks[1]!.drop();
	expect(queue.run({ op: 'line.add', turnId: 't-flood-2', songId: 'm1' })).not.toBeNull();
	client.reconnectNow();
	socks[2]!.open();
	await tick();
	const again = socks[2]!.sent.find((f) => f.t === 'cmd') as unknown as { opId: string };
	socks[2]!.frame({ t: 'reject', opId: again.opId, code: 'rate_limited' } as ServerFrame);
	expect(timers.map((t) => t.ms)).toEqual([200]);
});

test('an Add the last singer left queued on this phone never goes out as the next one’s (#4601)', async () => {
	const kept = new Map<string, string>();
	const storage = {
		getItem: (k: string) => kept.get(k) ?? null,
		setItem: (k: string, v: string) => void kept.set(k, v)
	};
	const phone = () => {
		const store = new PartyStore();
		const sock = new FakeSocket();
		let queue: InstanceType<typeof OpQueue> | null = null;
		const client = new PartyClient({
			role: 'phone',
			store,
			bindLifecycle: false,
			connect: () => sock,
			setTimeoutFn: () => 0,
			clearTimeoutFn: () => {},
			onFrame: (f) => void queue?.onFrame(f),
			onSnapshot: () => void (store.connection === 'online' && queue?.replay()),
			onOpen: () => void (store.connection === 'online' && queue?.resume())
		});
		queue = new OpQueue({ client, store, storage, words: opWords, sink: { undo() {}, fail() {}, saved() {} } });
		client.open();
		sock.open();
		const cmds = () => sock.sent.filter((f) => f.t === 'cmd');
		return { store, sock, queue, cmds };
	};
	// Sam adds a song offline: it waits on the phone, as Sam's.
	const sam = phone();
	sam.sock.frame({ t: 'snapshot', epoch: 'e1', rev: 1, room: snapOf('n1', 'sam') } as ServerFrame);
	await tick();
	sam.sock.drop();
	expect(sam.queue.run({ op: 'line.add', turnId: 't-sam', songId: 'm1' })).not.toBeNull();

	// The page reloads with Ana joined on this phone the same night: her snapshot sends none of it, and drops it.
	const ana = phone();
	ana.sock.frame({ t: 'snapshot', epoch: 'e1', rev: 2, room: snapOf('n1', 'ana') } as ServerFrame);
	await tick();
	expect(ana.cmds()).toEqual([]);
	expect(kept.get('enc-ops')).toBe('[]');
	expect(ana.queue.adding('m1')).toBe(false);
});
