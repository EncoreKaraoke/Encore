// D-01 (API-04, API-05): the room's delta ring answers a reconnecting hello with the missed deltas, or a snapshot.
import { DeltaRing, SnapshotPacer } from '$lib/server/realtime/ring';
import { describe, expect, test } from 'bun:test';

const filled = (n: number, size = 500) => {
	const ring = new DeltaRing<string>('e1', size);
	for (let i = 1; i <= n; i++) ring.append(`d${i}`);
	return ring;
};

describe('DeltaRing (D-01)', () => {
	test('every append bumps one room-global rev', () => {
		const ring = filled(3);
		expect(ring.rev).toBe(3);
		expect(ring.append('d4')).toEqual({ rev: 4, d: 'd4' });
	});

	test('AC1: the current epoch and a rev within 500 get only the missed deltas, in order', () => {
		const ring = filled(510);
		const answer = ring.answer('e1', 505);
		expect(answer).toEqual({
			kind: 'replay',
			missed: [506, 507, 508, 509, 510].map((rev) => ({ rev, d: `d${rev}` }))
		});
		// The oldest delta still held is rev 11: a client at rev 10 needs exactly the 500 kept.
		const edge = ring.answer('e1', 10);
		expect(edge.kind === 'replay' && edge.missed.length).toBe(500);
	});

	test('AC2: an old epoch, no epoch, or a rev past the ring gets a whole snapshot', () => {
		const ring = filled(510);
		expect(ring.answer('old-epoch', 505)).toEqual({ kind: 'snapshot' });
		expect(ring.answer(undefined, undefined)).toEqual({ kind: 'snapshot' });
		expect(ring.answer('e1', undefined)).toEqual({ kind: 'snapshot' });
		expect(ring.answer('e1', 9)).toEqual({ kind: 'snapshot' });
		// A rev from the future can only be another run's.
		expect(ring.answer('e1', 511)).toEqual({ kind: 'snapshot' });
	});

	test('an up-to-date hello gets nothing', () => {
		expect(filled(4).answer('e1', 4)).toEqual({ kind: 'none' });
		expect(filled(0).answer('e1', 0)).toEqual({ kind: 'none' });
	});

	test('a replay that would cross a delta logged while a surprise was hidden is a snapshot', () => {
		const ring = filled(3);
		ring.append('surprise add', true);
		ring.append('surprise removed');
		// Rev 3 would replay the add, now redacted against a queue that no longer hides it: a snapshot instead.
		expect(ring.answer('e1', 3)).toEqual({ kind: 'snapshot' });
		// Past it, the replay is safe again.
		expect(ring.answer('e1', 4)).toEqual({ kind: 'replay', missed: [{ rev: 5, d: 'surprise removed' }] });
	});

	test('each start mints its own epoch', () => {
		expect(new DeltaRing().epoch).not.toBe(new DeltaRing().epoch);
	});
});

describe('SnapshotPacer', () => {
	test('one snapshot per window per socket; asks inside it get one trailing snapshot', () => {
		let now = 0;
		const timers: Array<{ ms: number; run: () => void }> = [];
		const pacer = new SnapshotPacer(
			() => now,
			(ms, run) => timers.push({ ms, run }),
			1000
		);
		let sent = 0;
		pacer.request(() => sent++);
		expect(sent).toBe(1);
		now = 200;
		pacer.request(() => sent++);
		pacer.request(() => sent++);
		expect(sent).toBe(1);
		expect(timers.map((t) => t.ms)).toEqual([800]);
		now = 1000;
		timers[0]!.run();
		expect(sent).toBe(2);
		now = 2500;
		pacer.request(() => sent++);
		expect(sent).toBe(3);
	});

	test('the trailing answer is to the latest ask inside the window', () => {
		let now = 0;
		const timers: Array<() => void> = [];
		const pacer = new SnapshotPacer(
			() => now,
			(_ms, run) => timers.push(run)
		);
		const answered: string[] = [];
		pacer.request(() => answered.push('hello'));
		now = 100;
		pacer.request(() => answered.push('hello again'));
		pacer.request(() => answered.push('resync'));
		now = 1000;
		timers[0]!();
		expect(answered).toEqual(['hello', 'resync']);
	});
});
