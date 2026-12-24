// D-43, D-44: GET /api/room/settings -> ApiOk<RoomSettings> (joined); PUT { patch } -> ApiOk<RoomSettings>, every row
// saved on change, and the TV look's groups merged a field at a time. The rules are `saveRoomSettings`'s: a key that
// is not writable, or a value out of range, is refused `400 bad_request` with `detail.field` and nothing is written; a
// `songsPerGuest` over the box's Processing at once is `409 below_queue_limit` with `detail.cap` (NG-071).
// See docs/SERVER.md#settings-scopes.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { AddressBucket } from '$lib/server/people/accounts';
import { readJsonBody } from '$lib/server/http/json-body';
import { saveRoomSettings } from '$lib/server/rooms/settings-service';
import { toRoomSettings } from '$lib/contract/settings';

// D-44: each phone's settings writes, 60 at once and one back a second, far above a person moving sliders, so one
// phone can't flood the room's TV with deltas (429 rate_limited with Retry-After). One bucket per app.
const SETTINGS_WRITE_BURST = 60;
const SETTINGS_WRITE_REFILL_MS = 1_000;
const buckets = new WeakMap<object, AddressBucket>();
function writesOf(app: object): AddressBucket {
	let b = buckets.get(app);
	if (!b) buckets.set(app, (b = new AddressBucket(SETTINGS_WRITE_BURST, SETTINGS_WRITE_REFILL_MS)));
	return b;
}

export const GET: RequestHandler = async ({ locals }) => {
	const app = getApp();
	if (!locals.caller.singer) return apiError(401, 'not_joined');
	return apiOk(toRoomSettings(app.settings.getRoom(app.activeRoomId), app.settings.getGlobal().maxProcessesPerSinger));
};

export const PUT: RequestHandler = async ({ request, locals }) => {
	const app = getApp();
	const singerId = locals.caller.singer?.id;
	if (!singerId) return apiError(401, 'not_joined');
	const writes = writesOf(app);
	if (!writes.take(singerId, app.now()))
		return apiFail(429, 'rate_limited', true, { 'Retry-After': String(writes.retryAfter(singerId, app.now())) });
	const body = await readJsonBody(request);
	const patch = body?.patch;
	if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return apiError(400, 'bad_request');
	const r = await saveRoomSettings(app, singerId, patch as Record<string, unknown>);
	return r.ok ? apiOk(r.data) : apiError(r.status, r.code, r.detail);
};
