// D-46 GET /api/admin/library?q=&show=all|problem|making|kept&cursor= -> ApiOk<LibraryPage> (A-11): every song on the
// box, 50 a page in title order, `total` over the filter. Admin only (D-03). See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { LIBRARY_SHOWS, libraryPage, offsetOf } from '$lib/server/media/admin-library';
import { adminLibraryDeps } from '$lib/server/media/admin-library-app';

export const GET: RequestHandler = async ({ cookies, url, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const show = LIBRARY_SHOWS.find((s) => s === (url.searchParams.get('show') ?? 'all'));
	const offset = offsetOf(url.searchParams.get('cursor'));
	if (!show || offset === null) return apiFail(400, 'bad_request');
	return apiOk(await libraryPage(adminLibraryDeps(getApp()), { q: url.searchParams.get('q') ?? '', show, offset }));
};
