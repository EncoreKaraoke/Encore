// POST /api/admin/library/{mediaId}/remake { what?: 'sound' | 'lyrics' | 'auto', using?: RemakeUsing } (D-15 B9, D-46)
// -> ApiOk<{ jobId, held }>: make the song's sound or lyrics again, the old version playing until the new is in.
// `using` runs it on the profile's model, the best a connected worker reported, only one saved worker, or one stems
// pair; `held` = no connected worker can take it yet. Admin only. See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { librarySong } from '$lib/server/media/library-manage';
import { requestRemake } from '$lib/server/jobs/process';
import { isUsingRefusal, pinFor } from '$lib/server/jobs/remake-using';
import type { RemakeAnswer } from '$lib/contract';

export const POST: RequestHandler = async ({ request, cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const body = await readJsonBody(request);
	// shortcut: 'auto' remakes the sound; let it choose sound or lyrics from what the song needs once the A-11 sheet
	// says which it means.
	const asked = body.what ?? 'sound';
	if (asked !== 'sound' && asked !== 'lyrics' && asked !== 'auto')
		return adminError(400, "what must be 'sound', 'lyrics' or 'auto'");
	const what = asked === 'lyrics' ? 'lyrics' : 'sound';
	const m = librarySong(app, params.mediaId ?? '');
	if (!m) return adminError(404, 'unknown media');
	// The aligner times words against the vocals stem; a song with none has nothing to time them on.
	if (what === 'lyrics' && !m.vocalsRef) return adminError(409, 'this song has no vocals to time lyrics against');
	const pin = pinFor(body.using, what, {
		workers: app.workers.list(),
		isSaved: (workerId) => !!app.savedWorkers.get(workerId)
	});
	if (isUsingRefusal(pin)) return adminError(pin.status, pin.message);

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
