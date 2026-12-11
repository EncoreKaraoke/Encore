// D-16 GET /api/admin/metrics/queue -> ApiOk<AdminQueue>: what runs now and what waits, and why. Live as the admin
// channel's `admin.queue` deltas (D-45); this is the same read over HTTP. Admin only.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminQueue } from '$lib/server/admin/snapshot';
import { requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	return apiOk(adminQueue(getApp()));
};
