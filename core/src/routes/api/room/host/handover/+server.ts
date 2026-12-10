// D-02: POST /api/room/host/handover { to } (C-11 Make host): the host, or anyone while the room has none, invites one
// person to be host. See docs/SERVER.md#the-room-host.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { joinedSingerId } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { sendInvite } from '$lib/server/rooms/handover';

export const POST: RequestHandler = async ({ cookies, request }) => {
	const singerId = joinedSingerId(cookies);
	if (!singerId) return apiFail(401, 'not_joined');
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const r = sendInvite(getApp(), singerId, body.to);
	return r.ok ? apiOk(r.data) : apiFail(r.status, r.code);
};
