// D-01 old-UI shim (DL-BLD-38): the envelope in, the frame's `legacy` events out, with the epoch and rev it spots a
// gap by. The new payload (`room`, `d`) is the new client's and never reaches the old stores.
import type { ServerEvent } from '$lib/contract';
import type { Delta } from '$lib/contract/state';
import { LegacyAdapter } from '$lib/ws/legacy-socket';
import { expect, test } from 'bun:test';

const sync: ServerEvent = { type: 'queue:sync', rev: 2, entries: [] };
const patch: ServerEvent = { type: 'queue:patch', patch: { rev: 3, ops: [] } };
const order: Delta = { type: 'line.order', ids: [] };
const snapshot = (rev: number, legacy: ServerEvent[] = []) => ({ t: 'snapshot', epoch: 'e1', rev, room: {}, legacy });
const delta = (rev: number, legacy: ServerEvent[] = [patch], epoch = 'e1') => ({
	t: 'delta',
	epoch,
	from: rev,
	rev,
	d: [order],
	legacy
});

test("a snapshot hands over its legacy events; every hello, a reconnect's too, asks for a snapshot", () => {
	const a = new LegacyAdapter();
	expect(a.hello()).toEqual({ t: 'hello' });
	expect(a.read(snapshot(9, [sync]))).toEqual({ events: [sync] });
	expect(a.hello()).toEqual({ t: 'hello' });
});

test('contiguous deltas hand over their legacy events and move the rev; a repeat is dropped; `d` never leaks', () => {
	const a = new LegacyAdapter();
	a.read(snapshot(9));
	expect(a.read(delta(10))).toEqual({ events: [patch] });
	expect(a.read(delta(10))).toEqual({ events: [] });
	// A frame with no legacy events for this viewer still moves the rev.
	expect(a.read(delta(11, []))).toEqual({ events: [] });
	expect(a.read({ t: 'delta', epoch: 'e1', from: 12, rev: 12, d: [order] })).toEqual({ events: [] });
	expect(a.read(delta(13))).toEqual({ events: [patch] });
});

test('a gap or another epoch asks for a resync, and deltas wait for the snapshot', () => {
	const a = new LegacyAdapter();
	a.read(snapshot(9));
	expect(a.read(delta(12))).toEqual({ events: [], reply: { t: 'resync' } });
	expect(a.read(delta(10))).toEqual({ events: [] });
	a.read(snapshot(12));
	expect(a.read(delta(13, [patch], 'e2'))).toEqual({ events: [], reply: { t: 'resync' } });
});

test('a gapped delta that beats the hello answer is dropped without a resync; the snapshot covers it', () => {
	const a = new LegacyAdapter();
	a.read(snapshot(9));
	a.hello(); // a reconnect at rev 9; the server's presence edge (rev 12) lands first
	expect(a.read(delta(12))).toEqual({ events: [] });
	expect(a.read(snapshot(12, [sync]))).toEqual({ events: [sync] });
	a.read({ t: 'hb' });
	expect(a.read(delta(14))).toEqual({ events: [], reply: { t: 'resync' } });
});

test('a delta before the first snapshot is dropped: the snapshot covers it', () => {
	expect(new LegacyAdapter().read(delta(1))).toEqual({ events: [] });
});

test("frames the envelope does not carry yet pass through as today's events; hb and junk give nothing", () => {
	const a = new LegacyAdapter();
	const seat: ServerEvent = { type: 'tv:seat', mine: true, tvOnline: true, next: false };
	expect(a.read(seat)).toEqual({ events: [seat] });
	expect(a.read({ t: 'hb' })).toEqual({ events: [] });
	expect(a.read(null)).toEqual({ events: [] });
	expect(a.read(7)).toEqual({ events: [] });
});

test('an ack or a reject reaches no old store: the old transport that read them went with the old dock', () => {
	const a = new LegacyAdapter();
	a.hello();
	expect(a.read({ t: 'reject', opId: 'op-1', code: 'stale' }).events).toEqual([]);
	expect(a.read({ t: 'ack', opId: 'op-9', rev: 1 }).events).toEqual([]);
});
