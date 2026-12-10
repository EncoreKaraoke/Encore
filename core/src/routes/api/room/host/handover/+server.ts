// D-02: POST /api/room/host/handover { to } (C-11 Make host): the host, or anyone while the room has none, invites one
// person to be host, under the host write cap, so a hostless room's guests can't flood a phone with invites (#5036).
// See docs/SERVER.md#the-room-host.
import type { RequestHandler } from '@sveltejs/kit';
import { readJsonBody } from '$lib/server/http/json-body';
import { hostWrite } from '$lib/server/rooms/host-http';
import { sendInvite } from '$lib/server/rooms/handover';

export const POST: RequestHandler = (event) =>
	hostWrite(event, async (app, singerId) => {
		const body = await readJsonBody(event.request);
		return body ? sendInvite(app, singerId, body.to) : { ok: false, status: 400, code: 'bad_request' };
	});
