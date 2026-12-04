// D-43: GET /api/room/settings -> ApiOk<RoomSettings> (joined); PUT { patch } -> ApiOk<RoomSettings>, every row
// saved on change. The phase times are the `phases` control, every other key `settings` (canRoom, D-02). A key that is
// not writable, or a value out of range, is refused `400 bad_request` with `detail.field` and nothing is written.
// See docs/SERVER.md#settings-scopes.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp, roomSyncOf } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { DEFAULT_ROOM_SETTINGS, type RoomSettings as StoredRoomSettings } from '$lib/contract/core/settings';
import { PHASE_KEYS, WRITABLE, patchError, toRoomSettings } from '$lib/contract/settings';
import type { RoomControl } from '$lib/contract/roles';

// shim: legacy-adapter. The old Settings pages write today's TV and lyrics fields here; each screen's switch PR
// drops its keys (D-44, ENC-API-144, moves the TV look onto RoomSettings). `queueOrder` is read-only (OD-07).
const OLD_SCREEN_KEYS = Object.keys(DEFAULT_ROOM_SETTINGS).filter((k) => !(k in WRITABLE) && k !== 'queueOrder');

export const GET: RequestHandler = async ({ cookies }) => {
	const app = getApp();
	if (!joinedSingerId(cookies)) return apiError(401, 'not_joined');
	return apiOk(toRoomSettings(app.settings.getRoom(app.activeRoomId)));
};

export const PUT: RequestHandler = async ({ request, cookies }) => {
	const app = getApp();
	const singerId = joinedSingerId(cookies);
	if (!singerId) return apiError(401, 'not_joined');
	const { patch } = await readJsonBody(request);
	if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return apiError(400, 'bad_request');
	const keys = Object.keys(patch);
	const isPhase = (k: string) => (PHASE_KEYS as readonly string[]).includes(k);
	const controls: RoomControl[] = [];
	if (keys.some(isPhase)) controls.push('phases');
	if (keys.some((k) => !isPhase(k))) controls.push('settings');
	for (const control of controls) {
		const gate = roomGate(app, singerId, control);
		if (!gate.ok) return roomGateRefusal(gate);
	}

	const roomId = app.activeRoomId;
	const current = app.settings.getRoom(roomId);
	const d43 = Object.fromEntries(Object.entries(patch).filter(([k]) => !OLD_SCREEN_KEYS.includes(k)));
	const field = patchError(d43, current);
	if (field) return apiError(400, 'bad_request', { field });

	app.settings.setRoom(patch as Partial<StoredRoomSettings>, roomId);
	const settings = app.settings.getEffective(roomId);
	// One broadcast: the old screens' `settings:changed`, and the D-01 `room.patch { settings }` its rebuild sends.
	app.publish({ type: 'settings:changed', settings });
	// Up for grabs rides the sync, so the switch re-sends one: the lobby gains or loses its songs at once.
	if ('upForGrabs' in patch) app.publish(roomSyncOf(app, true));
	// A new output means the room tests the sound again (D-43, D-13).
	if ('audioOutput' in patch && patch.audioOutput !== current.audioOutput) {
		app.checks.soundUntested();
		await app.checks.refresh(app);
	}
	return apiOk(toRoomSettings(settings.room));
};
