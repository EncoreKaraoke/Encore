import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { coalesceMs } from '$lib/design/tokens';
import { createCoalescer, MAX_FLOATS } from '$lib/party/coalesce';
import type { Delta, Now, ReactionBurst, Turn } from '$lib/party/types';

// ENC-ST-003 (AR-16, AR-17, QA-15): live deltas apply in batches at most every motion.coalesce; the moments that
// can't wait apply at once.

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function recorder() {
	const batches: Delta[][] = [];
	return { batches, c: createCoalescer(coalesceMs, (b) => batches.push(b)) };
}

const burst = (i: number): ReactionBurst => ({
	kind: 'clap',
	by: { singerId: `guest-${i}` },
	at: new Date(i * 33).toISOString()
});
const turn = (id: string, status: Turn['status']) => ({ id, status }) as Turn;

describe('batches (AR-16)', () => {
	test(`30 reactions in 1 s: at most 4 applies, each with at most ${MAX_FLOATS} floats`, () => {
		const { batches, c } = recorder();
		const bursts: ReactionBurst[] = [];
		for (let i = 0; i < 30; i++) {
			bursts.push(burst(i));
			c.push({ type: 'cheers', people: i + 1, cheering: [`guest-${i}`], recent: [...bursts] });
			jest.advanceTimersByTime(33);
		}
		jest.runAllTimers();

		expect(batches.length).toBeGreaterThan(0);
		expect(batches.length).toBeLessThanOrEqual(4);
		for (const b of batches) {
			expect(b).toHaveLength(1);
			const d = b[0]!;
			if (d.type !== 'cheers') throw new Error(`expected cheers, got ${d.type}`);
			expect(d.recent.length).toBeLessThanOrEqual(MAX_FLOATS);
		}
		const last = batches.at(-1)![0] as Extract<Delta, { type: 'cheers' }>;
		expect(last.people).toBe(30);
		// Bursts arrive oldest first, so the newest 8 are the last 8.
		expect(last.recent).toEqual(bursts.slice(-MAX_FLOATS));
	});

	test('clear drops what is waiting, and nothing applies at the old flush time', () => {
		const { batches, c } = recorder();
		c.push({ type: 'turn.upsert', turn: turn('a', 'queued') });
		c.clear();
		jest.runAllTimers();
		expect(batches).toHaveLength(0);
		c.push({ type: 'tv.status', status: 'ok' });
		jest.runAllTimers();
		expect(batches).toEqual([[{ type: 'tv.status', status: 'ok' }]]);
	});

	test('nothing applies before the flush interval, then one batch', () => {
		const { batches, c } = recorder();
		c.push({ type: 'tv.status', status: 'reconnecting' });
		jest.advanceTimersByTime(coalesceMs - 1);
		expect(batches).toHaveLength(0);
		jest.advanceTimersByTime(1);
		expect(batches).toEqual([[{ type: 'tv.status', status: 'reconnecting' }]]);
	});

	test('deltas for the same thing merge, last write wins, in the order the newer ones arrived', () => {
		const { batches, c } = recorder();
		c.push({ type: 'turn.upsert', turn: turn('a', 'queued') });
		c.push({ type: 'room.patch', patch: { lastCall: true } });
		c.push({ type: 'line.order', ids: ['a', 'b'] });
		c.push({ type: 'turn.upsert', turn: turn('a', 'preparing') });
		c.push({ type: 'room.patch', patch: { cap: 12 } });
		c.push({ type: 'turn.remove', id: 'b' });
		jest.runAllTimers();

		expect(batches).toEqual([
			[
				{ type: 'line.order', ids: ['a', 'b'] },
				{ type: 'turn.upsert', turn: turn('a', 'preparing') },
				{ type: 'room.patch', patch: { lastCall: true, cap: 12 } },
				{ type: 'turn.remove', id: 'b' }
			]
		]);
	});

	test('an upsert then a remove of the same turn leaves only the remove', () => {
		const { batches, c } = recorder();
		c.push({ type: 'turn.upsert', turn: turn('a', 'queued') });
		c.push({ type: 'turn.remove', id: 'a' });
		jest.runAllTimers();
		expect(batches).toEqual([[{ type: 'turn.remove', id: 'a' }]]);
	});
});

