// ENC-SHELL-005 (OD-10, was OPEN-Q8; G-22 AT-11, G-24 §7.6): the buzz fires once per turn at place 2 and at You're up,
// never twice, and never with the device's Buzz off or no vibrate.
import { expect, test } from 'bun:test';
import { CLAP_BUZZ, PLACE_BUZZ, UP_BUZZ, createBuzz } from '$lib/client/turn/buzz';

function rig(allowed = true, hasVibrate = true) {
	const calls: (number | number[])[] = [];
	const buzz = createBuzz({
		vibrate: hasVibrate ? (p) => (calls.push(p), true) : undefined,
		allowed: () => allowed
	});
	return { buzz, calls };
}

test('3rd → 2nd buzzes once; On deck and back to 2nd do not buzz again (G-22-AT-11)', () => {
	const { buzz, calls } = rig();
	buzz.place('t1', 3);
	buzz.place('t1', 2);
	buzz.place('t1', 2);
	buzz.place('t1', 1);
	buzz.place('t1', 3);
	buzz.place('t1', 2);
	expect(calls).toEqual([PLACE_BUZZ]);
});

test("a turn first seen at 2 (a reload, or a page opened there) does not buzz; moved straight to 1, it doesn't", () => {
	const { buzz, calls } = rig();
	buzz.place('t1', 2);
	buzz.place('t2', 3);
	buzz.place('t2', 1);
	expect(calls).toEqual([]);
});

test("You're up buzzes once per turn, apart from its place buzz; a new turn buzzes again", () => {
	const { buzz, calls } = rig();
	buzz.place('t1', 3);
	buzz.place('t1', 2);
	buzz.youUp('t1');
	buzz.youUp('t1');
	buzz.place('t2', 4);
	buzz.place('t2', 2);
	buzz.youUp('t2');
	expect(calls).toEqual([PLACE_BUZZ, UP_BUZZ, PLACE_BUZZ, UP_BUZZ]);
	expect(UP_BUZZ).toEqual([60, 40, 120]);
	expect(PLACE_BUZZ).toBe(20);
});

test("bumped off On deck and back (1 → 2 → 1): one place buzz on the way down, and You're up still buzzes", () => {
	const { buzz, calls } = rig();
	buzz.place('t1', 1);
	buzz.place('t1', 2);
	buzz.place('t1', 1);
	buzz.place('t1', 2);
	buzz.place('t1', 1);
	buzz.youUp('t1');
	expect(calls).toEqual([PLACE_BUZZ, UP_BUZZ]);
});

test('Clap buzzes 12 ms on every tap (G-27 §6, #4980)', () => {
	const { buzz, calls } = rig();
	buzz.clap();
	buzz.clap();
	expect(calls).toEqual([CLAP_BUZZ, CLAP_BUZZ]);
	expect(CLAP_BUZZ).toBe(12);
});

test('with the device Buzz off, or no navigator.vibrate, it never buzzes', () => {
	for (const r of [rig(false), rig(true, false)]) {
		r.buzz.place('t1', 3);
		r.buzz.place('t1', 2);
		r.buzz.youUp('t1');
		r.buzz.clap();
		expect(r.calls).toEqual([]);
	}
});
