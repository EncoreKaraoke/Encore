// D-39: POST /api/room/start {} -> ApiOk<{ startedAt }>, Start the party (H-03) and Start the party anyway. Joined,
// not `canRoom`: the checklist stays open under every lock (R4B-07). A second start is `409 stale`, which the client
// treats as success. See docs/SERVER.md#end-the-night.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readOptionalBody } from '$lib/server/http/json-body';
import { startParty } from '$lib/server/nights/night-end';
import { isEmptyRequest, type StartResult } from '$lib/contract/night';

export const POST: RequestHandler = async ({ cookies, request }) => {
	const app = getApp();
	if (!isEmptyRequest(await readOptionalBody(request))) return apiError(400, 'bad_request');
	if (!joinedSingerId(cookies)) return apiError(401, 'not_joined');
	const started = startParty(app);
	if (!started.ok) return apiError(started.status, started.code, started.detail);
	return apiOk({ startedAt: started.startedAt } satisfies StartResult);
};
