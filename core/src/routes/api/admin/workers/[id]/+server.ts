// D-15 B1 PATCH /api/admin/workers/{id} {name} (1-24 chars, trimmed) and DELETE (Forget, refused 409 while it is
// online) -> ApiOk<{ undo, undoMs }>: D-46's signed Undo, taken by POST …/restore inside 10 s. Admin only (D-03).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { FORGET_UNDO_MS, FORGET_USE, WORKER_NAME_MAX, type ForgetUndo } from '$lib/server/jobs/saved-workers';
import { codePoints } from '$lib/server/secret-text';

export const PATCH: RequestHandler = async ({ request, cookies, params, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const { name } = body;
	const trimmed = typeof name === 'string' ? name.trim() : '';
	if (!trimmed || codePoints(trimmed) > WORKER_NAME_MAX) return apiFail(400, 'bad_request');
	return getApp().savedWorkers.rename(params.id ?? '', trimmed) ? apiOk({ name: trimmed }) : apiFail(404, 'not_found');
};

export const DELETE: RequestHandler = async ({ cookies, params, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const app = getApp();
	const id = params.id ?? '';
	if (!app.savedWorkers.get(id)) return apiFail(404, 'not_found');
	if (app.workers.get(id)) return apiFail(409, 'stale');
	const at = app.now();
	app.savedWorkers.forget(id, at);
	// Its held remakes go to whichever worker routing picks, rather than wait for a worker that is gone (D-15 B9).
	if (app.jobs.unpinWorker(id) > 0) app.workerHub.dispatch();
	// D-46: hidden now, deleted once the Undo window is over (a restart in between deletes it at boot).
	// This app's store, as set: whichever app is current when it fires may be another (#3836).
	const { savedWorkers } = app;
	setTimeout(() => savedWorkers.purge(at), FORGET_UNDO_MS).unref?.();
	const undo = app.signer.sign(FORGET_USE, { id } satisfies ForgetUndo, FORGET_UNDO_MS);
	return apiOk({ undo, undoMs: FORGET_UNDO_MS });
};
