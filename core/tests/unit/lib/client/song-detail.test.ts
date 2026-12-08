import '../party/svelte-module';
import { afterEach, expect, test } from 'bun:test';
import type { Song } from '$lib/contract';

// #3843: a sheet's song name through the typed client: the store's copy first, else a fresh fetch on each call.

const { songName } = await import('$lib/client/song/detail');
const { party } = await import('$lib/party/store.svelte');

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
	party.songs.clear();
});

test('the store copy is read with no request; otherwise one request per call, so a rename shows; a failure is null', async () => {
	let asked = 0;
	const titles = ['Fetched', 'Renamed'];
	globalThis.fetch = (async () => {
		const title = titles[asked++];
		return new Response(JSON.stringify({ ok: true, data: { song: { title, artist: 'B' } } }));
	}) as unknown as typeof fetch;

	party.songs.set('s1', { id: 's1', title: 'Stored', artist: 'A' } as Song);
	expect(await songName('s1')).toEqual({ title: 'Stored', artist: 'A' });
	expect(asked).toBe(0);

	expect(await songName('s2')).toEqual({ title: 'Fetched', artist: 'B' });
	expect(await songName('s2')).toEqual({ title: 'Renamed', artist: 'B' });
	expect(asked).toBe(2);

	globalThis.fetch = (async () => new Response('<html>', { status: 503 })) as unknown as typeof fetch;
	expect(await songName('s3')).toBeNull();
});
