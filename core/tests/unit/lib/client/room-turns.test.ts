// ENC-ROOM-402 (C-02 §4, §11; D-43 G31): the quiet-phone choices always include the room's own value.
import { expect, test } from 'bun:test';
import { graceOptions, handoffOptions } from '$lib/client/room/turns';

test("#3542: the Now singing card's Off, 2.5 s and 5 s; a booted room's own hold shows too, in order", () => {
	expect(handoffOptions(2500)).toEqual([0, 2500, 5000]);
	expect(handoffOptions(0)).toEqual([0, 2500, 5000]);
	expect(handoffOptions(8000)).toEqual([0, 2500, 5000, 8000]);
	expect(handoffOptions(1000)).toEqual([0, 1000, 2500, 5000]);
});

test('C-02 §4: 2, 5 and 10 min; a room still on another value shows it too, in order', () => {
	expect(graceOptions(5)).toEqual([2, 5, 10]);
	expect(graceOptions(2)).toEqual([2, 5, 10]);
	expect(graceOptions(90)).toEqual([2, 5, 10, 90]);
	expect(graceOptions(1)).toEqual([1, 2, 5, 10]);
});
