// D-02/D-40: POST /api/room/host { restore? } (C-22 Take host, and the Undo of Stop being host within 5 s), POST
// { takeover: true } (#6162, after an unanswered 2:00 ask) and DELETE /api/room/host (C-23 Stop being host). The host
// is the phone that took it (DL-OWN-05), and taking host locks nothing. See docs/SERVER.md#the-room-host.
import type { RequestHandler } from '@sveltejs/kit';
import { readJsonBody } from '$lib/server/http/json-body';
import { hostWrite } from '$lib/server/rooms/host-http';
import { stopHost, takeHost, takeOver } from '$lib/server/rooms/host-service';

export const POST: RequestHandler = (event) =>
	hostWrite(event, async (app, singerId) => {
		// An empty body is a plain Take host.
		const { request } = event;
		const body = request?.headers.get('content-type') ? await readJsonBody(request) : {};
		if (!body) return { ok: false, status: 400, code: 'bad_request' } as const;
		// The takeover needs this phone's kept device to name the session's person: a copied session cookie is not them.
		if (body.takeover === true) return takeOver(app, singerId, !!event.locals.caller.person);
		return takeHost(app, singerId, body.restore);
	});

export const DELETE: RequestHandler = (event) => hostWrite(event, (app, singerId) => stopHost(app, singerId));
