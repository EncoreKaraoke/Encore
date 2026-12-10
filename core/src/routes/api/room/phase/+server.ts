// D-22: PUT /api/room/phase { phase?, mode?, lastCall? } (C-07). `canRoom('phases')`. A phase picked while a song
// plays waits for its end (OPEN-P1); picking one turns auto off. See docs/SERVER.md#night-phases.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { readJsonBody } from '$lib/server/http/json-body';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { phaseState } from '$lib/server/realtime/phases';
import type { Phase } from '$lib/contract/state';

const PHASES: Phase[] = ['warmup', 'peak', 'late'];

export const PUT: RequestHandler = async ({ cookies, request }) => {
	const app = getApp();
	const singerId = joinedSingerId(cookies);
	const gate = roomGate(app, singerId, 'phases');
	if (!gate.ok) return roomGateRefusal(gate);
	const body = await readJsonBody(request);
	if (!body) return apiError(400, 'bad_request');
	const { phase, mode, lastCall, hold } = body;
	if (phase !== undefined && !PHASES.includes(phase as Phase)) return apiError(400, 'bad_request');
	if (mode !== undefined && mode !== 'auto' && mode !== 'manual') return apiError(400, 'bad_request');
	// H-08's Undo: Auto again, held as Not yet holds it (#4929).
	if (hold !== undefined && (hold !== true || mode !== 'auto' || phase !== undefined))
		return apiError(400, 'bad_request');
	if (lastCall !== undefined && typeof lastCall !== 'boolean') return apiError(400, 'bad_request');
	if (phase === undefined && mode === undefined && lastCall === undefined) return apiError(400, 'bad_request');
	const by = { singerId: singerId! };
	// A mode with a phase: the phase is a pick, so it is manual whatever `mode` says.
	if (mode !== undefined && phase === undefined) app.phaseChanged?.(app.phases.setMode(mode, by, hold === true), by);
	if (lastCall !== undefined) app.phaseChanged?.(app.phases.setLastCall(lastCall), by);
	if (phase !== undefined) app.phaseChanged?.(app.phases.pick(phase as Phase, by), by);
	return json({ ok: true, data: phaseState(app.phases.view()) });
};
