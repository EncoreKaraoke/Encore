import '../party/svelte-module';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import type { MeView, Playlist } from '$lib/contract';

// #3979: one playlist through the typed client. A body that isn't an API answer is decided by its status, and an
// edit the box never took (no network, or core still starting) stays waiting on the phone.

const { OnePlaylist } = await import('$lib/client/playlists/playlist.svelte');
const { readPending, writePending } = await import('$lib/client/playlists/playlist');
const { party } = await import('$lib/party/store.svelte');

const list = (): Playlist => ({ id: 'road', name: 'Road trip', count: 0, items: [], songs: [] }) as unknown as Playlist;
const html = (status: number) => new Response('<html>', { status });
const ok = (data: unknown) => new Response(JSON.stringify({ ok: true, data }));
const fail = (status: number, code: string) =>
	new Response(JSON.stringify({ ok: false, code, retryable: status >= 500 }), { status });
const answer = (res: () => Response) => (async () => res()) as unknown as typeof fetch;
const offline = (async () => {
	throw new TypeError('Failed to fetch');
}) as unknown as typeof fetch;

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

test('a load answered by a proxy’s 404 page is the gone state; one with no network, or a 503 page, failed', async () => {
	const loaded = async (f: typeof fetch) => {
		const one = new OnePlaylist('road', f);
		await one.load();
		return one.status;
	};
	expect(await loaded(answer(() => html(404)))).toBe('gone');
	expect(await loaded(offline)).toBe('failed');
	expect(await loaded(answer(() => html(503)))).toBe('failed');
	expect(await loaded(answer(() => ok(list())))).toBe('ready');
});

test('an edit the box never took stays waiting: no network, a 503 page, or 503 starting; a refusal is dropped', async () => {
	const op = { opId: 'a', owner: 'p-sam', playlistId: 'road', op: { op: 'remove' as const, itemId: 'i-1' } };
	const waiting = () => readPending(localStorage, 'p-sam').map((p) => p.opId);
	for (const f of [offline, answer(() => html(503)), answer(() => fail(503, 'starting'))]) {
		writePending(localStorage, [op]);
		expect(await new OnePlaylist('road', f).flush()).toBe(true);
		expect(waiting()).toEqual(['a']);
	}
	writePending(localStorage, [op]);
	let calls = 0;
	const refused = (async () => (++calls === 1 ? fail(409, 'stale') : ok(list()))) as unknown as typeof fetch;
	expect(await new OnePlaylist('road', refused).flush()).toBe(false);
	expect(waiting()).toEqual([]);
});

test('a move with no network rolls back and says offline; a refusal rolls back with its code', async () => {
	const before = { ...list(), count: 2, items: [{ id: 'i-1' }, { id: 'i-2' }] } as Playlist;
	const sent = (f: typeof fetch) => {
		const o = new OnePlaylist('road', f);
		o.pl = before;
		return o.run({ op: 'move', itemId: 'i-2', toIndex: 0 }, true).then((r) => [r, o.pl] as const);
	};
	expect(await sent(offline)).toEqual([{ ok: false, code: 'offline' }, before]);
	expect(await sent(answer(() => fail(403, 'forbidden')))).toEqual([{ ok: false, code: 'forbidden' }, before]);
});
