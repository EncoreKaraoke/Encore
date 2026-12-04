// D-01 old-UI shim (DL-BLD-38): the envelope in, the frame's `legacy` events out, with the epoch and rev it spots a
// gap by. The new payload (`room`, `d`) is the new client's and never reaches the old stores.
import type { Check, ServerEvent } from '$lib/contract';
import type { Delta } from '$lib/contract/state';
import { legacyPlayback, legacyPlaybackRefusal, legacyReadyRows } from '$lib/ws/legacy-adapter';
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

test('D-13 shim: the old Ready rows are the phone’s six checks, with the old dots, fixes and next moves', () => {
	const at = new Date(0).toISOString();
	const check = (id: Check['id'], state: Check['state'], fix?: Check['fix'], details?: string): Check => ({
		id,
		name: `room.check.${id}.name`,
		state,
		line: `${id} line`,
		...(fix && { fix }),
		...(details && { details }),
		box: false,
		lastChecked: at
	});
	const rows = legacyReadyRows([
		check('tv', 'not-ready', { label: 'Pair the TV', action: 'tv.pair' }),
		check('sound', 'needs-you', { label: 'Yes, I heard it', action: 'sound.heard' }),
		check('join', 'ready'),
		check('make', 'checking', undefined, 'Device: cpu.'),
		check('space', 'not-ready'),
		check('screens', 'ready'),
		check('test', 'not-ready', { label: 'Play a test song', action: 'test.play' })
	]);
	expect(rows).toEqual([
		{ id: 'tv', label: 'The TV is connected', state: 'red', status: 'tv line', fix: 'Pair the TV', action: 'tv-link' },
		// The heard answer is a button of its own, never also a fix line.
		{ id: 'sound', label: 'Sound plays on the TV', state: 'amber', status: 'sound line', action: 'heard' },
		{ id: 'join', label: 'Phones can join', state: 'green', status: 'join line' },
		{ id: 'make', label: 'Making new songs', state: 'wait', status: 'make line', detail: 'Device: cpu.' },
		{ id: 'space', label: 'Room for new songs', state: 'red', status: 'space line', action: 'library' },
		{ id: 'test', label: 'A test song plays', state: 'red', status: 'test line', fix: 'Play a test song' }
	]);
});

test('ENC-API-025: the old transport goes out as playback ops, and their rejects come back as its stale/locked', () => {
	const op = (f: ReturnType<typeof legacyPlayback>) => (f && f.t === 'cmd' ? f.op : null);
	expect(op(legacyPlayback({ cmd: 'pause' }))).toEqual({ op: 'play.pause' });
	expect(op(legacyPlayback({ cmd: 'play' }))).toEqual({ op: 'play.resume' });
	expect(op(legacyPlayback({ cmd: 'skip', entryId: 't1' }))).toEqual({ op: 'play.skip', turnId: 't1' });
	// #2637: the song the card showed, so a restart of one that already ended reads stale.
	expect(op(legacyPlayback({ cmd: 'restart', entryId: 't1' }))).toEqual({ op: 'play.restart', turnId: 't1' });
	expect(op(legacyPlayback({ cmd: 'seek', entryId: 't1', positionSec: 12 }))).toEqual({
		op: 'play.seek',
		turnId: 't1',
		toSec: 12
	});
	expect(op(legacyPlayback({ cmd: 'key', entryId: 't1', semitones: -2 }))).toEqual({
		op: 'play.key',
		turnId: 't1',
		keyShift: -2
	});
	expect(legacyPlayback({ cmd: 'background', style: null })).toBeNull();

	const a = new LegacyAdapter();
	a.hello();
	a.onReject('op-1', (code) => legacyPlaybackRefusal('skip', code));
	a.onReject('op-2', (code) => legacyPlaybackRefusal('key', code));
	a.onReject('op-3', (code) => legacyPlaybackRefusal('pause', code));
	expect(a.read({ t: 'reject', opId: 'op-1', code: 'stale' }).events).toEqual([{ type: 'player:stale', cmd: 'skip' }]);
	expect(a.read({ t: 'reject', opId: 'op-2', code: 'not_yours' }).events).toEqual([
		{ type: 'player:stale', cmd: 'key', singerOnly: true }
	]);
	expect(a.read({ t: 'reject', opId: 'op-3', code: 'locked' }).events).toEqual([
		{ type: 'player:locked', cmd: 'pause' }
	]);
	// Answered once: a second reject for the same op, or one nobody asked about, reaches no store.
	expect(a.read({ t: 'reject', opId: 'op-1', code: 'stale' }).events).toEqual([]);
	expect(a.read({ t: 'ack', opId: 'op-9', rev: 1 }).events).toEqual([]);
});
