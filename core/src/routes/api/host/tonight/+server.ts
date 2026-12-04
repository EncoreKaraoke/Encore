// POST /api/host/tonight -> "Show the night": the room's recap plays on the TV. The `night` room control (D-02):
// anyone joined unless the room's host locked it, and only between songs. See docs/SERVER.md#tonight.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { joinedSingerId } from '$lib/server/host-gate';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { tonightFor } from '$lib/server/nights/service';

export const POST: RequestHandler = async ({ cookies }) => {
	const app = getApp();
	const gate = roomGate(app, joinedSingerId(cookies), 'night');
	if (!gate.ok) return roomGateRefusal(gate);
	// Never over a song or ahead of one waiting: the room is watching the stage then.
	if (app.state.playback.currentEntryId || app.state.entries.some((e) => e.status !== 'done'))
		return json({ error: 'Show the night once the queue is empty', reason: 'busy' }, { status: 409 });
	const tonight = tonightFor(app);
	if (!tonight) return json({ error: 'No songs tonight yet', reason: 'empty' }, { status: 404 });
	app.publishTv({ type: 'tv:tonight', tonight });
	return json({ shown: true });
};
