// D-39: GET /api/room/ended -> ApiOk<EndedView>, a cold load of /ended (S-07, H-09's Night saved). Answered from the
// night record for the `encore_singer` or `encore_device` cookie of someone who was in that night, up to 12 h after it
// ended; `404 not_found` otherwise (S-03). See docs/SERVER.md#end-the-night.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { endedFor } from '$lib/server/nights/ended';

export const GET: RequestHandler = async ({ cookies, request, url }) => {
	const view = endedFor(getApp(), cookies, { request, url });
	if (!view) return apiError(404, 'not_found');
	const res = apiOk(view);
	// One person's own songs: never a shared cache's.
	res.headers.set('cache-control', 'private, no-store');
	return res;
};
