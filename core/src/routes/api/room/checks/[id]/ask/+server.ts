// D-14: POST /api/room/checks/{id}/ask -> ApiOk<{ askedAt }>, Ask the admin about a box problem. Anyone joined, under
// every lock (H-04). One ask per check: asking again replaces who and when, and brings a seen ask back to Needs you.
// The check stays Not ready, carrying `askedAdmin`. See docs/SERVER.md#setup-checks.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { callerOf } from '$lib/server/checks/http';
import { askItemId } from '$lib/server/checks/needs-you';
import { isBoxCheck, isCheckId } from '$lib/contract';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const app = getApp();
	const by = callerOf(app, cookies);
	if (!by) return apiFail(401, 'not_joined');
	const id = params.id;
	if (!isCheckId(id)) return apiFail(404, 'not_found');
	// Only a box problem has an admin to ask; the room fixes every other check itself.
	if (!isBoxCheck(id)) return apiFail(400, 'bad_request');
	const at = app.now();
	app.checks.marks.ask(app.activeRoomId, id, { by, at });
	app.checks.seen.unsee(askItemId(id));
	const check = (await app.checks.refresh(app)).find((c) => c.id === id);
	// A check that is ready has nothing to ask about: the rebuild already forgot the ask.
	if (!check?.askedAdmin) return apiFail(409, 'stale');
	return apiOk({ askedAt: check.askedAdmin.at });
};
