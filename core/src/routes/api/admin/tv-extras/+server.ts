// D-48 (A-25): GET /api/admin/tv-extras -> ApiOk<{ defs, state }>, the catalogue and the box's switches. Admin only.
// See docs/SERVER.md#tv-extras.
import { json, type RequestHandler } from '@sveltejs/kit';
import type { ApiOk } from '$lib/contract';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { tvExtrasOf } from '$lib/server/tv-extras';

export const GET: RequestHandler = ({ cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const extras = tvExtrasOf(getApp());
	const data = extras.admin();
	return json({ ok: true, rev: extras.rev, data } satisfies ApiOk<typeof data>);
};
