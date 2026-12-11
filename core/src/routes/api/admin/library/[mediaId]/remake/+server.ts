// POST /api/admin/library/{mediaId}/remake { what?: 'sound' | 'lyrics' | 'auto', using?: RemakeUsing } (D-15 B9, D-46)
// -> ApiOk<{ jobId, held }>: make the song's sound or lyrics again, the old version playing until the new is in.
// `using` runs it on the profile's model, the best a connected worker reported, only one saved worker, or one stems
// pair; `held` = no connected worker can take it yet. Admin only. See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { waitingSurprise } from '$lib/server/media/admin-library-app';
import { librarySong } from '$lib/server/media/library-manage';
import { requestRemake } from '$lib/server/jobs/process';
import { isUsingRefusal, pinFor } from '$lib/server/jobs/remake-using';
import type { RemakeAnswer } from '$lib/contract';

export const POST: RequestHandler = async ({ request, cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const asked = body.what ?? 'sound';
	if (asked !== 'sound' && asked !== 'lyrics' && asked !== 'auto') return apiFail(400, 'bad_request');
	const m = librarySong(app, params.mediaId ?? '');
	if (!m || waitingSurprise(app, m.id)) return apiFail(404, 'not_found');
	// 'auto' is what the song needs: its words when it has a vocals stem and no timed lyrics, else its sound.
	const what = asked === 'lyrics' || (asked === 'auto' && !!m.vocalsRef && !m.lyricsRef) ? 'lyrics' : 'sound';
	// The aligner times words against the vocals stem; a song with none has nothing to time them on.
	if (what === 'lyrics' && !m.vocalsRef) return apiFail(409, 'stale', false, undefined, { reason: 'no-vocals' });
	const pin = pinFor(body.using, what, {
		workers: app.workers.list(),
		isSaved: (workerId) => !!app.savedWorkers.get(workerId)
	});
	if (isUsingRefusal(pin)) return apiFail(pin.status, pin.status === 404 ? 'not_found' : 'bad_request');

	const job = requestRemake(
		m,
		{ jobs: app.jobs, now: () => app.now() },
		what === 'sound' ? 'stems-remake' : 'align-remake',
		pin
	);
	app.workerHub.dispatch();
	const answer: RemakeAnswer = { jobId: job.id, held: job.status === 'queued' && app.workerHub.held(job) };
	return apiOk(answer);
};
