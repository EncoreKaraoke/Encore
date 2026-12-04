// POST /api/admin/library/keep (D-03, was /api/library/manage/keep) — { mediaId, keep } -> a kept song is never evicted by the disk cap. Admin only. See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';
import { librarySong, setKeep } from '$lib/server/media/library-manage';

export const POST: RequestHandler = async ({ request, cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const body = await readJsonBody(request);
	const mediaId = requiredString(body, 'mediaId');
	if (!mediaId) return adminError(400, 'mediaId required');
	if (typeof body.keep !== 'boolean') return adminError(400, 'keep must be true or false');
	if (!librarySong(app, mediaId) || !(await setKeep(mediaId, body.keep))) return adminError(404, 'unknown media');
	return json({ ok: true, kept: body.keep });
};
