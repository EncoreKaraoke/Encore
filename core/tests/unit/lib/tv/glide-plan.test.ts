// #4383 (T-04 §8, #3678): which rows a line change glides, and how.
import { expect, test } from 'bun:test';
import { planGlide } from '$lib/tv/stage/glide-plan';

const row = (top: number, height: number, was?: { top: number; height: number }) => ({ top, height, was });

test('a row that moves but keeps its size glides by translate alone; one that grows also scales', () => {
	const plan = planGlide([
		row(0, 60, { top: 70, height: 60 }), // the old next, now prev: same size, moved up
		row(70, 90, { top: 140, height: 60 }) // the old far, now current: grown
	]);
	expect(plan.moves).toEqual([
		{ dy: 70, scale: null },
		{ dy: 70, scale: 60 / 90 }
	]);
	expect(plan.enter).toBe(70);
});

test('a row that moves 2 px or less and keeps its size snaps; one that only changes size still scales', () => {
	const plan = planGlide([row(0, 60, { top: 2, height: 60 }), row(70, 90, { top: 71, height: 60 })]);
	expect(plan.moves).toEqual([null, { dy: 1, scale: 60 / 90 }]);
});

test('nothing to glide: no moves and no fade-in for a new row; a stack all new glides nothing', () => {
	expect(planGlide([row(0, 60, { top: 1, height: 60 }), row(70, 60)])).toEqual({ moves: [null, null], enter: 0 });
	expect(planGlide([row(0, 60), row(70, 60)])).toEqual({ moves: [null, null], enter: 0 });
});

test('a new row fades in from the last glided row`s shift; a hidden row (no height) is never planned', () => {
	const plan = planGlide([row(0, 60, { top: 70, height: 60 }), row(0, 0, { top: 140, height: 60 }), row(70, 60)]);
	expect(plan.moves).toEqual([{ dy: 70, scale: null }, null, null]);
	expect(plan.enter).toBe(70);
});
