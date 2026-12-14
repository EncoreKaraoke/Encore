// D-09 POST /api/room/crates/{id}/restore { undo } -> ApiOk<CrateSummary>: Undo a delete within 10 s, items and
// place included. An expired, used, forged or another crate's token answers 410 undo_expired. canRoom('crates').
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { asJoined } from '$lib/server/crates/http';
import { summaryOf } from '$lib/server/crates/service';
import { restoreCrate } from '$lib/server/crates/featured';

export const POST: RequestHandler = (event) =>
	asJoined(event, 'write', async (app, singerId) => {
		const body = await readJsonBody(event.request);
		if (!body) return apiFail(400, 'bad_request');
		const { undo } = body;
		if (typeof undo !== 'string' || !undo) return apiFail(400, 'bad_request');
		const row = restoreCrate(app, event.params.id ?? '', undo);
		return row ? apiOk(summaryOf(app, row.id, singerId)) : apiFail(410, 'undo_expired');
	});
