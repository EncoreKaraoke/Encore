// D-13: POST /api/room/checks/sound/test -> a 1 s chime on the room's TV; the sound check then asks "Did you hear it?".
// Anyone joined, under every lock (R4B-07). Never over a song. See docs/SERVER.md#setup-checks.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { apiError } from '$lib/server/host-gate';
import { callerOf } from '$lib/server/checks/http';
import { takeWrite } from '$lib/server/http/with-caller';
import { BUCKET_REFILL_MS } from '$lib/server/people/accounts';

const retry = { 'Retry-After': String(BUCKET_REFILL_MS / 1000) };

export const POST: RequestHandler = async ({ cookies }) => {
	const app = getApp();
	const caller = callerOf(app, cookies);
	if (!caller) return apiFail(401, 'not_joined');
	// Each chime is a write on the shared bucket, so a phone can't ring the TV without end (#5036).
	if (!takeWrite({ id: caller.singerId, personId: caller.personId ?? null }, app.now()))
		return apiFail(429, 'rate_limited', true, retry);
	const sent = app.screens?.chime() ?? 'no-tv';
	if (sent === 'no-tv') return apiFail(409, 'stale');
	if (sent === 'mid-song') return apiError(429, 'cooldown', { reason: 'song-playing' });
	app.checks.soundAsked(app.now());
	await app.checks.refresh(app);
	// The TV's T-08 window opens (or restarts) even when the checks read as before, e.g. a second test.
	app.roomChanged?.();
	return apiOk({});
};
