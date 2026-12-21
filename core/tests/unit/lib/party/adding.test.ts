import './svelte-module';
import { expect, test } from 'bun:test';
import type { ServerFrame } from '$lib/contract/socket';

// #4173: an Add on its way, or saved on this phone offline, is not one of your turns yet, so the card's "already yours"
// check asks the queue too. Without it a second tap offline saved a second Add, and both landed as two turns.

const { PartyStore } = await import('$lib/party/store.svelte');
const { OpQueue } = await import('$lib/party/ops');
const { opWords } = await import('$lib/client/shell/op-words');

function harness(connection: 'online' | 'reconnecting') {
	const store = new PartyStore();
	store.connection = connection;
	store.room = { id: 'r1', nightId: 'n1', host: null } as never;
	store.me = { singerId: 's-me' } as never;
	const kept = new Map<string, string>();
	const storage = {
		getItem: (k: string) => kept.get(k) ?? null,
		setItem: (k: string, v: string) => void kept.set(k, v)
	};
	const sink = { undo: () => {}, fail: () => {}, saved: () => {} };
	let n = 0;
	const q = new OpQueue({
		client: { send: () => true },
		store,
		sink,
		storage,
		words: opWords,
		newId: () => `op-${++n}`
	});
	return { store, q };
}
const add = (songId: string) => ({ op: 'line.add', turnId: `t-${songId}`, songId }) as const;

test('an Add saved offline counts as adding that song, and not another', () => {
	const h = harness('reconnecting');
	expect(h.q.adding('s1')).toBe(false);
	h.q.run(add('s1'));
	expect(h.q.adding('s1')).toBe(true);
	expect(h.q.adding('s2')).toBe(false);
});

test('an Add sent and not yet acked counts, and stops counting at its ack', () => {
	const h = harness('online');
	const opId = h.q.run(add('s1'))!;
	expect(h.q.adding('s1')).toBe(true);
	h.q.onFrame({ t: 'ack', opId, rev: 1 } as ServerFrame);
	expect(h.q.adding('s1')).toBe(false);
});

test('an Add saved on an earlier night does not count', () => {
	const h = harness('reconnecting');
	h.q.run(add('s1'));
	h.store.room = { id: 'r1', nightId: 'n2', host: null } as never;
	expect(h.q.adding('s1')).toBe(false);
});
