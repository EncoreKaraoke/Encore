// D-40: POST /api/room/host/ask { control } (C-24 "Ask {host}", C-22 with `control: 'host'`): nudges the host's phones
// with `host.asked`. Joined, not the host; one per person per target per 2 minutes (429 cooldown). See
// docs/SERVER.md#the-room-host.
import type { RequestHandler } from '@sveltejs/kit';
import { readJsonBody } from '$lib/server/http/json-body';
import { hostWrite } from '$lib/server/rooms/host-http';
import { askHost } from '$lib/server/rooms/host-service';

export const POST: RequestHandler = ({ cookies, request }) =>
	hostWrite(cookies, async (app, singerId) => askHost(app, singerId, (await readJsonBody(request)).control));
