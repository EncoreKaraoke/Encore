// D-46 (A-13): POST /api/admin/storage/clear { expectBytes } -> ApiOk<{ clearedBytes, skipped }>. Admin only. No
// Undo: the files are deleted, and made again when picked. `409 stale` with the fresh figures (`detail`) when
// `expectBytes` is more than 10 % off the server's own, so the confirm reopens with them. See docs/SERVER.md#box-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { clearStorage } from '$lib/server/admin/storage';

export const POST: RequestHandler = async ({ request, cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const body = await readJsonPatch(request);
	const expectBytes = body?.expectBytes;
	if (
		!body ||
		Object.keys(body).length !== 1 ||
		typeof expectBytes !== 'number' ||
		!Number.isSafeInteger(expectBytes) ||
		expectBytes < 0
	)
		return apiFail(400, 'bad_request');
	const result = await clearStorage(getApp(), expectBytes);
	if ('stale' in result)
		return apiFail(409, 'stale', false, undefined, {
			gb: String(result.stale.gb),
			songs: String(result.stale.songs),
			bytes: String(result.stale.bytes)
		});
	return apiOk(result);
};
