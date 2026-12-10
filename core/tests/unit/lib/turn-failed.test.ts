// G-25 §7: the failed turn, and the ready song of yours to sing instead.
import { expect, test } from 'bun:test';
import { failedTurnOf, nextReadyOf } from '$lib/client/turn/failed';

const turns = new Map([
	['jo', { mine: false, status: 'queued' as const, songId: 'dancing-queen' }],
	['sam', { mine: true, status: 'picking' as const, songId: 'valerie' }],
	['sam2', { mine: true, status: 'queued' as const, songId: 'livin-prayer' }],
	['sam3', { mine: true, status: 'queued' as const, songId: 'jolene' }]
]);
const order = ['jo', 'sam', 'sam2', 'sam3'];

test('the failed turn is the one on stage, else your first picking turn in the line', () => {
	expect(failedTurnOf('on-stage', order, turns)).toBe('on-stage');
	expect(failedTurnOf(null, order, turns)).toBe('sam');
	expect(failedTurnOf(null, ['jo'], turns)).toBeNull();
});

test('the song to sing instead is your next ready one: never the failed song, never one still being made', () => {
	const ready = (id: string) => id !== 'livin-prayer';
	expect(nextReadyOf({ turnId: 'sam', songId: 'valerie' }, order, turns, ready)).toEqual({
		turnId: 'sam3',
		songId: 'jolene'
	});
	expect(nextReadyOf({ turnId: 'sam', songId: 'jolene' }, order, turns, ready)).toBeNull();
	expect(nextReadyOf({ turnId: 'sam', songId: 'valerie' }, ['jo', 'sam'], turns, ready)).toBeNull();
});

test('#5327: Sing Jolene instead swaps it in, then takes the later Jolene turn out, only once the swap lands', async () => {
	const { singInstead } = await import('$lib/client/turn/failed');
	for (const ok of [true, false]) {
		const sent: unknown[] = [];
		let settle: ((ok: boolean) => void) | undefined;
		let done = 0;
		const run = (op: unknown, o: { onSettled?: (ok: boolean) => void }) => {
			sent.push(op);
			settle ??= o.onSettled;
			return 'op';
		};
		expect(singInstead(run as never, 'sam', { turnId: 'sam3', songId: 'jolene' }, () => done++)).toBe(true);
		expect(sent).toEqual([{ op: 'line.swap', turnId: 'sam', songId: 'jolene' }]);
		settle!(ok);
		expect(done).toBe(1);
		expect(sent.slice(1)).toEqual(ok ? [{ op: 'line.remove', turnId: 'sam3' }] : []);
	}
});
