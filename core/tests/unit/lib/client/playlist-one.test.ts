import '../party/svelte-module';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import type { MeView, Playlist } from '$lib/contract';

// #3979: one playlist through the typed client. A body that isn't an API answer is decided by its status; an edit
// made offline waits on the own-edit queue (#5292).

const { OnePlaylist } = await import('$lib/client/playlists/playlist.svelte');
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

test('#5292: offline, an edit goes on the own-edit queue, and shows over the server list until it is sent', async () => {
	const two = { ...list(), count: 2, items: [{ id: 'i-1' }, { id: 'i-2' }] } as Playlist;
	const queued: { method: string; path: string; body: unknown }[] = [];
	const queue = {
		write: async (method: 'PUT' | 'PATCH', path: string, body: unknown) => {
			queued.push({ method, path, body });
			return true;
		},
		waiting: (path: string) => queued.filter((q) => q.path === path).map((q) => q.body)
	};
	const one = new OnePlaylist(
		'road',
		answer(() => ok(two)),
		() => queue
	);
	await one.load();
	expect(await one.run({ op: 'remove', itemId: 'i-1' }, false)).toEqual({ ok: 'queued' });
	expect(queued).toEqual([
		{ method: 'PUT', path: '/api/me/playlists/road/items', body: { op: 'remove', itemId: 'i-1' } }
	]);
	// A read before the queue sends it still shows it.
	await one.load();
	expect(one.pl!.items.map((i) => i.id)).toEqual(['i-2']);
	// With no owner known at all (the queue's `write` keeps nothing) the edit comes back out.
	const cold = new OnePlaylist(
		'road',
		answer(() => ok(two)),
		() => ({ write: async () => false, waiting: () => [] })
	);
	await cold.load();
	expect(await cold.run({ op: 'remove', itemId: 'i-1' }, false)).toEqual({ ok: false, code: 'offline' });
	expect(cold.pl!.items.map((i) => i.id)).toEqual(['i-1', 'i-2']);
});

test('#5315 review: a read before a queued rename is sent shows the new name, not the old one', async () => {
	const queue = {
		write: async () => true,
		waiting: (path: string) => (path === '/api/me/playlists/road' ? [{ name: 'Night drive' }] : [])
	};
	const one = new OnePlaylist(
		'road',
		answer(() => ok(list())),
		() => queue
	);
	await one.load();
	expect(one.pl!.name).toBe('Night drive');
});

test('#5293: an edit on a list deleted on another phone reads it again into the gone state', async () => {
	const one = new OnePlaylist(
		'road',
		answer(() => fail(404, 'not_found'))
	);
	one.pl = { ...list(), count: 1, items: [{ id: 'i-1' }] } as Playlist;
	one.status = 'ready';
	expect(await one.run({ op: 'remove', itemId: 'i-1' }, true)).toEqual({ ok: false, code: 'not_found' });
	await Bun.sleep(0);
	expect(one.status as string).toBe('gone');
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
