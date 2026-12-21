// AR-23, #4188, #4601, #5315: the phone's offline ops in localStorage, shared by its tabs.
import { describe, expect, test } from 'bun:test';
import { DONE_KEY, forgetQueue, forgetRoomOps, OpStore, QUEUE_KEY, type QueuedOp } from '$lib/party/op-store';

/** A localStorage of its own per test; two OpStores on one are two tabs. */
function storage() {
	const m = new Map<string, string>();
	return {
		m,
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => void m.set(k, v),
		removeItem: (k: string) => void m.delete(k)
	};
}

const cmd = (opId: string): QueuedOp =>
	({
		kind: 'cmd',
		opId,
		nightId: 'n1',
		singerId: 's1',
		op: { op: 'line.move', turnId: 't1', toIndex: 0 }
	}) as QueuedOp;
const http = (opId: string, owner?: string): QueuedOp => ({
	kind: 'http',
	opId,
	nightId: 'n1',
	singerId: 's1',
	method: 'PUT',
	path: '/api/me/playlists/p1',
	body: {},
	...(owner && { owner })
});
const ids = (s: OpStore) => s.queued().map((q) => q.opId);

describe('OpStore', () => {
	test('what one tab queues, another reads, in order', () => {
		const st = storage();
		const a = new OpStore(st);
		a.enqueue(cmd('o1'));
		a.enqueue(cmd('o2'));
		expect(ids(new OpStore(st))).toEqual(['o1', 'o2']);
	});

	test('taking ops off keeps their opIds as done; an opId not queued writes nothing', () => {
		const st = storage();
		const a = new OpStore(st);
		a.enqueue(cmd('o1'));
		a.enqueue(cmd('o2'));
		a.unqueue('o1');
		expect(ids(a)).toEqual(['o2']);
		expect(JSON.parse(st.m.get(DONE_KEY)!)).toEqual(['o1']);
		const before = new Map(st.m);
		a.unqueue('nope');
		expect(st.m).toEqual(before);
	});

	test('the done list keeps the last 100', () => {
		const st = storage();
		const a = new OpStore(st);
		for (let i = 0; i < 105; i++) a.enqueue(cmd(`o${i}`));
		for (let i = 0; i < 105; i++) a.unqueue(`o${i}`);
		const done: string[] = JSON.parse(st.m.get(DONE_KEY)!);
		expect(done.length).toBe(100);
		expect(done[0]).toBe('o5');
		expect(done.at(-1)).toBe('o104');
	});

	test('#4188: another tab writing from a stale view drops this tab\u2019s op; it goes back on', () => {
		const st = storage();
		const a = new OpStore(st);
		const b = new OpStore(st);
		b.enqueue(cmd('b1'));
		a.enqueue(cmd('a1'));
		// b wrote its list before it saw a1.
		st.setItem(QUEUE_KEY, JSON.stringify([cmd('b1')]));
		a.storageChanged();
		expect(ids(a)).toEqual(['b1', 'a1']);
		// Nothing missing: no write.
		const before = st.m.get(QUEUE_KEY);
		a.storageChanged();
		expect(st.m.get(QUEUE_KEY)).toBe(before);
	});

	test('#4188: an op another tab took off (done) does not come back', () => {
		const st = storage();
		const a = new OpStore(st);
		const b = new OpStore(st);
		a.enqueue(cmd('a1'));
		b.unqueue('a1');
		a.storageChanged();
		expect(ids(a)).toEqual([]);
		// a forgot it as its own: a later stale write does not bring it back either.
		st.setItem(DONE_KEY, '[]');
		a.storageChanged();
		expect(ids(a)).toEqual([]);
	});

	test('a list that is not JSON, or not a list, reads as empty; no storage is an empty queue', () => {
		const st = storage();
		st.setItem(QUEUE_KEY, '{not json');
		expect(new OpStore(st).queued()).toEqual([]);
		st.setItem(QUEUE_KEY, '{"a":1}');
		expect(new OpStore(st).queued()).toEqual([]);
		const none = new OpStore(null);
		none.enqueue(cmd('o1'));
		none.unqueue('o1');
		none.storageChanged();
		expect(none.queued()).toEqual([]);
	});
});

describe('forgetQueue and forgetRoomOps', () => {
	test('#4601: forgetQueue takes the queue and the done list', () => {
		const st = storage();
		st.setItem(QUEUE_KEY, JSON.stringify([cmd('o1')]));
		st.setItem(DONE_KEY, '["o0"]');
		forgetQueue(st);
		expect(st.m.size).toBe(0);
		expect(() => forgetQueue(undefined)).not.toThrow();
		const throws = {
			removeItem: () => {
				throw new Error('private mode');
			}
		};
		expect(() => forgetQueue(throws)).not.toThrow();
	});

	test('#5315: a removal keeps only the owned playlist writes', () => {
		const st = storage();
		st.setItem(QUEUE_KEY, JSON.stringify([cmd('c1'), http('h1', 'p1'), http('h2'), null]));
		st.setItem(DONE_KEY, '["o0"]');
		forgetRoomOps(st);
		expect(JSON.parse(st.m.get(QUEUE_KEY)!).map((q: QueuedOp) => q.opId)).toEqual(['h1']);
		expect(st.m.has(DONE_KEY)).toBe(false);
	});

	test('a removal with nothing owned, or a list that is not JSON, leaves no queue', () => {
		const st = storage();
		st.setItem(QUEUE_KEY, JSON.stringify([cmd('c1')]));
		forgetRoomOps(st);
		expect(st.m.has(QUEUE_KEY)).toBe(false);
		st.setItem(QUEUE_KEY, '{not json');
		forgetRoomOps(st);
		expect(st.m.has(QUEUE_KEY)).toBe(false);
		expect(() => forgetRoomOps(undefined)).not.toThrow();
	});
});
