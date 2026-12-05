// D-48 `dense-cheers` (ENC-TVX-103): the fountain's rules, the queue's groups and the lane's second cheer slot.
import { expect, test } from 'bun:test';
import type { ReactionBurst } from '$lib/contract';
import { clearMs, groupKeyframes, groupSize, GROUP_MAX, IN_FLIGHT_MAX } from '$lib/tv/extras/dense-cheers/fountain';
import { createCheerQueue } from '$lib/tv/stage/cheerQueue';
import { flourish, laneSlot } from '$lib/tv/frame';

const burst = (i: number): ReactionBurst =>
	({
		by: { singerId: `s${i}` },
		kind: 'clap',
		at: `2026-12-05T22:00:${String(i).padStart(2, '0')}Z`
	}) as ReactionBurst;

test('a group takes up to 4 of what waits, within 6 in flight', () => {
	expect([GROUP_MAX, IN_FLIGHT_MAX]).toEqual([4, 6]);
	expect(groupSize(8, 0)).toBe(4);
	expect(groupSize(3, 0)).toBe(3);
	expect(groupSize(8, 4)).toBe(2);
	expect(groupSize(8, 6)).toBe(0);
	expect(groupSize(0, 0)).toBe(0);
});

test('the next group leaves once the last has cleared its own height and a gap, at its one rising speed', () => {
	// 300 px in 1440 ms: a 120 px group with a 24 px gap clears in 144 px, 691 ms.
	expect(clearMs(120, 24, 300, 1440)).toBeCloseTo(691.2);
	// Never later than the flight itself.
	expect(clearMs(400, 24, 300, 1440)).toBe(1440);
	expect(clearMs(120, 24, 0, 1440)).toBe(1440);
});

test('a group flies on transform and opacity only, from below its place to the lane top', () => {
	const kf = groupKeyframes(300, 40);
	expect(kf[0]).toEqual({ transform: 'translateY(40px)', opacity: 0 });
	expect(kf.at(-1)).toEqual({ transform: 'translateY(-260px)', opacity: 0 });
	const props = new Set(kf.flatMap((k) => Object.keys(k)).filter((p) => p !== 'offset'));
	expect([...props].sort()).toEqual(['opacity', 'transform']);
});

test("the queue's group: the oldest n, one chip each; folding puts the rest on the last chip as +N", () => {
	const q = createCheerQueue();
	q.offer([1, 2, 3, 4, 5, 6, 7].map(burst));
	const first = q.take(4, false);
	expect(first.map((c) => [c.singerId, c.more])).toEqual([
		['s1', 0],
		['s2', 0],
		['s3', 0],
		['s4', 0]
	]);
	expect(q.size).toBe(3);
	const last = q.take(2, true);
	expect(last.map((c) => [c.singerId, c.more])).toEqual([
		['s5', 0],
		['s6', 1]
	]);
	expect(q.size).toBe(0);
	expect(q.take(4, true)).toEqual([]);
});

test("the lane's second slot is the lane's alone: a must-show take ends the flourish slot's holder, never it", () => {
	let flourishEnded = false;
	let laneEnded = false;
	expect(flourish.ask(1440, () => (flourishEnded = true), 1_000)).toBe(true);
	expect(laneSlot.ask(1440, () => (laneEnded = true), 1_000)).toBe(true);
	// Both slots held: a third group waits.
	expect(laneSlot.ask(1440, () => {}, 1_100)).toBe(false);
	flourish.take(1300, null, 1_200);
	expect([flourishEnded, laneEnded]).toEqual([true, false]);
	expect(laneSlot.waitMs(1_200)).toBe(1240);
	const end = () => {};
	expect(laneSlot.ask(1440, end, 3_000)).toBe(true);
	laneSlot.release(end);
	expect(laneSlot.waitMs(3_000)).toBe(0);
	// The slots are module state other tests read: leave both free (a zero-length take frees the flourish slot).
	flourish.take(0, null, 0);
	expect([flourish.waitMs(0), laneSlot.waitMs(0)]).toEqual([0, 0]);
});
