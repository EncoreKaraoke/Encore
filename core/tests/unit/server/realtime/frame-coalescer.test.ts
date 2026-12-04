import { describe, expect, test } from 'bun:test';
import type { Delta, Turn } from '$lib/contract/state';
import { COALESCE_MS, createFrameCoalescer, type Batch } from '$lib/server/realtime/frame-coalescer';

// ENC-API-002 (API-06): one socket's deltas leave at most once per 250 ms window, the last write per row winning,
// and the moments that must not wait leave at once. Driven by a manual clock.

function harness() {
	let now = 0;
	const timers: { at: number; run: () => void }[] = [];
	const frames: (Batch<string> & { at: number })[] = [];
	const c = createFrameCoalescer<string>(
		(b) => frames.push({ ...b, at: now }),
		(ms, run) => {
			const t = { at: now + ms, run };
			timers.push(t);
			return t;
		},
		(h) => {
			const i = timers.indexOf(h as (typeof timers)[number]);
			if (i >= 0) timers.splice(i, 1);
		}
	);
	/** Moves the clock, firing every timer due on the way. */
	const advance = (to: number) => {
		for (;;) {
			const due = timers.filter((t) => t.at <= to).sort((a, b) => a.at - b.at)[0];
			if (!due) break;
			now = due.at;
			timers.splice(timers.indexOf(due), 1);
			due.run();
		}
		now = to;
	};
	return { c, frames, advance };
}

const turn = (id: string, place: number): Turn => ({
	id,
	singer: { singerId: 's1' },
	partner: null,
	duet: null,
	songId: 'm1',
	status: 'queued',
	place,
	etaMin: null,
	mine: false,
	keyShift: 0,
	guideLevel: 0.35,
	ready: false,
	retries: 0,
	out: false,
	round: 1
});

describe('the per-socket frame coalescer (API-06)', () => {
	test('AC1: 30 line changes in 1 s leave as at most 4 frames, ending on the final state', () => {
		const h = harness();
		for (let i = 0; i < 30; i++) {
			h.advance(Math.round((i * 1000) / 30));
			const d: Delta[] = [
				{ type: 'turn.upsert', turn: turn('t1', i + 1) },
				{ type: 'line.order', ids: ['t1'] }
			];
			h.c.push(i + 1, d, [`legacy ${i + 1}`]);
		}
		h.advance(2000);
		expect(h.frames.length).toBeLessThanOrEqual(4);
		// Every rev is covered exactly once, in order, so the client's gap rule holds.
		expect(h.frames[0]!.from).toBe(1);
		for (let i = 1; i < h.frames.length; i++) expect(h.frames[i]!.from).toBe(h.frames[i - 1]!.rev + 1);
		expect(h.frames.at(-1)!.rev).toBe(30);
		// Within a frame the row is merged: the last write wins.
		const last = h.frames.at(-1)!.d.find((x) => x.type === 'turn.upsert');
		expect(last?.type === 'turn.upsert' && last.turn.place).toBe(30);
		// What rides along is kept whole and in order.
		expect(h.frames.flatMap((f) => f.extra)).toEqual(Array.from({ length: 30 }, (_, i) => `legacy ${i + 1}`));
		// No two frames inside one window.
		for (let i = 1; i < h.frames.length; i++)
			expect(h.frames[i]!.at - h.frames[i - 1]!.at).toBeGreaterThanOrEqual(COALESCE_MS);
	});

	test('AC2: a playback delta is sent at once, with what was waiting before it', () => {
		const h = harness();
		h.c.push(1, [{ type: 'turn.upsert', turn: turn('t1', 1) }]);
		h.advance(10);
		h.c.push(2, [{ type: 'playback', now: null }]);
		expect(h.frames).toHaveLength(1);
		expect(h.frames[0]!.at).toBe(10);
		expect(h.frames[0]).toMatchObject({ from: 1, rev: 2 });
		expect(h.frames[0]!.d.map((x) => x.type)).toEqual(['turn.upsert', 'playback']);
	});

	test('you-up, removed-you and ended never wait either', () => {
		for (const d of [
			{ type: 'turn.you-up', turnId: 't1' },
			{ type: 'room.removed-you', by: { singerId: 's2' } },
			{ type: 'room.ended', at: 'x', undoUntil: 'y', by: { singerId: 's2' } }
		] satisfies Delta[]) {
			const h = harness();
			h.c.push(1, [d]);
			expect(h.frames).toHaveLength(1);
		}
	});

	test('room and me patches merge field by field', () => {
		const h = harness();
		h.c.push(1, [{ type: 'room.patch', patch: { name: 'a', cap: 10 } }]);
		h.c.push(2, [{ type: 'room.patch', patch: { name: 'b' } }]);
		h.advance(COALESCE_MS);
		expect(h.frames[0]!.d).toEqual([{ type: 'room.patch', patch: { name: 'b', cap: 10 } }]);
	});

	test('ENC-API-061 (D-21): 30 TV changes in 1 s leave as at most 4 TV updates, ending on the final line', () => {
		const h = harness();
		for (let i = 0; i < 30; i++) {
			h.advance(Math.round((i * 1000) / 30));
			const line = {
				turns: [
					{ id: 't1', singer: { singerId: 's1' }, partner: null, songId: 'm1', place: i + 1, status: 'queued' as const }
				],
				more: 0
			};
			h.c.push(i + 1, [
				{ type: 'tv.patch', patch: { people: { s1: { firstName: `A${i}`, slot: 1 } } } },
				{ type: 'tv.line', line, nextUp: null },
				{ type: 'tv.scene', scene: i % 2 ? 'lobby' : 'attract', payload: { scene: i % 2 ? 'lobby' : 'attract' } }
			]);
		}
		h.advance(2000);
		expect(h.frames.length).toBeLessThanOrEqual(4);
		expect(h.frames.at(-1)!.rev).toBe(30);
		const last = h.frames.at(-1)!.d.find((x) => x.type === 'tv.line');
		expect(last?.type === 'tv.line' && last.line.turns[0]!.place).toBe(30);
		for (let i = 1; i < h.frames.length; i++)
			expect(h.frames[i]!.at - h.frames[i - 1]!.at).toBeGreaterThanOrEqual(COALESCE_MS);
	});

	test("ENC-API-061: tv.now is the TV's playback and leaves at once; tv.patch merges and keeps a drop", () => {
		const h = harness();
		h.c.push(1, [{ type: 'tv.patch', patch: { ticker: [] }, drop: ['recap'] }]);
		h.c.push(2, [{ type: 'tv.patch', patch: { boxWarnings: [] } }]);
		h.c.push(3, [{ type: 'tv.now', now: null }]);
		expect(h.frames).toHaveLength(1);
		expect(h.frames[0]!.d).toEqual([
			{ type: 'tv.patch', patch: { ticker: [], boxWarnings: [] }, drop: ['recap'] },
			{ type: 'tv.now', now: null }
		]);
	});

	test('a rev with no delta for this socket still moves the frame, and clear() drops what waits', () => {
		const h = harness();
		h.c.push(1, []);
		h.advance(COALESCE_MS);
		expect(h.frames).toEqual([{ from: 1, rev: 1, d: [], extra: [], at: COALESCE_MS }]);
		h.c.push(2, [{ type: 'line.order', ids: [] }]);
		h.c.clear();
		h.advance(5000);
		expect(h.frames).toHaveLength(1);
	});
});
