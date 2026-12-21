import './svelte-module';
import { expect, test } from 'bun:test';
import type { QueuedOp } from '$lib/party/op-store';

// Two tabs on one phone share the offline queue in localStorage (AR-23). A browser keeps a tab's view of it and
// syncs the others later, telling them with a `storage` event: a tab that writes from a stale view must not lose
// the other tab's op.

const { PartyStore } = await import('$lib/party/store.svelte');
const { OpQueue } = await import('$lib/party/ops');
const { QUEUE_KEY } = await import('$lib/party/op-store');
const { opWords } = await import('$lib/client/shell/op-words');

/** One origin's localStorage seen by several tabs: each reads its own view, and `flush` lands the writes in order,
 *  syncs every view to the last one and fires `storage` in the tabs that did not write it. */
function origin() {
	const disk = new Map<string, string>();
	const tabs: { view: Map<string, string>; heard?: (key: string) => void }[] = [];
	const writes: { from: number; key: string; value: string }[] = [];
	const tab = () => {
		const me = tabs.push({ view: new Map() }) - 1;
		return {
			storage: {
				getItem: (k: string) => tabs[me].view.get(k) ?? null,
				setItem: (k: string, v: string) => {
					tabs[me].view.set(k, v);
					writes.push({ from: me, key: k, value: v });
				}
			},
			listen: (heard: (key: string) => void) => void (tabs[me].heard = heard)
		};
	};
	const flush = () => {
		while (writes.length) {
			const landed = writes.splice(0);
			for (const w of landed) disk.set(w.key, w.value);
			for (const t of tabs) for (const [k, v] of disk) t.view.set(k, v);
			for (const w of landed) tabs.forEach((t, i) => i !== w.from && t.heard?.(w.key));
		}
	};
	const queued = () => (JSON.parse(disk.get(QUEUE_KEY) ?? '[]') as QueuedOp[]).map((q) => q.opId).sort();
	return { tab, flush, queued };
}

function offlineTab(o: ReturnType<typeof origin>, name: string) {
	const store = new PartyStore();
	store.connection = 'reconnecting';
	store.room = { id: 'r1', nightId: 'n1', host: null } as never;
	store.me = { singerId: 's-me' } as never;
	const { storage, listen } = o.tab();
	const sink = { undo: () => {}, fail: () => {}, saved: () => {} };
	let n = 0;
	const client = { send: () => store.connection === 'online' };
	const q = new OpQueue({ client, store, sink, storage, words: opWords, newId: () => `${name}-${++n}` });
	listen((key) => key === QUEUE_KEY && q.storageChanged());
	return Object.assign(q, { goOnline: () => (store.connection = 'online') });
}

test('AR-23: two tabs that queue an Add at the same moment both keep it', () => {
	const o = origin();
	const a = offlineTab(o, 'a');
	const b = offlineTab(o, 'b');
	a.run({ op: 'line.add', songId: 's1' } as never);
	b.run({ op: 'line.add', songId: 's2' } as never);
	o.flush();
	expect(o.queued()).toEqual(['a-1', 'b-1']);
	expect(a.adding('s1')).toBe(true);
	expect(b.adding('s1')).toBe(true);
});

test('AR-23: a tab that takes a replayed op off from a stale view does not take the other tab’s new one with it', async () => {
	const o = origin();
	const a = offlineTab(o, 'a');
	const b = offlineTab(o, 'b');
	a.run({ op: 'line.add', songId: 's1' } as never);
	o.flush();
	// Tab b is back and replays a's Add; tab a, still offline, queues another before b is told of it.
	b.goOnline();
	await b.replay();
	a.run({ op: 'line.add', songId: 's3' } as never);
	b.onFrame({ t: 'ack', opId: 'a-1', rev: 1 });
	o.flush();
	expect(o.queued()).toEqual(['a-2']);
});
