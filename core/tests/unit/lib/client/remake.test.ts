// Try again on a song that can't be made (D-11): the cap on songs being made at once says why; anything else can retry.
import { afterEach, expect, mock, test } from 'bun:test';
import { en } from '$lib/copy/en';

const seen: { kind: string; message: string; retry: boolean }[] = [];
void mock.module('$lib/components/enc/toast/toast', () => ({
	toast: {
		info: (message: string) => void seen.push({ kind: 'info', message, retry: false }),
		fail: (message: string, o: { onretry?: () => void } = {}) =>
			void seen.push({ kind: 'fail', message, retry: !!o.onretry })
	}
}));
const { remake } = await import('$lib/client/song/remake');

const real = globalThis.fetch;
const answer = (status: number, body: unknown) =>
	(globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch);
afterEach(() => {
	globalThis.fetch = real;
	seen.length = 0;
});

test('made again: no toast', async () => {
	answer(200, { job: { id: 'j1' } });
	await remake('m1');
	expect(seen).toEqual([]);
});

test('over the cap (429): says the songs are still being made, with no retry', async () => {
	answer(429, { error: 'you already have 2 songs processing', reason: 'over-limit' });
	await remake('m1');
	expect(seen).toEqual([{ kind: 'info', message: en.line.retryCap, retry: false }]);
});

test('anything else: "Couldn\'t try again", with its own retry', async () => {
	answer(409, { error: 'could not start process' });
	await remake('m1');
	expect(seen).toEqual([{ kind: 'fail', message: en.line.retryFailed, retry: true }]);
});
