// D-46 (A-13): GET /api/admin/storage -> ApiOk<StorageInfo>: what each part of the media volume uses, and what Clear
// space would remove (`clearPreview.bytes` is what the clear expects). Admin only. See docs/SERVER.md#box-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { storageOf } from '$lib/server/admin/storage';
import { errorLine } from '$lib/error-report';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	try {
		return apiOk(await storageOf(getApp()));
	} catch (err) {
		console.error(`[core] admin storage read failed: ${errorLine(err)}`);
		return apiFail(500, 'internal');
	}
};
