// D-09 PUT /api/room/featured-crate { crateId: string | null } -> ApiOk<{}> (H-10 "Show on every phone", C-13 "Feature
// it"): feature a crate by hand, or stop featuring; every phone and the TV get `room.patch { featuredCrateId }` and a
// `notice.crate`. canRoom('crates'). A hidden crate may be featured from C-13. See docs/SERVER.md#crates.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { asJoined } from '$lib/server/crates/http';
import { featureByHand } from '$lib/server/crates/featured';
import { byOf } from '$lib/server/crates/service';

export const PUT: RequestHandler = (event) =>
	asJoined(event, 'write', async (app, singerId) => {
		const { crateId } = await readJsonBody(event.request);
		if (crateId !== null && (typeof crateId !== 'string' || !crateId)) return apiFail(400, 'bad_request');
		const room = app.activeRoomId;
		const crate = crateId === null ? null : app.crates.get(room, crateId);
		if (crateId !== null && !crate) return apiFail(404, 'not_found');
		const was = app.rooms.featured(room).crateId;
		const wasName = was ? app.crates.get(room, was)?.name : undefined;
		featureByHand(app, crate?.id ?? null, singerId);
		const at = new Date(app.now()).toISOString();
		const by = byOf(app, singerId)!;
		if (crate) app.roomChanged?.({ key: 'notice.crate', by, what: 'feature', name: crate.name, at });
		else if (was)
			app.roomChanged?.({ key: 'notice.crate', by, what: 'unfeature', ...(wasName && { name: wasName }), at });
		return apiOk({});
	});
