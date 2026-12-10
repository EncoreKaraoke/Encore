// G-37 Leave the room (§5, §7, #4976): a 410 `room_ended` (End the night closed this guest's night first) goes to S-07's
// `/ended` instead of the confirm's Couldn't save; `not_joined` counts as left; anything else is refused.
import { expect, test } from 'bun:test';
import { leaveOutcome } from '$lib/client/you/leave';

test('Leave: ok and not_joined are left, room_ended is /ended, anything else throws for Couldn’t save', () => {
	expect(leaveOutcome({ ok: true })).toBe('left');
	expect(leaveOutcome({ ok: false, code: 'not_joined' })).toBe('left');
	expect(leaveOutcome({ ok: false, code: 'room_ended' })).toBe('ended');
	expect(() => leaveOutcome({ ok: false, code: 'internal' })).toThrow();
});
