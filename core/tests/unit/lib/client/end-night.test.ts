// H-09 End the night (#4821): End now goes to S-07 even when someone else ended it first, and a refusal is thrown
// for the confirm to show. One more song toasts the spec's words.
import { afterEach, expect, mock, test } from 'bun:test';
import { en } from '$lib/copy/en';
import { historyStub } from './history-stub';

const went: string[] = [];
const toasts: string[] = [];
// Every export stubbed: `mock.module` is process-wide, and a stub with finishMoment alone broke a later file's
// `openDrawer` import when they ran in one process (#5472).
void mock.module('$lib/client/shell/history.svelte', () =>
	historyStub({ finishMoment: async (path: string) => void went.push(path) })
);
void mock.module('$lib/components/enc/toast/toast', () => ({
	toast: { info: (m: string) => void toasts.push(m), fail: (m: string) => void toasts.push(m) }
}));
// By a name the type check doesn't follow: end-night reaches the shell's history, whose PageState is the app's
// (`src/app.d.ts`), outside this tree's program.
const subject: string = '$lib/client/room/end-night';
const { endNight, lastSong } = (await import(subject)) as Record<'endNight' | 'lastSong', () => Promise<void>>;

const real = globalThis.fetch;
const answer = (status: number, body: unknown) =>
	(globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch);
afterEach(() => {
	globalThis.fetch = real;
	went.length = 0;
	toasts.length = 0;
});

test('End now: /ended', async () => {
	answer(200, { ok: true, data: { undoUntil: '2026-12-10T22:01:00Z' } });
	await endNight();
	expect(went).toEqual(['/ended']);
});

test('someone else ended it first (room_ended): S-07 at once, nothing thrown for the confirm to show', async () => {
	answer(410, { ok: false, code: 'room_ended', retryable: false });
	await endNight();
	expect(went).toEqual(['/ended']);
});

test('not the host any more (forbidden): thrown, and the phone stays', async () => {
	answer(403, { ok: false, code: 'forbidden', retryable: false });
	await expect(endNight()).rejects.toEqual({ code: 'forbidden' });
	expect(went).toEqual([]);
});

test('One more song: "Next song is the last", with no stop (H-09 §8)', async () => {
	answer(200, { ok: true, data: {} });
	await lastSong();
	expect(toasts).toEqual(['Next song is the last']);
	expect(en.toast.lastSong).toBe('Next song is the last');
});

test('DL-BLD-102 (#5311): End now keeps its label while it works; there is no "Ending…"', () => {
	expect('ending' in en.confirm.endNight).toBe(false);
});