describe('immediate deltas (AR-17)', () => {
	const now = { turnId: 'a', state: 'playing' } as Now;
	const IMMEDIATE: Delta[] = [
		{ type: 'playback', now },
		{ type: 'turn.you-up', turnId: 'a' },
		{ type: 'room.removed-you', by: { singerId: 'alex' } },
		{ type: 'room.ended', at: 't', undoUntil: 'u', by: { singerId: 'alex' } }
	];

	test.each(IMMEDIATE.map((d) => [d.type, d] as const))('%s applies in the same tick', (_, d) => {
		const { batches, c } = recorder();
		c.push(d);
		expect(batches).toEqual([[d]]);
	});

	test('it takes what was waiting with it, first, in one batch, so the order holds and the store prunes once', () => {
		const { batches, c } = recorder();
		c.push({ type: 'turn.remove', id: 'a' });
		c.push({ type: 'playback', now });
		// #2989: as two batches, the store pruned the song the turn had held before the playback named it.
		expect(batches).toEqual([
			[
				{ type: 'turn.remove', id: 'a' },
				{ type: 'playback', now }
			]
		]);
		jest.runAllTimers();
		expect(batches).toHaveLength(1);
	});

	test('a server frame with an immediate delta applies whole, in its order, after what was waiting (#3000)', () => {
		const { batches, c } = recorder();
		c.push({ type: 'tv.status', status: 'ok' });
		// What comes after the stage change in the same frame rides with it, never in a later batch.
		c.push(
			{ type: 'turn.remove', id: 'a' },
			{ type: 'playback', now },
			{ type: 'turn.upsert', turn: turn('b', 'queued') }
		);
		expect(batches).toEqual([
			[
				{ type: 'tv.status', status: 'ok' },
				{ type: 'turn.remove', id: 'a' },
				{ type: 'playback', now },
				{ type: 'turn.upsert', turn: turn('b', 'queued') }
			]
		]);
		jest.runAllTimers();
		expect(batches).toHaveLength(1);
	});

	test('a frame with no immediate delta waits for the window, as one push each did', () => {
		const { batches, c } = recorder();
		c.push({ type: 'turn.upsert', turn: turn('a', 'queued') }, { type: 'line.order', ids: ['a'] });
		expect(batches).toHaveLength(0);
		jest.runAllTimers();
		expect(batches).toEqual([
			[
				{ type: 'turn.upsert', turn: turn('a', 'queued') },
				{ type: 'line.order', ids: ['a'] }
			]
		]);
	});
});

describe('leading (the TV)', () => {
	function leadingRecorder() {
		const batches: Delta[][] = [];
		return { batches, c: createCoalescer(coalesceMs, (b) => batches.push(b), { leading: true }) };
	}

	test('a frame with no window open applies at once; the next waits for the window to end', () => {
		const { batches, c } = leadingRecorder();
		c.push({ type: 'line.order', ids: ['a'] });
		expect(batches).toEqual([[{ type: 'line.order', ids: ['a'] }]]);
		c.push({ type: 'line.order', ids: ['b'] });
		jest.advanceTimersByTime(coalesceMs - 1);
		expect(batches).toHaveLength(1);
		jest.advanceTimersByTime(1);
		expect(batches.at(-1)).toEqual([{ type: 'line.order', ids: ['b'] }]);
		// A quiet window closes, so the next frame leads again.
		jest.advanceTimersByTime(coalesceMs);
		c.push({ type: 'line.order', ids: ['c'] });
		expect(batches).toHaveLength(3);
	});

	test('an immediate delta inside an open window applies with what waited and closes the window', () => {
		const { batches, c } = leadingRecorder();
		c.push({ type: 'line.order', ids: ['a'] });
		c.push({ type: 'line.order', ids: ['b'] });
		const ended = { type: 'room.ended' } as Delta;
		c.push(ended);
		expect(batches).toEqual([[{ type: 'line.order', ids: ['a'] }], [{ type: 'line.order', ids: ['b'] }, ended]]);
		c.push({ type: 'line.order', ids: ['c'] });
		expect(batches).toHaveLength(3);
	});

	test('30 reactions in 1 s: still one apply per window', () => {
		const { batches, c } = leadingRecorder();
		for (let i = 0; i < 30; i++) {
			c.push({ type: 'cheers', people: i + 1, cheering: [`guest-${i}`], recent: [burst(i)] });
			jest.advanceTimersByTime(33);
		}
		jest.runAllTimers();
		expect(batches.length).toBeLessThanOrEqual(Math.ceil(1000 / coalesceMs) + 1);
		expect((batches.at(-1)![0] as Extract<Delta, { type: 'cheers' }>).people).toBe(30);
	});
});
