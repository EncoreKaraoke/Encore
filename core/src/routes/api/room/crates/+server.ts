// D-09 GET  /api/room/crates?for=browse|feature -> ApiOk<CrateSummary[]>: Discover's crates (browse: visible with 3+
//      ready), or H-10's sheet (feature: every non-hidden crate, for someone who may edit crates). Joined.
// D-09 POST /api/room/crates { name, phase? } -> ApiOk<CrateSummary>: a new empty crate. canRoom('crates').
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { asJoined } from '$lib/server/crates/http';
import { cratesFor, isPhase, roomCrates, summaryOf } from '$lib/server/crates/service';
import { playlistName } from '$lib/server/playlists/service';

export const GET: RequestHandler = (event) =>
	asJoined(event, 'read', (app, _singerId, canEdit) => {
		const mode = event.url.searchParams.get('for') ?? 'browse';
		if (mode !== 'browse' && mode !== 'feature') return apiFail(400, 'bad_request');
		return apiOk(cratesFor(roomCrates(app), mode, canEdit));
	});

export const POST: RequestHandler = (event) =>
	asJoined(event, 'write', async (app, singerId) => {
		const body = await readJsonBody(event.request);
		// The same 1–24 UTF-16 units as a playlist name (D-08).
		const name = playlistName(body.name);
		if (name === null || (body.phase !== undefined && !isPhase(body.phase))) return apiFail(400, 'bad_request');
		const row = app.crates.create(app.activeRoomId, name, body.phase ?? null, singerId, app.now());
		return apiOk(summaryOf(app, row.id));
	});
