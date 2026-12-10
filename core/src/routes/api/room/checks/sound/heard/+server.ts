// D-13: POST /api/room/checks/sound/heard { heard } -> the answer to "Did you hear the test sound on the TV?". Anyone
// joined may answer, under every lock (R4B-07). See docs/SERVER.md#setup-checks.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { callerOf } from '$lib/server/checks/http';

export const POST: RequestHandler = async ({ cookies, request }) => {
	const app = getApp();
	if (!callerOf(app, cookies)) return apiFail(401, 'not_joined');
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const { heard } = body;
	if (typeof heard !== 'boolean') return apiFail(400, 'bad_request');
	// Untested (no chime yet, or a new output since): 409, so a stale page reads the check again (#5034).
	if (!app.checks.soundHeard(heard)) return apiFail(409, 'stale');
	await app.checks.refresh(app);
	return apiOk({});
};
