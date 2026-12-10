// D-22: POST /api/room/phase/pending/{switch|not-yet} (H-08). The person the prompt asked, or `canRoom('phases')`.
// "Not yet" holds it 20 min; `switch` switches once no song is on. See docs/SERVER.md#night-phases.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { phaseState } from '$lib/server/realtime/phases';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const answer = params.answer;
	if (answer !== 'switch' && answer !== 'not-yet') return apiError(400, 'bad_request');
	const app = getApp();
	const singerId = joinedSingerId(cookies);
	if (!singerId) return apiError(401, 'not_joined');
	// Nothing to answer: it switched, or someone else answered first. Before the lock, as documented (#5036).
	const asked = app.phases.askedOf();
	if (!asked) return apiError(409, 'stale');
	if (asked.singerId !== singerId) {
		const gate = roomGate(app, singerId, 'phases');
		if (!gate.ok) return roomGateRefusal(gate);
	}
	app.phaseChanged?.(app.phases.answer(answer), { singerId });
	return json({ ok: true, data: phaseState(app.phases.view()) });
};
