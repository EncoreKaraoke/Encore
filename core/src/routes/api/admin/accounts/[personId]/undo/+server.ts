// POST /api/admin/accounts/:personId/undo — cancel an account delete still in its window. Host only.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { can } from '$lib/server/capabilities';
import { getApp } from '$lib/server/app';
import { isHost } from '$lib/server/host-gate';
import { accountDeletes } from '$lib/server/people/admin';

export const POST: RequestHandler = async ({ cookies, params }) => {
	if (!can({ host: isHost(cookies) }, 'people:reset'))
		return json({ error: 'only the host can do this' }, { status: 403 });
	if (!accountDeletes(getApp()).undo(params.personId ?? ''))
		return json({ error: 'too late; that account is gone' }, { status: 409 });
	return json({ ok: true });
};
