// D-48 (A-25): GET /api/admin/tv-extras -> ApiOk<TvExtrasAdmin>, the catalogue, the box's switches, and the screens
// A-25 names (§7's amend). Admin only. See docs/SERVER.md#tv-extras.
import { json, type RequestHandler } from '@sveltejs/kit';
import type { ApiOk, TvExtrasAdmin } from '$lib/contract';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { tvExtrasOf, withScreens } from '$lib/server/tv-extras';

export const GET: RequestHandler = ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const extras = tvExtrasOf(app);
	const data = withScreens(extras.admin(), app.screens?.list() ?? [], (id) => extras.nameOf(id));
	return json({ ok: true, rev: extras.rev, data } satisfies ApiOk<TvExtrasAdmin>);
};
