// GET /api/admin/library/same-song (D-03, was /api/library/same-song) -> ApiOk<{ pairs: [[a, b], ...] }>, the ready songs
// that look like one song twice. Admin only. See docs/SERVER.md#same-song.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { librarySong } from '$lib/server/media/library-manage';
import { likelyPairs } from '$lib/server/media/same-song';
import { readSidecar } from '$lib/server/media/sidecar';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const songs = [...app.mediaById.values()].filter((m) => librarySong(app, m.id));
	const notSame = new Map<string, string[]>();
	await Promise.all(songs.map(async (m) => notSame.set(m.id, (await readSidecar(m.id))?.library.notSame ?? [])));
	return apiOk({ pairs: likelyPairs(songs, (id) => notSame.get(id) ?? []) });
};
