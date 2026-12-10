import { expect, test } from 'bun:test';
import { reopen, type Unsent } from '$lib/tv/reopen';

// #4629: on a socket's next open, the song on stage is tried again before anything pending is re-sent.

function open(unsent: Unsent, onStage: string | undefined) {
	const calls: string[] = [];
	const left = reopen(unsent, onStage, {
		relink: () => calls.push('relink'),
		send: (f) => calls.push(`send ${(f as { status: string }).status}`)
	});
	return { calls, left };
}

test('a failed for the song still on stage is dropped, and the song is tried again', () => {
	const { calls, left } = open({ status: 'failed', entryId: 'e1' }, 'e1');
	expect(calls).toEqual(['relink']);
	expect(left).toBeNull();
});

test('an ended for the song on stage is sent again, after the retry', () => {
	const ended = { status: 'ended', entryId: 'e1' };
	const { calls, left } = open(ended, 'e1');
	expect(calls).toEqual(['relink', 'send ended']);
	expect(left).toBe(ended);
});

test('a failed for a song the stage has left is sent again, after the retry', () => {
	const { calls } = open({ status: 'failed', entryId: 'e1' }, 'e2');
	expect(calls).toEqual(['relink', 'send failed']);
});

test('with nothing pending, the open only retries', () => {
	expect(open(null, 'e1').calls).toEqual(['relink']);
	expect(open(null, undefined).calls).toEqual(['relink']);
});
