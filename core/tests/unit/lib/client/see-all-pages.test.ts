import '../party/svelte-module';
import { expect, test } from 'bun:test';
import type { ApiResult } from '$lib/party/api';
import type { ShelfPage, Song } from '$lib/contract';

// ENC-DISC-107 (G-07 §5, §6, §7): See all's pages: a chip filters in place (#4913), a failed next page says so (#4914).

const { ShelfPages } = await import('$lib/client/discover/see-all-pages.svelte');

const song = (id: string) => ({ id, title: id, artist: 'A', durationSec: 200, state: 'ready' }) as Song;
const page = (ids: string[], next?: string): ShelfPage =>
	({ songs: ids.map(song), total: 60, readyCount: 60, next }) as ShelfPage;
const flush = () => new Promise((r) => setTimeout(r, 0));

/** A scripted `get`: each call waits until the test answers it. */
function server() {
	const calls: { path: string; signal: AbortSignal; answer: (r: ApiResult<unknown>) => void }[] = [];
	const get = <T>(path: string, signal: AbortSignal) =>
		new Promise<ApiResult<T>>((resolve) => calls.push({ path, signal, answer: resolve as never }));
	return { calls, get };
}

test('#4913 (G-07 §6): a chip keeps the head and rows up while its first page loads; another shelf starts from Loading', async () => {
	const s = server();
	const p = new ShelfPages(s.get);
	p.show('room-loves', 'all', Promise.resolve(page(['a', 'b'], 'c1')));
	await flush();
	expect(p.rows.map((x) => x.id)).toEqual(['a', 'b']);
	let land = (_: ShelfPage) => {};
	p.show('room-loves', 'ready', new Promise((r) => (land = r)));
	// Still drawn, so the chips stay mounted and the pressed chip keeps focus; no next page from the old list.
	expect(p.head).not.toBeUndefined();
	expect(p.rows.map((x) => x.id)).toEqual(['a', 'b']);
	expect(p.next).toBeUndefined();
	// #5001: marked as filtering, so an empty filter of the old rows isn't read as "None of these are ready now".
	expect(p.filtering).toBe(true);
	land(page(['a']));
	await flush();
	expect(p.rows.map((x) => x.id)).toEqual(['a']);
	expect(p.filtering).toBe(false);
	p.show('ready-tonight', 'all', new Promise(() => {}));
	expect(p.head).toBeUndefined();
	expect(p.rows).toEqual([]);
	expect(p.filtering).toBe(false);
});

test('#4914 (G-07 §7): a failed next page is marked, with the rows kept; Try again asks for it again and joins it on', async () => {
	const s = server();
	const p = new ShelfPages(s.get);
	p.show('room-loves', 'ready', Promise.resolve(page(['a', 'b'], 'c1')));
	await flush();
	const more = p.loadMore();
	expect(s.calls[0]!.path).toBe('/api/room/shelves/room-loves?cursor=c1&f=ready');
	s.calls[0]!.answer({ ok: false, code: 'internal', retryable: true });
	await more;
	expect(p.moreFailed).toBe(true);
	expect(p.next).toBe('c1');
	expect(p.rows.map((x) => x.id)).toEqual(['a', 'b']);
	const again = p.loadMore();
	expect(p.moreFailed).toBe(false);
	s.calls[1]!.answer({ ok: true, data: page(['b', 'c']) });
	await again;
	expect(p.rows.map((x) => x.id)).toEqual(['a', 'b', 'c']);
	expect(p.next).toBeUndefined();
});

test('#4998 (G-07 §7): a next page that never answers fails after the timeout, with Try again, not a skeleton for good', async () => {
	const s = server();
	const p = new ShelfPages(s.get, 20);
	p.show('room-loves', 'all', Promise.resolve(page(['a'], 'c1')));
	await flush();
	await p.loadMore();
	expect([p.more, p.moreFailed]).toEqual([false, true]);
	// Aborted, so the phone gets the connection back (the #5027 review); its answer landing late changes nothing.
	expect(s.calls[0]!.signal.aborted).toBe(true);
	s.calls[0]!.answer({ ok: true, data: page(['b']) });
	await flush();
	expect(p.rows.map((x) => x.id)).toEqual(['a']);
});

test('G-07 §5: a next page that lands after a chip changed the list changes nothing', async () => {
	const s = server();
	const p = new ShelfPages(s.get);
	p.show('room-loves', 'all', Promise.resolve(page(['a'], 'c1')));
	await flush();
	const more = p.loadMore();
	p.show('room-loves', 'ready', Promise.resolve(page(['z'])));
	await flush();
	s.calls[0]!.answer({ ok: false, code: 'internal', retryable: true });
	await more;
	expect(p.moreFailed).toBe(false);
	expect(p.rows.map((x) => x.id)).toEqual(['z']);
});
