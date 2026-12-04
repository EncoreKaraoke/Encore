// POST /api/admin/accounts/:personId/undo — cancel an account delete still in its window. Host only.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { accountDeletes } from '$lib/server/people/admin';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	if (!accountDeletes(getApp()).undo(params.personId ?? '')) return apiError(410, 'undo_expired');
	return json({ ok: true });
};
