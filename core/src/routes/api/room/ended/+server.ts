// D-39 (S-07, H-09): GET /api/room/ended -> ApiOk<EndedView>, a cold load of /ended from the night record. Its
// `encore_singer` or `encore_device` cookie must be someone who was in that night; 404 not_found otherwise (S-03).
// See docs/SERVER.md#party-lifecycle.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { endedViewOf } from '$lib/server/nights/ended-view';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const view = endedViewOf(getApp(), { cookies, locals });
	return view ? apiOk(view) : apiError(404, 'not_found');
};
