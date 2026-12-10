// D-02/D-40: PUT /api/room/host/locks { locks, all } (C-23 switches): the host locks exactly these room controls, and
// Lock everything is a flag that keeps them. `all` is required. The host only. See docs/SERVER.md#the-room-host.
import type { RequestHandler } from '@sveltejs/kit';
import { readJsonBody } from '$lib/server/http/json-body';
import { hostWrite } from '$lib/server/rooms/host-http';
import { setLocks } from '$lib/server/rooms/host-service';

export const PUT: RequestHandler = (event) =>
	hostWrite(event, async (app, singerId) => {
		const body = await readJsonBody(event.request);
		if (!body) return { ok: false, status: 400, code: 'bad_request' } as const;
		return setLocks(app, singerId, body);
	});
