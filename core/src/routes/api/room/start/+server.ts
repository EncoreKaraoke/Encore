// D-39 (H-03): POST /api/room/start {} -> ApiOk<{ startedAt }>, Start the party. Joined, not `canRoom`: the
// checklist stays open under every lock (R4B-07). A second Start is 409 stale (the client takes it as success); a
// Start inside End the night's window is 410 room_ended. See docs/SERVER.md#party-lifecycle.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readOptionalJson } from '$lib/server/http/json-body';
import { startParty } from '$lib/server/nights/night-end';

export const POST: RequestHandler = async ({ cookies, request }) => {
	if (!joinedSingerId(cookies)) return apiError(401, 'not_joined');
	const body = await readOptionalJson(request);
	if (!body || Object.keys(body).length) return apiError(400, 'bad_request');
	const started = startParty(getApp());
	if (!started.ok) return apiError(started.code === 'stale' ? 409 : 410, started.code);
	return apiOk({ startedAt: started.startedAt });
};
