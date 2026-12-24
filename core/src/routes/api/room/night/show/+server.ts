// D-17: POST /api/room/night/show -> 204, "Show the night". The TV's T-11 "So far" card is gone (#6052): Between shows
// the next singer and the QR, nothing else. The phone's control still posts here until the wide issue drops it, so
// this answers 204 and does nothing. It keeps the `night` room control's gate (D-02). See docs/SERVER.md#tonight.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';

export const POST: RequestHandler = async ({ locals }) => {
	const gate = roomGate(getApp(), locals.caller.singer?.id, 'night');
	if (!gate.ok) return roomGateRefusal(gate);
	return new Response(null, { status: 204 });
};
