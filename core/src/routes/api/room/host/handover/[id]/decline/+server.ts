// D-02: POST /api/room/host/handover/{id}/decline (C-25). See docs/SERVER.md#the-room-host.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { joinedSingerId } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { answerInvite } from '$lib/server/rooms/handover';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const singerId = joinedSingerId(cookies);
	if (!singerId) return apiFail(401, 'not_joined');
	const r = answerInvite(getApp(), singerId, params.id ?? '', 'decline');
	return r.ok ? apiOk(r.data) : apiFail(r.status, r.code);
};
