// D-09 PUT /api/room/crates/{id}/items { op: add | remove | move } -> ApiOk<{ items, undo }>. canRoom('crates').
// A single `add` of a song already in the crate is 409 duplicate. `add-many` and `{ op: 'undo' }` are D-42's.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { asJoined } from '$lib/server/crates/http';
import { applyItemsOp, parseItemsOp } from '$lib/server/crates/service';

export const PUT: RequestHandler = (event) =>
	asJoined(event, 'write', async (app) => {
		const op = parseItemsOp(await readJsonBody(event.request));
		if (!op) return apiFail(400, 'bad_request');
		const row = app.crates.get(app.activeRoomId, event.params.id ?? '');
		if (!row) return apiFail(404, 'not_found');
		const r = applyItemsOp(app, row, op);
		return r.ok ? apiOk({ items: r.items, undo: r.undo }) : apiFail(r.status, r.code);
	});
