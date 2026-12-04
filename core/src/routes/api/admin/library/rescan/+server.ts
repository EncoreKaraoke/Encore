// POST /api/admin/library/rescan (D-03, was /api/library/manage/rescan) — scan the library folder again, as boot
// does -> { files, added }. Admin only. See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';

export const POST: RequestHandler = async ({ cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	await app.rescanLibrary();
	return json({ files: app.localLibrary.count(), added: app.localLibrary.addedSinceLastLook() });
};
