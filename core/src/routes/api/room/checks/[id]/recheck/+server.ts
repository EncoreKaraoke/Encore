// D-13: POST /api/room/checks/{id}/recheck -> run this check again now (the TV's "Pair the TV", the test song's
// "Play a test song"). Anyone joined, under every lock; once per check every 5 s. See docs/SERVER.md#setup-checks.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { forGuest } from '$lib/server/checks/build';
import { CHECK_TIMEOUT_MS } from '$lib/server/checks/facts';
import { callerOf, isAdmin } from '$lib/server/checks/http';
import { RECHECK_EVERY_MS } from '$lib/server/checks/service';
import { isCheckId } from '$lib/contract';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const app = getApp();
	if (!callerOf(app, cookies)) return apiFail(401, 'not_joined');
	const id = params.id;
	if (!isCheckId(id)) return apiFail(404, 'not_found');
	if (!app.checks.mayRecheck(id, app.now()))
		return apiFail(429, 'rate_limited', true, { 'retry-after': String(RECHECK_EVERY_MS / 1000) });
	// shortcut: only the karaoke maker can be asked to look again; every other check reads live state when rebuilt.
	if (id === 'make') {
		app.checks.askMakers(app);
		// The makers answer within the timeout; the rebuild then turns Checking into an answer for the room.
		setTimeout(() => void app.checks.refresh(app).catch(() => {}), CHECK_TIMEOUT_MS + 100).unref?.();
	}
	const list = await app.checks.refresh(app);
	const check = list.find((c) => c.id === id)!;
	return apiOk(isAdmin(cookies) ? check : forGuest([check])[0]);
};
