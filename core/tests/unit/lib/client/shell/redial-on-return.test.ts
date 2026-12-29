// #3809 and #4628's nit 1: a trip to the front always redials, but not out from under an op in flight on an online
// socket; that op's ack settles it first.
import { expect, test } from 'bun:test';
import { OpQueue } from '$lib/party/ops';
import type { ServerFrame } from '$lib/contract/socket';
import { returnRedial } from '$lib/client/shell/redial-on-return';

function harness(online = true) {
	const store = { connection: online ? 'online' : 'offline', me: { singerId: 's-me' } } as never;
	const sent: string[] = [];
	const failed: string[] = [];
	const client = { send: (f: { opId: string }) => (sent.push(f.opId), true) } as never;
	const sink = { undo() {}, fail: (m: string) => failed.push(m), saved() {} };
	// No timers: an op left unanswered here must not settle 10 s on, inside another file's test, with no words.
	const queue = new OpQueue({ client, store, storage: undefined, sink, setTimeoutFn: () => 0 } as never);
	const log: string[] = [];
	const ret = returnRedial({
		online: () => online,
		sending: () => queue.sending,
		recheck: () => log.push('recheck'),
		redial: () => {
			log.push('redial');
			queue.dropped();
		}
	});
	return { queue, sent, failed, log, ret };
}

const ack = (opId: string): ServerFrame => ({ t: 'ack', opId, rev: 1 });

test('nothing in flight: the guard is asked and the socket redials at once', () => {
	const h = harness();
	h.ret.cameBack();
	expect(h.log).toEqual(['recheck', 'redial']);
});

test('an op in flight on an online socket: its ack settles it, then the redial', () => {
	const h = harness();
	let rolledBack = false;
	h.queue.run({ op: 'line.skip', turnId: 't1' } as never, { apply: () => () => (rolledBack = true) } as never);
	expect(h.queue.sending).toBe(true);
	h.ret.cameBack();
	expect(h.log).toEqual(['recheck']);
	h.ret.afterFrame(); // a delta: still in flight
	expect(h.log).toEqual(['recheck']);
	h.queue.onFrame(ack(h.sent[0]!));
	h.ret.afterFrame();
	expect(h.log).toEqual(['recheck', 'redial']);
	expect(h.failed).toEqual([]);
	expect(rolledBack).toBe(false);
	h.ret.afterFrame(); // once
	expect(h.log).toEqual(['recheck', 'redial']);
});

test('the redial it waits out holds an op in flight for its one resend on the next socket (#5204), with no failure', async () => {
	const h = harness();
	h.queue.run({ op: 'line.skip', turnId: 't1' } as never, { apply: () => () => {} } as never);
	h.queue.dropped();
	expect(h.failed).toEqual([]);
	await h.queue.resume();
	expect(h.sent).toEqual([h.sent[0]!, h.sent[0]!]);
});

test('a drop while held is its own redial: the ack wait ends with it', () => {
	const h = harness();
	h.queue.run({ op: 'line.skip', turnId: 't1' } as never, { apply: () => () => {} } as never);
	h.ret.cameBack();
	h.ret.dropped();
	h.queue.dropped();
	h.ret.afterFrame();
	expect(h.log).toEqual(['recheck']);
});

test('offline: a redial at once, whatever waits', () => {
	const h = harness(false);
	h.ret.cameBack();
	expect(h.log).toEqual(['recheck', 'redial']);
});
