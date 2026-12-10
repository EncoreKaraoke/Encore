// D-09 GET  /api/room/crates?for=browse|feature -> ApiOk<CrateSummary[]>: Discover's crates (browse: visible with 3+
//      ready), or H-10's sheet (feature: every non-hidden crate, for someone who may edit crates). Joined.
// D-09 POST /api/room/crates { name, phase? } -> ApiOk<CrateSummary>: a new empty crate. canRoom('crates'); 60 a
//      minute per singer (429), and 200 per room (403 forbidden, `detail.limit`).
import { json, type RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { asJoined } from '$lib/server/crates/http';
import {
	allCrates,
	createRefusal,
	cratesFor,
	isPhase,
	roomCrates,
	ROOM_CRATE_CEILING,
	summaryOf
} from '$lib/server/crates/service';
import { playlistName } from '$lib/server/playlists/service';

export const GET: RequestHandler = (event) =>
	asJoined(event, 'read', (app, singerId, canEdit) => {
		// D-42 C-12: `?all=1` is every crate, hidden and under 3 ready too, for any joined person (read-only when
		// `crates` is locked), featured first then the room's order.
		if (event.url.searchParams.get('all') === '1') return apiOk(allCrates(roomCrates(app, singerId)));
		const mode = event.url.searchParams.get('for') ?? 'browse';
		if (mode !== 'browse' && mode !== 'feature') return apiFail(400, 'bad_request');
		return apiOk(cratesFor(roomCrates(app, singerId), mode, canEdit));
	});

export const POST: RequestHandler = (event) =>
	asJoined(event, 'write', async (app, singerId) => {
		const body = await readJsonBody(event.request);
		if (!body) return apiFail(400, 'bad_request');
		// The same 1–24 UTF-16 units as a playlist name (D-08).
		const name = playlistName(body.name);
		if (name === null || (body.phase !== undefined && !isPhase(body.phase))) return apiFail(400, 'bad_request');
		const refused = createRefusal(app, singerId);
		if (refused === 'rate_limited') return apiFail(429, 'rate_limited', true, { 'Retry-After': '60' });
		if (refused === 'ceiling')
			return json(
				{ ok: false, code: 'forbidden', retryable: false, detail: { limit: String(ROOM_CRATE_CEILING) } },
				{ status: 403 }
			);
		const row = app.crates.create(app.activeRoomId, name, body.phase ?? null, singerId, app.now());
		return apiOk(summaryOf(app, row.id, singerId));
	});
