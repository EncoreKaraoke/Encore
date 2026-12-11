// POST /api/admin/library/different (D-03, was /api/library/manage/different) — { mediaIds: [a, b] } -> ApiOk<{}>,
// "They're different": the pair is never offered as one song again. Admin only. See docs/SERVER.md#same-song.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { librarySong } from '$lib/server/media/library-manage';
import { markDifferent } from '$lib/server/media/same-song';

export const POST: RequestHandler = async ({ request, cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const body = await readJsonBody(request);
	if (!body) return adminError(400, 'send a JSON object');
	const ids = body.mediaIds;
	if (!Array.isArray(ids) || ids.length !== 2 || ids.some((id) => typeof id !== 'string') || ids[0] === ids[1])
		return adminError(400, 'mediaIds must be two different ids');
	const [a, b] = ids as [string, string];
	const app = getApp();
	if (!librarySong(app, a) || !librarySong(app, b) || !(await markDifferent(a, b)))
		return adminError(404, 'unknown media');
	return apiOk({});
};
