// G-17 §7 (AR-22, #4959, the #5030 nits): `playlists.drop` takes a deleted list out of what My playlists draws at
// once, the rest kept, so a failed next read never brings it back.
import '../party/svelte-module';
import { expect, test } from 'bun:test';
import type { PlaylistSummary } from '$lib/contract';

const { playlists } = await import('$lib/client/playlists/playlists.svelte');

const pl = (id: string): PlaylistSummary =>
	({ id, name: id, count: 2, readyCount: 2, updatedAt: '2026-12-04T00:00:00Z', preview: [] }) as PlaylistSummary;
const answer = (body: unknown) => (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;

test('drop: the list leaves what the page draws, the rest kept, and a failed read after keeps it gone', async () => {
	await playlists.load(answer({ ok: true, data: [pl('road'), pl('shower'), pl('maybe')] }));
	expect(playlists.list?.map((p) => p.id)).toEqual(['road', 'shower', 'maybe']);
	playlists.drop('maybe');
	expect(playlists.list?.map((p) => p.id)).toEqual(['road', 'shower']);
	await playlists.load(answer({ ok: false, code: 'internal', retryable: true }));
	expect(playlists.failed).toBe(true);
	expect(playlists.list?.map((p) => p.id)).toEqual(['road', 'shower']);
	// A list it never had changes nothing.
	playlists.drop('nope');
	expect(playlists.list?.map((p) => p.id)).toEqual(['road', 'shower']);
});
