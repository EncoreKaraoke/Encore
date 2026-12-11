// POST /api/admin/library/merge (D-03, was /api/library/manage/merge) — { keepId, dropId } -> ApiOk<{ moved }>, one song from two:
// dropId's queued turns, plays, recaps and saves become keepId's, and dropId is deleted. 409 while dropId is
// playing. Admin only. See docs/SERVER.md#same-song.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp, mergeSongsNow } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';

export const POST: RequestHandler = async ({ request, cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const body = await readJsonBody(request);
	if (!body) return adminError(400, 'send a JSON object');
	const keepId = requiredString(body, 'keepId');
	const dropId = requiredString(body, 'dropId');
	if (!keepId || !dropId) return adminError(400, 'keepId and dropId required');
	const result = await mergeSongsNow(getApp(), keepId, dropId);
	if ('refused' in result) {
		return result.refused === 'playing'
			? adminError(409, "it's playing now; merge it after its turn", { reason: 'playing' })
			: adminError(404, 'unknown media');
	}
	return apiOk({ moved: result.moved });
};
