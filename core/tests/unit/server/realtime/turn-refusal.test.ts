// #5051: a turn prepareAdd won't book says the same code on the socket as HTTP's /api/process does for that fault.
import { expect, test } from 'bun:test';
import { turnRefusal } from '$lib/server/realtime/queue-refusals';

test('a metadata-only song is cant_make, with its reason', () => {
	expect(turnRefusal({ error: 'not processable', reason: 'not-processable' })).toEqual({
		code: 'cant_make',
		reason: 'not processable',
		detail: { reason: 'not-processable' }
	});
});

test('past the singer’s cap, and with no reason, it stays bad_request', () => {
	expect(turnRefusal({ error: 'over the limit', reason: 'over-limit' }).code).toBe('bad_request');
	expect(turnRefusal({ error: 'no' })).toEqual({ code: 'bad_request', reason: 'no' });
});
