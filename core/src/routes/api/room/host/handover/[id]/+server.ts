// D-40: DELETE /api/room/host/handover/{id} (C-23 Cancel): the host who sent the invite takes it back; the invitee
// gets `host.invite-cancelled` and both phones' state clears. See docs/SERVER.md#the-room-host.
import type { RequestHandler } from '@sveltejs/kit';
import { hostWrite } from '$lib/server/rooms/host-http';
import { cancelInvite } from '$lib/server/rooms/handover';

export const DELETE: RequestHandler = ({ cookies, params }) =>
	hostWrite(cookies, (app, singerId) => cancelInvite(app, singerId, params.id ?? ''));
