// #6222: PUT /api/room/people/{singerId}/grants { controls } (C-11 "Sam can"): the host lets one person use exactly
// these controls (`skip`, `sound`) through a lock. The host only, from the session (hostWrite): a guest is
// `403 forbidden`, and a phone not joined or an admin session alone `401 not_joined` (API-07). See
// docs/SERVER.md#per-person-grants.
import type { RequestHandler } from '@sveltejs/kit';
import { readJsonBody } from '$lib/server/http/json-body';
import { hostWrite } from '$lib/server/rooms/host-http';
import { setGrants } from '$lib/server/rooms/host-service';

export const PUT: RequestHandler = (event) =>
	hostWrite(event, async (app, singerId) => {
		const body = await readJsonBody(event.request);
		if (!body) return { ok: false, status: 400, code: 'bad_request' } as const;
		return setGrants(app, singerId, event.params.singerId ?? '', body);
	});
