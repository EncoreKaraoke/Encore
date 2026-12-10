// D-09 GET    /api/room/crates/{id} -> ApiOk<Crate>. Joined; someone who may not edit crates gets 404 for a hidden
//        crate or one under 3 ready, so G-08 shows S-03. `?all=1` (C-13, as C-12's list) is any crate for any joined
//        person, read-only when `crates` is locked (#4939).
// D-09 PATCH  /api/room/crates/{id} { name?, phase?, hidden?, order? } -> ApiOk<CrateSummary>. canRoom('crates').
// D-09 DELETE /api/room/crates/{id} -> ApiOk<{ undo }>: back within 10 s through …/restore. canRoom('crates').
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { asJoined } from '$lib/server/crates/http';
import { browsable, byOf, crateOf, deleteCrate, isPhase, summaryOf, withSung } from '$lib/server/crates/service';
import type { CratePatch } from '$lib/server/crates/repository';
import { unfeatureIf } from '$lib/server/crates/featured';
import { playlistName } from '$lib/server/playlists/service';

export const GET: RequestHandler = (event) =>
	asJoined(event, 'read', (app, singerId, canEdit) => {
		const row = app.crates.get(app.activeRoomId, event.params.id ?? '');
		const crate = row && crateOf(app, row, singerId);
		const all = event.url.searchParams.get('all') === '1';
		return crate && (all || canEdit || browsable(crate)) ? apiOk(withSung(app, crate)) : apiFail(404, 'not_found');
	});

/** The patch a body asks for, or null when any field is malformed. */
function patchOf(body: Record<string, unknown>): CratePatch | null {
	const p: CratePatch = {};
	if (body.name !== undefined) {
		const name = playlistName(body.name);
		if (name === null) return null;
		p.name = name;
	}
	if (body.phase !== undefined) {
		if (body.phase !== null && !isPhase(body.phase)) return null;
		p.phase = body.phase;
	}
	if (body.hidden !== undefined) {
		if (typeof body.hidden !== 'boolean') return null;
		p.hidden = body.hidden;
	}
	if (body.order !== undefined) {
		if (!Number.isInteger(body.order) || (body.order as number) < 0) return null;
		p.order = body.order as number;
	}
	return p;
}

export const PATCH: RequestHandler = (event) =>
	asJoined(event, 'write', async (app, singerId) => {
		const body = await readJsonPatch(event.request);
		const patch = body && patchOf(body);
		if (!patch) return apiFail(400, 'bad_request');
		const row = app.crates.patch(app.activeRoomId, event.params.id ?? '', patch, app.now());
		if (!row) return apiFail(404, 'not_found');
		// Hiding the featured crate stops featuring it: one room.patch to every phone and the TV.
		if (row.hidden && unfeatureIf(app, row.id)) app.roomChanged?.();
		return apiOk(summaryOf(app, row.id, singerId));
	});

export const DELETE: RequestHandler = (event) =>
	asJoined(event, 'write', (app, singerId) => {
		// deleteCrate also stops featuring it, and keeps in its token how to bring that back.
		const gone = deleteCrate(app, event.params.id ?? '');
		if (!gone) return apiFail(404, 'not_found');
		const by = byOf(app, singerId)!;
		app.roomChanged?.({
			key: 'notice.crate',
			by,
			what: 'delete',
			name: gone.row.name,
			at: new Date(app.now()).toISOString()
		});
		return apiOk({ undo: gone.undo });
	});
