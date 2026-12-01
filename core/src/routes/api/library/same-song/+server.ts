// GET /api/library/same-song -> { pairs: [[a, b], ...] }, the ready songs that look like one song twice. Host only.
// See docs/SERVER.md#same-song.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { can } from '$lib/server/capabilities';
import { isHost } from '$lib/server/host-gate';
import { librarySong } from '$lib/server/media/library-manage';
import { likelyPairs } from '$lib/server/media/same-song';
import { readSidecar } from '$lib/server/media/sidecar';

export const GET: RequestHandler = async ({ cookies }) => {
	if (!can({ host: isHost(cookies) }, 'media:edit'))
		return json({ error: 'only the host can open this' }, { status: 403 });
	const app = getApp();
	const songs = [...app.mediaById.values()].filter((m) => librarySong(app, m.id));
	const notSame = new Map<string, string[]>();
	await Promise.all(songs.map(async (m) => notSame.set(m.id, (await readSidecar(m.id))?.library.notSame ?? [])));
	return json({ pairs: likelyPairs(songs, (id) => notSame.get(id) ?? []) });
};
