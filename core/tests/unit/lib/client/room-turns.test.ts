// ENC-ROOM-402 (C-02 §4, §11; D-43 G31): the quiet-phone choices always include the room's own value.
import { expect, test } from 'bun:test';
import { graceOptions } from '$lib/client/room/turns';

test('C-02 §4: 2, 5 and 10 min; a room still on another value shows it too, in order', () => {
	expect(graceOptions(5)).toEqual([2, 5, 10]);
	expect(graceOptions(2)).toEqual([2, 5, 10]);
	expect(graceOptions(90)).toEqual([2, 5, 10, 90]);
	expect(graceOptions(1)).toEqual([1, 2, 5, 10]);
});
