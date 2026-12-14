// GET /api/admin/library/sizes (D-03, was /api/library/sizes) -> ApiOk<LibrarySizes>: each ready song's bytes in the media store, plays and Keep. Admin only, and apart from /api/library so guests never download it. See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { inTonightsQueue, librarySizes } from '$lib/server/media/library-manage';
import { retentionCapBytes } from '$lib/server/media/retention';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const ready = app.media.listReady().filter((m) => !app.pendingDeletes.has(m.id));
	// One select for every song's plays and Keep: a query per song held the event loop on a large library (#5441).
	const libraries = app.media.librariesById();
	const sizes = await librarySizes(ready, app.mediaStore, retentionCapBytes(), (id) => libraries.get(id));
	// A remake is silent to the room (the song stays ready), so the song sheet is where the admin hears it failed.
	for (const [mediaId, job] of app.jobs.latestOfType('stems-remake')) {
		const song = sizes.songs[mediaId];
		if (song && job.status === 'failed') song.remakeFailed = job.error ?? 'it stopped';
	}
	for (const [mediaId, job] of app.jobs.latestOfType('align-remake')) {
		const song = sizes.songs[mediaId];
		if (song && job.status === 'failed') song.lyricsRemakeFailed = job.error ?? 'it stopped';
	}
	// A-11's rows lock Delete ahead for a song in tonight's queue, which the delete itself refuses (`inTonightsQueue`).
	for (const [mediaId, song] of Object.entries(sizes.songs))
		if (inTonightsQueue(app.state.entries, mediaId)) song.queued = true;
	return apiOk(sizes);
};
