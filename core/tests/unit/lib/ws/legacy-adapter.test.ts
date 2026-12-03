// D-01 old-UI shim: the envelope in, today's events out, with the epoch and rev it spots a gap by.
import type { ServerEvent } from '$lib/contract';
import { LegacyAdapter } from '$lib/ws/legacy-adapter';
import { expect, test } from 'bun:test';

const sync: ServerEvent = { type: 'queue:sync', rev: 2, entries: [] };
const patch: ServerEvent = { type: 'queue:patch', patch: { rev: 3, ops: [] } };
const delta = (rev: number, d: ServerEvent[] = [patch], epoch = 'e1') => ({ t: 'delta', epoch, from: rev, rev, d });

test("a snapshot hands over its legacy events; every hello, a reconnect's too, asks for a snapshot", () => {
	const a = new LegacyAdapter();
	expect(a.hello()).toEqual({ t: 'hello' });
	expect(a.read({ t: 'snapshot', epoch: 'e1', rev: 9, room: { legacy: [sync] } })).toEqual({ events: [sync] });
	expect(a.hello()).toEqual({ t: 'hello' });
});

test('contiguous deltas are applied and move the rev; a repeat is dropped', () => {
	const a = new LegacyAdapter();
	a.read({ t: 'snapshot', epoch: 'e1', rev: 9, room: { legacy: [] } });
	expect(a.read(delta(10))).toEqual({ events: [patch] });
	expect(a.read(delta(10))).toEqual({ events: [] });
	// A redacted copy with nothing left for this viewer still moves the rev.
	expect(a.read(delta(11, []))).toEqual({ events: [] });
	expect(a.read(delta(12))).toEqual({ events: [patch] });
});

test('a gap or another epoch asks for a resync, and deltas wait for the snapshot', () => {
	const a = new LegacyAdapter();
	a.read({ t: 'snapshot', epoch: 'e1', rev: 9, room: { legacy: [] } });
	expect(a.read(delta(12))).toEqual({ events: [], reply: { t: 'resync' } });
	expect(a.read(delta(10))).toEqual({ events: [] });
	a.read({ t: 'snapshot', epoch: 'e1', rev: 12, room: { legacy: [] } });
	expect(a.read(delta(13, [patch], 'e2'))).toEqual({ events: [], reply: { t: 'resync' } });
});

test('a gapped delta that beats the hello answer is dropped without a resync; the snapshot covers it', () => {
	const a = new LegacyAdapter();
	a.read({ t: 'snapshot', epoch: 'e1', rev: 9, room: { legacy: [] } });
	a.hello(); // a reconnect at rev 9; the server's presence edge (rev 12) lands first
	expect(a.read(delta(12))).toEqual({ events: [] });
	expect(a.read({ t: 'snapshot', epoch: 'e1', rev: 12, room: { legacy: [sync] } })).toEqual({ events: [sync] });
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
