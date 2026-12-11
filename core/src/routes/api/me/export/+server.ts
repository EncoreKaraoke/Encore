// GET /api/me/export — Download my data: one JSON file of everything Encore keeps about you, with no token or hash.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { historyOwnerOf } from '$lib/server/http/caller';
import { exportFor } from '$lib/server/songs/service';

export const GET: RequestHandler = async ({ locals }) => {
	const app = getApp();
	const caller = historyOwnerOf(locals.caller);
	if (!caller) return json({ error: 'join first' }, { status: 401 });
	return json(exportFor(app, caller.owner, caller.me), {
		headers: {
			'content-disposition': 'attachment; filename="encore-my-data.json"',
			'cache-control': 'private, no-store'
		}
	});
};
