// D-46 GET /api/admin/accounts/{personId} -> ApiOk<AccountDetail> (A-18), 404 not_found (S-03); and DELETE ->
// ApiOk<{ undo, undoMs }>: a kept person and everything theirs, deleted once the 10 s Undo window is over (POST
// ./undo). 409 stale while it or the other side of a merge is still waiting. Admin only. See
// docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { DEVICE_COOKIE, DEVICE_COOKIE_SECURE } from '$lib/server/people/repository';
import {
	ACCOUNT_UNDO_MS,
	ACCOUNT_UNDO_USE,
	accountDeletes,
	accountDetail,
	accountPending,
	type AccountUndo
} from '$lib/server/people/admin';

export const GET: RequestHandler = async ({ cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const device = cookies.get(DEVICE_COOKIE_SECURE) ?? cookies.get(DEVICE_COOKIE);
	const me = app.people.byDevice(device, app.now())?.person.id ?? null;
	const detail = accountDetail(app, params.personId ?? '', me);
	return detail ? apiOk(detail) : apiError(404, 'not_found');
};

export const DELETE: RequestHandler = async ({ cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const personId = params.personId ?? '';
	if (!app.people.exists(personId)) return apiError(404, 'not_found');
	if (accountPending(app, personId)) return apiError(409, 'stale');
	const deletes = accountDeletes(app);
	deletes.schedule(personId);
	// Good for the hold's whole window, grace included, so an Undo tapped as the toast closes still lands (#3835).
	const undo = app.signer.sign(
		ACCOUNT_UNDO_USE,
		{ id: personId, kind: 'delete' } satisfies AccountUndo,
		deletes.windowMs
	);
	return apiOk({ undo, undoMs: ACCOUNT_UNDO_MS });
};
