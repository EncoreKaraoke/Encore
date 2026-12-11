// D-46 POST /api/admin/library/remake-bulk { stemsModel: string | null } -> ApiOk<{ batchId, queued }> (A-11): re-make
// the sound of every song in one preview group (`null` = every older model) with the box's upgrade model, in one
// request, queued behind the songs people picked. `400` for a model that is no group. Admin only (D-03).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { requestRemake } from '$lib/server/jobs/process';
import { bulkRemakeGroups } from '$lib/server/media/admin-library-app';
import { ulid, type RemakeBulkAnswer } from '$lib/contract';

export const POST: RequestHandler = async ({ request, cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const asked = body.stemsModel;
	if (asked !== null && (typeof asked !== 'string' || !asked)) return apiFail(400, 'bad_request');
	const app = getApp();
	const groups = bulkRemakeGroups(app);
	const picked = asked === null ? groups : groups.filter((g) => g.oldModel.id === asked);
	if (asked !== null && !picked.length) return apiFail(400, 'bad_request');

	const { upgradeEngine: engine, upgradeModel: model } = app.settings.getProfile().stems;
	let queued = 0;
	for (const m of picked.flatMap((g) => g.songs)) {
		const before = app.jobs.findLive(m.id, 'stems-remake');
		const job = requestRemake(m, { jobs: app.jobs, now: () => app.now() }, 'stems-remake', { engine, model });
		if (job.id !== before?.id) queued++;
	}
	app.workerHub.dispatch();
	// shortcut: the batch id names this request only; nothing groups the jobs by it until A-11 shows a batch's progress.
	const answer: RemakeBulkAnswer = { batchId: ulid(app.now()), queued };
	return apiOk(answer);
};
