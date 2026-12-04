// POST /api/admin/library/rename (D-03, was /api/library/manage/rename) — { mediaId, title, artist } -> the admin's name for a song, which no later parse or annotation overwrites. Admin only. See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp, roomSyncOf } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';
import { NAME_MAX, librarySong, renameSong } from '$lib/server/media/library-manage';

export const POST: RequestHandler = async ({ request, cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const body = await readJsonBody(request);
	const mediaId = requiredString(body, 'mediaId');
	const title = requiredString(body, 'title').trim();
	const artist = requiredString(body, 'artist').trim();
	if (!mediaId) return adminError(400, 'mediaId required');
	if (!title) return adminError(400, 'a song needs a title');
	if (title.length > NAME_MAX || artist.length > NAME_MAX) return adminError(400, 'that name is too long');
	const m = librarySong(app, mediaId);
	if (!m) return adminError(404, 'unknown media');

	await renameSong(m, { title, artist: artist || null }, (next) => app.media.upsert(next));
	// The song is ready (librarySong), so this true status makes every phone re-read Library; the sync carries the
	// new name to the TV and the queue.
	app.publish({ type: 'media:status', mediaId, status: 'ready', pct: 100 });
	app.publish(roomSyncOf(app));
	return json({ ok: true });
};
