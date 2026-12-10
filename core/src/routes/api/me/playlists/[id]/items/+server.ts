// D-08 PUT /api/me/playlists/{id}/items PlaylistItemOp (add, remove, move, undo), with `Idempotency-Key: <opId>`
// -> ApiOk<{ items; undo }> (no `undo` for `op: 'undo'`). Owner only: someone else's playlist is 404.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { asCaller } from '$lib/server/playlists/http';
import { itemOp, parseItemOp } from '$lib/server/playlists/items';

export const PUT: RequestHandler = (event) =>
	asCaller(event, 'write', async (app, owner) => {
		const opId = event.request.headers.get('idempotency-key') ?? '';
		const body = await readJsonBody(event.request);
		if (!body) return apiFail(400, 'bad_request');
		const op = parseItemOp(body);
		if (!op || !opId || opId.length > 128) return apiFail(400, 'bad_request');
		const row = app.playlists.get(owner, event.params.id ?? '');
		if (!row) return apiFail(404, 'not_found');
		const r = itemOp(app, owner, row, op, opId);
		if (!r.ok) return apiFail(r.status, r.code);
		return apiOk(r.undo ? { items: r.items, undo: r.undo } : { items: r.items });
	});
