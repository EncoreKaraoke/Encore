import '../party/svelte-module';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import type { MeView, Playlist } from '$lib/contract';

// G-13 (AR-22): two edits in flight at once. The second lands (the server's order wins), then the first is refused:
// its rollback must not put back the list as it was before both, undoing the edit the server already took.

const { OnePlaylist } = await import('$lib/client/playlists/playlist.svelte');
const { party } = await import('$lib/party/store.svelte');

function memory(): Storage {
	const m = new Map<string, string>();
	return {
		getItem: (k) => m.get(k) ?? null,
		setItem: (k, v) => void m.set(k, v),
		removeItem: (k) => void m.delete(k)
	} as Storage;
}

beforeEach(() => {
	globalThis.localStorage = memory();
	party.me = { singerId: 's-sam', personId: 'p-sam' } as MeView;
});
afterEach(() => {
	delete (globalThis as { localStorage?: Storage }).localStorage;
	party.me = null;
});

test('a refused edit rolled back after a later one landed keeps the later one', async () => {
	const items = (...ids: string[]) => ids.map((id) => ({ id, songId: `song-${id}` }));
	// Each request waits until the test answers it.
	const answers: ((r: Response) => void)[] = [];
	const f = (() => new Promise<Response>((res) => answers.push(res))) as unknown as typeof fetch;
	const one = new OnePlaylist('road', f);
	one.pl = { id: 'road', name: 'Road trip', count: 3, items: items('a', 'b', 'c'), songs: [] } as unknown as Playlist;

	const first = one.run({ op: 'move', itemId: 'c', toIndex: 0 }, true);
	const second = one.run({ op: 'remove', itemId: 'a' }, true);
	await Promise.resolve();
	expect(answers.length).toBe(2);
	// The remove lands: the server took it (and not the move).
	answers[1]!(new Response(JSON.stringify({ ok: true, data: { items: items('b', 'c'), undo: 'u' } })));
	expect((await second).ok).toBe(true);
	expect(one.pl!.items.map((i) => i.id)).toEqual(['b', 'c']);
	// The move is refused (a rate limit, say): only the move should come back out.
	answers[0]!(new Response(JSON.stringify({ ok: false, code: 'rate_limited', retryable: true }), { status: 429 }));
	expect((await first).ok).toBe(false);
	// 'a' is gone on the server; the phone must not show it again.
	expect(one.pl!.items.map((i) => i.id)).toEqual(['b', 'c']);
});

test('#5026: the toast Undo is never queued offline; it is sent, and an expired token reads as too late', async () => {
	const sent: string[] = [];
	const list = () => new Response(JSON.stringify({ ok: true, data: { id: 'road', name: 'Road', items: [] } }));
	const answers = [
		new Response(JSON.stringify({ ok: true, data: { items: [] } })),
		new Response(JSON.stringify({ ok: false, code: 'undo_expired', retryable: false }), { status: 410 }),
		// A refused Undo reads the list again (§11, #5299).
		list(),
		new Response(JSON.stringify({ ok: false, code: 'internal', retryable: true }), { status: 500 }),
		list()
	];
	const f = ((url: RequestInfo | URL) => (sent.push(String(url)), Promise.resolve(answers.shift()!))) as typeof fetch;
	const was = party.connection;
	party.connection = 'offline';
	const one = new OnePlaylist('road', f);
	expect(await one.undo('u1')).toBe('done');
	expect(localStorage.getItem('enc.playlist.pending.v1')).toBeNull();
	expect(await one.undo('u2')).toBe('tooLate');
	expect(await one.undo('u3')).toBe('failed');
	await Bun.sleep(0);
	expect(sent.filter((u) => u.endsWith('/items'))).toHaveLength(3);
	expect(sent).toHaveLength(5);
	party.connection = was;
});

test('a refused edit with a later one still on its way takes out only itself', async () => {
	const items = (...ids: string[]) => ids.map((id) => ({ id, songId: `song-${id}` }));
	const answers: ((r: Response) => void)[] = [];
	const f = (() => new Promise<Response>((res) => answers.push(res))) as unknown as typeof fetch;
	const one = new OnePlaylist('road', f);
	one.pl = { id: 'road', name: 'Road trip', count: 3, items: items('a', 'b', 'c'), songs: [] } as unknown as Playlist;

	const first = one.run({ op: 'move', itemId: 'c', toIndex: 0 }, true);
	void one.run({ op: 'remove', itemId: 'a' }, true);
	await Promise.resolve();
	expect(one.pl!.items.map((i) => i.id)).toEqual(['c', 'b']);
	// The move is refused first: the remove, still on its way, stays shown.
	answers[0]!(new Response(JSON.stringify({ ok: false, code: 'forbidden', retryable: false }), { status: 403 }));
	expect((await first).ok).toBe(false);
	expect(one.pl!.items.map((i) => i.id)).toEqual(['b', 'c']);
});
