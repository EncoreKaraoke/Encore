// POST /api/library/manage/rescan — scan the library folder again, as boot does -> { files, added }. Host only. See
// docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { can } from '$lib/server/capabilities';
import { isHost } from '$lib/server/host-gate';

export const POST: RequestHandler = async ({ cookies }) => {
	if (!can({ host: isHost(cookies) }, 'media:edit'))
		return json({ error: 'only the host can look for new files' }, { status: 403 });
	const app = getApp();
	await app.rescanLibrary();
	return json({ files: app.localLibrary.count(), added: app.localLibrary.addedSinceLastLook() });
};
