// D-13/D-46: PUT /api/admin/box-warnings/{checkId}/hidden { hidden, restore? } -> hide or show a box check for the
// room, from Admin home (A-06). Showing one answers a signed `restore`; re-hiding with it within 10 s puts back who
// hid it and when, so an admin's Undo never puts their name on the host's skip. Admin only. See
// docs/SERVER.md#setup-checks.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { requireAdmin } from '$lib/server/host-gate';
import { hideForRoom, joinedRef, showForRoom } from '$lib/server/checks/http';
import { isBoxCheck, isCheckId, type PersonRef } from '$lib/contract';

const RESTORE_USE = 'box-warning.restore';
const RESTORE_MS = 10_000;

interface Restore {
	id: string;
	by: PersonRef;
	at: string;
}

const isRef = (v: unknown): v is PersonRef =>
	!!v && typeof v === 'object' && typeof (v as PersonRef).singerId === 'string';

export const PUT: RequestHandler = async ({ cookies, params, request, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const id = params.id;
	if (!isCheckId(id) || !isBoxCheck(id)) return apiFail(404, 'not_found');
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const { hidden, restore } = body;
	if (typeof hidden !== 'boolean') return apiFail(400, 'bad_request');

	if (!hidden) {
		const was = app.checks.marks.marks(app.activeRoomId).get(id)?.hidden;
		await showForRoom(app, id);
		if (!was) return apiOk({});
		const r: Restore = { id, by: was.by, at: new Date(was.at).toISOString() };
		return apiOk({ restore: { by: r.by, at: r.at, sig: app.signer.sign(RESTORE_USE, r, RESTORE_MS) } });
	}

	if (restore !== undefined) {
		const r = restore as Partial<Restore> & { sig?: unknown };
		if (!isRef(r.by) || typeof r.at !== 'string') return apiFail(400, 'bad_request');
		const ok = app.signer.take<Restore>(
			r.sig,
			RESTORE_USE,
			(d) => d.id === id && d.at === r.at && JSON.stringify(d.by) === JSON.stringify(r.by)
		);
		if (!ok) return apiFail(410, 'undo_expired');
		await hideForRoom(app, id, ok.by, Date.parse(ok.at));
		return apiOk({});
	}
	// shortcut: an admin signed in without a phone in the room has no singer; the TV names nobody until D-45 gives
	// the admin a PersonRef of their own.
	await hideForRoom(app, id, joinedRef(locals.caller) ?? { singerId: '' }, app.now());
	return apiOk({});
};
