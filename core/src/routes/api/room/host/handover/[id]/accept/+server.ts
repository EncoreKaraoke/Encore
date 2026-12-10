// D-02: POST /api/room/host/handover/{id}/accept (C-25): the invitee becomes host, under the host write cap (#5036).
// See docs/SERVER.md#the-room-host.
import type { RequestHandler } from '@sveltejs/kit';
import { hostWrite } from '$lib/server/rooms/host-http';
import { answerInvite } from '$lib/server/rooms/handover';

export const POST: RequestHandler = (event) =>
	hostWrite(event, (app, singerId) => answerInvite(app, singerId, event.params.id ?? '', 'accept'));
