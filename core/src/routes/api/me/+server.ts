// GET   /api/me — resolve the current singer from the session cookie (for the phone remote to know
//                 "who am I"). 401 if not joined.
// PATCH /api/me — D-34 (G-30): `MePatch` → ApiOk<MeView>. Your own name and colour slot, nobody else's.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { NAME_MAX, type Slot } from '$lib/contract';
import { guestName, guestNameKey } from '$lib/contract/join';
import { getApp, roomSyncOf } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { takeWrite } from '$lib/server/http/with-caller';
import { BUCKET_REFILL_MS } from '$lib/server/people/accounts';
import { assertNameFree, endLostSeats, isSlot, NameTakenError } from '$lib/server/singers/join';
import { meFor } from '$lib/server/singers/me';
import { publicSinger } from '$lib/server/singers/repository';
import { joinedSinger } from '$lib/server/host-gate';

export const GET: RequestHandler = async ({ cookies }) => {
	// Joined in this room, as PATCH reads it: another room's session, or a seat from before End the night, is no one (#5033).
	const singer = joinedSinger(cookies);
	if (!singer) return json({ singer: null }, { status: 401 });
	return json({ singer: publicSinger(singer) });
};

export const PATCH: RequestHandler = async ({ request, cookies, url }) => {
	const app = getApp();
	// Joined in this room: the rename is checked against its people and published to it.
	const me = joinedSinger(cookies);
	// No capability check: your OWN profile needs no standing beyond being yourself (§1.5 "own things").
	if (!me) return apiFail(401, 'not_joined');
	// 03's write cap, on the one shared bucket (#3839).
	if (!takeWrite(me, app.now()))
		return apiFail(429, 'rate_limited', true, { 'Retry-After': String(BUCKET_REFILL_MS / 1000) });

	const body = await readJsonPatch(request);
	if (!body) return apiFail(400, 'bad_request');
	if (body.name !== undefined && typeof body.name !== 'string') return apiFail(400, 'bad_request');
	if (body.slot !== undefined && !isSlot(body.slot)) return apiFail(400, 'bad_request');
	// UTF-16 code units, as the input's maxlength counts: `.length`, never `[...name].length` (G-30).
	// Only a name sent is checked: a colour-only change never re-checks the stored one (a kept name may predate it).
	const name = body.name === undefined ? me.displayName : guestName(body.name);
	if (body.name !== undefined && (!guestNameKey(name) || name.length > NAME_MAX)) return apiFail(400, 'bad_request');
	const slot = (body.slot as Slot | undefined) ?? me.slot;
	const reply = () => apiOk(meFor(app, app.singers.byId(me.id) ?? me, cookies, { request, url }));
	if (name === me.displayName && slot === me.slot) return reply();

	try {
		// Per room, over people here or away tonight, and never against yourself. Display names only: the login's
		// username is its own field, so a rename can never reveal that a login exists (DL-OWN-10).
		assertNameFree(app, me.roomId, name, me.id);
	} catch (e) {
		if (e instanceof NameTakenError) return apiFail(409, 'duplicate', false, undefined, { field: 'name', name });
		throw e;
	}
	const updated = app.singers.updateProfile(me.id, name, slot);
	if (!updated) return apiFail(500, 'internal', true);
	// A kept person carries the new name and colour to the next night.
	if (updated.personId) app.people.update(updated.personId, updated.displayName, updated.slot);
	// A gone seat of this name gives it up for good (#5300).
	if (name !== me.displayName) endLostSeats(app, me.roomId, name);
	// One room re-read: the snapshot diff sends `person.upsert` to the room and the TV and `me.patch` to your own
	// phones.
	app.publish(roomSyncOf(app));
	return reply();
};
