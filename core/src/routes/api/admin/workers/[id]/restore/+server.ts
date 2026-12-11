// D-46 POST /api/admin/workers/{id}/restore { undo } -> ApiOk<{ worker }>: Forget's Undo, inside its 10 s window, with
// its settings as they were. 410 undo_expired after, or for a token not for this worker. Admin only (D-03).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { FORGET_USE, listWorkers, type ForgetUndo } from '$lib/server/jobs/saved-workers';
import { routedSettings } from '$lib/server/admin/snapshot';

export const POST: RequestHandler = async ({ request, cookies, params, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const { undo } = body;
	if (typeof undo !== 'string') return apiFail(400, 'bad_request');
	const app = getApp();
	const id = params.id ?? '';
	const ok = app.signer.take<ForgetUndo>(undo, FORGET_USE, (d) => d.id === id);
	if (!ok || !app.savedWorkers.restore(id)) return apiFail(410, 'undo_expired');
	const busy = new Set(app.jobs.listByStatus('assigned', 'running').map((j) => j.workerId ?? ''));
	const worker = listWorkers(app.savedWorkers, app.workers, busy, routedSettings(app)).find((w) => w.id === id)!;
	return apiOk({ worker });
};
