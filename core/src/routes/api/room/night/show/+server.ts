// D-17: POST /api/room/night/show -> ApiOk<{ recap: RecapTotals }>, "Show the night" (T-11 "So far" now). The `night`
// room control (D-02): anyone joined unless the room's host locked it, and only between songs. See docs/SERVER.md#tonight.
import type { RequestHandler } from '@sveltejs/kit';
import { inLine } from '$lib/contract';
import { getApp } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { recapNow } from '$lib/server/nights/recap';
import { tonightFor } from '$lib/server/nights/service';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';

export const POST: RequestHandler = async ({ cookies }) => {
	const app = getApp();
	const gate = roomGate(app, joinedSingerId(cookies), 'night');
	if (!gate.ok) return roomGateRefusal(gate);
	// Never over a song or ahead of one waiting in line: the room is watching the stage then. A stepped-out, held or
	// failed turn never plays over the recap, so it doesn't block it (the phone's row checks the same line).
	if (app.state.playback.currentEntryId || app.state.entries.some(inLine))
		return apiError(409, 'stale', { reason: 'busy' });
	// The headcount the room's sockets were last sent, so this answer and their `recap` agree.
	const { recap } = recapNow(app);
	if (recap.songs === 0) return apiError(404, 'not_found', { reason: 'empty' });
	// shim: legacy-adapter. The old TV plays its own `Tonight` story; the T-11 switch PR shows the recap instead.
	const tonight = tonightFor(app);
	if (tonight) app.publishTv({ type: 'tv:tonight', tonight });
	// D-21: the new TV shows T-11 for `soFarMs`; this broadcast carries the scene.
	app.tvHold?.({ kind: 'so-far' });
	app.roomChanged?.();
	return apiOk({ recap });
};
