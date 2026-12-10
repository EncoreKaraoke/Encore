// POST /api/process — { mediaId } -> request stem-separation for a song. Requires a joined singer (no anonymous compute). Flips the media to a processing `file` so rotation holds its slot, enqueues the stems job (dedup: two requests → one job), and broadcasts an initial media:status.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { joinedSinger } from '$lib/server/host-gate';
import { apiFail } from '$lib/server/http/api';
import { processState, type ProcessState } from '$lib/server/jobs/process';
import type { ErrorCode } from '$lib/contract';
import { processRefusal, startProcess, stemsPresent } from '$lib/server/jobs/start-process';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';

/** A refusal's code: a metadata-only source can't be made, the cap is a limit; the song playing is `stale`. */
const REFUSED_CODE: Partial<Record<ProcessState, ErrorCode>> = {
	unknown: 'not_found',
	'not-processable': 'cant_make',
	'over-limit': 'rate_limited'
};

export const POST: RequestHandler = async ({ request, cookies }) => {
	const app = getApp();
	const singer = joinedSinger(cookies);
	if (!singer) return apiFail(401, 'not_joined');

	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const mediaId = requiredString(body, 'mediaId');
	if (!mediaId) return apiFail(400, 'bad_request');
	// With a durable catalog, "already processed" is the common happy path (a song separated on a previous night), not an error — answer 200 so the phone shows "ready" instead of a red toast. getSettings is passed to BOTH processState (the over-limit check, against the configured cap) and requestProcess (to choose the fetcher via needsFetch) — one dependency, so neither path can drift from the deployment's actual settings. getJobSettings() carries both: the cap is the box's, the fetcher the model profile's.
	const getSettings = () => app.settings.getJobSettings();
	// Checked once here because the store is async: a `ready` song whose stems were evicted must be made again.
	const present = await stemsPresent(app, mediaId);
	const state = processState(
		mediaId,
		{ mediaById: app.mediaById, state: app.state, jobs: app.jobs, getSettings, stemsOnDisk: () => present },
		singer.id
	);
	if (state === 'ready') {
		app.publish({ type: 'media:status', mediaId, status: 'ready', pct: 100 });
		return json({ alreadyReady: true, job: null });
	}
	// A song this box doesn't know is 404, as on every other route that takes a mediaId (XR-API-04).
	if (state === 'unknown') return apiFail(404, 'not_found');
	// On the envelope, so the phone reads the code and `detail.reason` (XR-API-01, -04); the words stay the hub's.
	const refused = processRefusal(app, state);
	if (refused)
		// The cap clears as one of the singer's songs finishes, so it is retryable as every other 429 is.
		return apiFail(refused.status, REFUSED_CODE[state] ?? 'stale', state === 'over-limit', undefined, {
			reason: refused.reason ?? state
		});
	const job = await startProcess(app, mediaId, singer.id, present);
	if (!job) return apiFail(409, 'stale', false, undefined, { reason: 'not-started' });
	return json({ job: { id: job.id, mediaId, status: job.status } });
};
