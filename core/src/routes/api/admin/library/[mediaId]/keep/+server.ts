// D-46 PUT /api/admin/library/{mediaId}/keep { kept } -> ApiOk<{ kept }>: a kept song is never evicted by the disk
// cap, nor deleted until un-kept. Undo is a second PUT. Admin only (D-03). See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { waitingSurprise } from '$lib/server/media/admin-library-app';
import { librarySong, setKeep } from '$lib/server/media/library-manage';

export const PUT: RequestHandler = async ({ request, cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	if (typeof body.kept !== 'boolean') return apiFail(400, 'bad_request');
	const app = getApp();
	const mediaId = params.mediaId ?? '';
	if (!librarySong(app, mediaId) || waitingSurprise(app, mediaId) || !(await setKeep(mediaId, body.kept)))
		return apiFail(404, 'not_found');
	return apiOk({ kept: body.kept });
};
