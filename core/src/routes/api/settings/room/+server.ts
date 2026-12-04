// PUT /api/settings/room — update THIS room's own policy (house rule, pacing, quality ceiling). Split from the global endpoint so a room write can never accidentally change deployment-wide separator policy: global answers "what can this deployment do", room "how does this party run".
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp, roomSyncOf } from '$lib/server/app';
import { can } from '$lib/server/capabilities';
import { actorOf, joinedSingerId } from '$lib/server/host-gate';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { requireJsonType } from '$lib/server/http/json-body';
import { mediaFor } from '$lib/server/realtime/hub';
import { emitNowPlaying } from '$lib/server/realtime/player';
import type { RoomSettings } from '$lib/contract';

export const PUT: RequestHandler = async ({ request, cookies, url }) => {
	const app = getApp();
	requireJsonType(request);

	// `?roomId=` names the room explicitly; an omitted param falls back to the LIVE room (app.activeRoomId), never a literal default — a param-less client (the phone settings page fetches this bare) would otherwise write to a room no reader is looking at. Read from the query string, not the body, so the JSON payload stays a pure Partial<RoomSettings> for the normalizer.
	const roomId = url.searchParams.get('roomId') ?? app.activeRoomId;

	let body: Partial<RoomSettings>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'invalid json' }, { status: 400 });
	}
	if (!body || typeof body !== 'object' || Array.isArray(body))
		return json({ error: 'send an object' }, { status: 400 });
	// The quality ceiling is processing, so it stays on the Server side of the split (an admin's, joined or not).
	if ('maxQualityRank' in body && !can(actorOf(cookies), 'settings:write-processing'))
		return json({ error: 'only the host can change the quality ceiling' }, { status: 403 });
	// Every other field is the room's `settings` control (D-02): anyone joined, unless the room's host locked it. An
	// admin session alone grants nothing here (API-07).
	if (Object.keys(body).some((field) => field !== 'maxQualityRank')) {
		const gate = roomGate(app, joinedSingerId(cookies), 'settings');
		if (!gate.ok) return roomGateRefusal(gate);
	}

	app.settings.setRoom(body, roomId);
	const settings = app.settings.getEffective(roomId);
	app.publish({ type: 'settings:changed', settings });
	// Up for grabs rides the sync, so the switch re-sends one: the lobby gains or loses its songs at once.
	if ('upForGrabs' in body) app.publish(roomSyncOf(app, true));

	// `queueOrder` is the one room setting that isn't purely a render-time choice: `rotationSeq` is STORED on each entry and re-derived only on a mutation, so persisting a new algorithm would leave the TV and every phone on the old order until someone happened to add or remove a song. Re-derive and broadcast the queue too. `reorder()` returns null when the order is unchanged, so an unchanged pick publishes nothing rather than making every client re-adopt state for no reason. This never interrupts the song playing — ordering ranks `queued` entries, not the `playing` one; it changes who is NEXT.
	const reordered = app.state.reorder();
	if (reordered) {
		app.publish({
			type: 'queue:patch',
			// ops: [] with entries inline — the same shape the playback path publishes, which clients already adopt wholesale.
			patch: {
				rev: reordered.rev,
				ops: [],
				entries: reordered.entries,
				media: mediaFor(reordered.entries, { mediaById: app.mediaById })
			}
		});
		// The reorder changes who plays NEXT, but queue:patch alone leaves nowplaying:changed stale, so the TV would keep naming the pre-reorder next. Re-broadcast the true next; deps mirror the authoritative reconcileOnReady bag in app.ts so upNextAfter ranks by the order just chosen.
		emitNowPlaying({
			state: app.state,
			publish: (e) => app.publish(e),
			mediaById: app.mediaById,
			listSingers: () => app.singers.listPublic(roomId),
			getSettings: () => app.settings.getEffective(roomId),
			onNowPlaying: (e) => app.plays.onNowPlaying(e)
		});
	}
	return json(settings);
};
