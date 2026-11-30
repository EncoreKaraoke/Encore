// DELETE /api/me/songs/saved/:id — remove one of your saves by its id, including one whose song has left the library.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { historyOwner } from '$lib/server/nights/service';

export const DELETE: RequestHandler = async ({ cookies, request, url, params }) => {
	const app = getApp();
	const caller = historyOwner(app, cookies, { request, url });
	if (!caller) return json({ error: 'join first' }, { status: 401 });
	if (!app.savedSongs.removeById(caller.owner, params.id ?? ''))
		return json({ error: 'not in your songs' }, { status: 404 });
	return json({ saved: null });
};
