// D-14: POST /api/room/checks/{id}/ask -> Ask the admin about a box check that is not ready. Anyone joined; one ask per
// check per night, a second moves who and when; once per check every 5 s. See docs/SERVER.md#setup-checks.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { askAdmin, joinedRef } from '$lib/server/checks/http';
import { RECHECK_EVERY_MS } from '$lib/server/checks/service';
import { isBoxCheck, isCheckId } from '$lib/contract';

export const POST: RequestHandler = async ({ locals, params }) => {
	const app = getApp();
	const by = joinedRef(locals.caller);
	if (!by) return apiFail(401, 'not_joined');
	const id = params.id;
	if (!isCheckId(id)) return apiFail(404, 'not_found');
	// Only a box check has an admin to ask (its fix is `admin.ask`).
	if (!isBoxCheck(id)) return apiFail(403, 'forbidden');
	// The last built list (built once if nothing has yet), so the one rebuild is the ask's own, below.
	const built = app.checks.list().length ? app.checks.list() : await app.checks.refresh(app);
	if (built.find((c) => c.id === id)?.state === 'ready') return apiFail(409, 'stale');
	const at = app.now();
	if (!app.checks.mayAskAdmin(id, at))
		return apiFail(429, 'rate_limited', true, { 'retry-after': String(RECHECK_EVERY_MS / 1000) });
	await askAdmin(app, id, by, at);
	return apiOk({ askedAt: new Date(at).toISOString() });
};
