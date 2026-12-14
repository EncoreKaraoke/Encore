// D-09 PUT /api/room/featured-crate { crateId: string | null, restore?: boolean } -> ApiOk<{}> (H-10 "Show on every
// phone", C-13 "Feature it"): feature a crate by hand, or stop featuring; every phone and the TV get `room.patch { featuredCrateId }` and a
// `notice.crate`. canRoom('crates'). A hidden crate is refused (400, `detail.reason: 'hidden'`): guests' Discover
// never shows it, so it would be featured but invisible. See docs/SERVER.md#crates.
import { json, type RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { asJoined } from '$lib/server/crates/http';
import { featureByHand, takeRestore } from '$lib/server/crates/featured';
import { byOf, featurable, summaryOf } from '$lib/server/crates/service';

export const PUT: RequestHandler = (event) =>
	asJoined(event, 'write', async (app, singerId) => {
		const body = await readJsonBody(event.request);
		if (!body) return apiFail(400, 'bad_request');
		const { crateId, restore } = body;
		if (crateId !== null && (typeof crateId !== 'string' || !crateId)) return apiFail(400, 'bad_request');
		if (restore !== undefined && typeof restore !== 'boolean') return apiFail(400, 'bad_request');
		const room = app.activeRoomId;
		const crate = crateId === null ? null : app.crates.get(room, crateId);
		if (crateId !== null && !crate) return apiFail(404, 'not_found');
		if (crate?.hidden)
			return json({ ok: false, code: 'bad_request', retryable: false, detail: { reason: 'hidden' } }, { status: 400 });
		// D-09: under 3 ready songs, as the sheet's tiles say; the server's count, not the phone's (#4931). A toast's
		// Undo (`restore`) putting back the crate the room last took off, within its window, is no new pick, so it
		// skips the count; any other `restore` is counted (#5020).
		const fresh = crate && crate.id !== app.rooms.featured(room).crateId;
		const restored = crate && fresh && restore === true && takeRestore(app, crate.id);
		if (crate && fresh && !restored && !featurable(summaryOf(app, crate.id, singerId)))
			return json({ ok: false, code: 'bad_request', retryable: false, detail: { reason: 'needs3' } }, { status: 400 });
		const was = app.rooms.featured(room).crateId;
		const wasName = was ? app.crates.get(room, was)?.name : undefined;
		featureByHand(app, crate?.id ?? null, singerId);
		// D-21: a newly featured crate gets its T-10 card on the TV, between songs.
		if (crate && crate.id !== was) app.outbox.tvHold({ kind: 'featured' });
		const at = new Date(app.now()).toISOString();
		const by = byOf(app, singerId)!;
		if (crate) app.outbox.roomChanged({ key: 'notice.crate', by, what: 'feature', name: crate.name, at });
		else if (was)
			app.outbox.roomChanged({ key: 'notice.crate', by, what: 'unfeature', ...(wasName && { name: wasName }), at });
		return apiOk({});
	});
