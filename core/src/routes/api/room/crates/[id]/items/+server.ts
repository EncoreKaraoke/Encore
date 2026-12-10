// D-09/D-42 PUT /api/room/crates/{id}/items { op: add | add-many | remove | move | undo } -> ApiOk<{ items, undo }>.
// canRoom('crates'). A single `add` of a song already in the crate is 409 duplicate; `add-many` (at most 50) skips it.
// `undo` spends an item op's token (410 undo_expired when spent, expired or another crate's).
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { asJoined } from '$lib/server/crates/http';
import { applyItemsOp, parseItemsOp } from '$lib/server/crates/service';

export const PUT: RequestHandler = (event) =>
	asJoined(event, 'write', async (app, singerId) => {
		const body = await readJsonBody(event.request);
		if (!body) return apiFail(400, 'bad_request');
		const op = parseItemsOp(body);
		if (!op) return apiFail(400, 'bad_request');
		const row = app.crates.get(app.activeRoomId, event.params.id ?? '');
		if (!row) return apiFail(404, 'not_found');
		const r = applyItemsOp(app, row, op, singerId);
		return r.ok ? apiOk({ items: r.items, undo: r.undo }) : apiFail(r.status, r.code);
	});
