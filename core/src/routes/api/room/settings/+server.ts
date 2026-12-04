// D-31: PUT /api/room/settings { patch } → ApiOk<RoomSettings>, the room's `settings` control (canRoom, D-02). It
// replaced PUT /api/settings/room (DL-BLD-32). A key that is not a room setting is refused, the quality ceiling
// included: it is the model profile's (D-15). See docs/SERVER.md#settings-scopes.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp, roomSyncOf } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { mediaFor } from '$lib/server/realtime/hub';
import { emitNowPlaying } from '$lib/server/realtime/player';
import { DEFAULT_ROOM_SETTINGS, type RoomSettings } from '$lib/contract/core/settings';

const WRITABLE = Object.keys(DEFAULT_ROOM_SETTINGS);

export const PUT: RequestHandler = async ({ request, cookies }) => {
	const app = getApp();
	const gate = roomGate(app, joinedSingerId(cookies), 'settings');
	if (!gate.ok) return roomGateRefusal(gate);
	const { patch } = await readJsonBody(request);
	if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return apiError(400, 'bad_request');
	const stray = Object.keys(patch).find((field) => !WRITABLE.includes(field));
	if (stray) return apiError(400, 'bad_request', { field: stray });

	const roomId = app.activeRoomId;
	app.settings.setRoom(patch as Partial<RoomSettings>, roomId);
	const settings = app.settings.getEffective(roomId);
	app.publish({ type: 'settings:changed', settings });
	// Up for grabs rides the sync, so the switch re-sends one: the lobby gains or loses its songs at once.
	if ('upForGrabs' in patch) app.publish(roomSyncOf(app, true));

	// `queueOrder` is stored per entry as `rotationSeq`, so a new order re-derives the live queue and the true next.
	// `reorder()` is null when nothing moved, so an unchanged pick publishes nothing. The playing song is never touched.
	const reordered = app.state.reorder();
	if (reordered) {
		app.publish({
			type: 'queue:patch',
			patch: {
				rev: reordered.rev,
				ops: [],
				entries: reordered.entries,
				media: mediaFor(reordered.entries, { mediaById: app.mediaById })
			}
		});
		emitNowPlaying({
			state: app.state,
			publish: (e) => app.publish(e),
			mediaById: app.mediaById,
			listSingers: () => app.singers.listPublic(roomId),
			getSettings: () => app.settings.getEffective(roomId),
			onNowPlaying: (e) => app.plays.onNowPlaying(e)
		});
	}
	return apiOk(settings.room);
};
