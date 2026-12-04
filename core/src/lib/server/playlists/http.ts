// What every /api/me/playlists handler shares (03 D-08, §1.3): the caller from the session, never from the request;
// 03's write cap; and a 500 that names no detail.
import { isHttpError, type Cookies } from '@sveltejs/kit';
import { getApp, type EncoreApp } from '../app';
import { apiFail } from '../http/api';
import { historyOwner } from '../nights/service';
import { BUCKET_REFILL_MS, LoginGuard } from '../people/accounts';
import type { HistoryOwner } from '../nights/repository';

// 03's usual write cap, per singer: 10 a minute, one back every 6 s. One per process, shared by every phone.
const writes = new LoginGuard();

interface Event {
	cookies: Cookies;
	request: Request;
	url: URL;
}

export async function asCaller(
	event: Event,
	kind: 'read' | 'write',
	fn: (app: EncoreApp, owner: HistoryOwner) => Response | Promise<Response>
): Promise<Response> {
	try {
		const app = getApp();
		const caller = historyOwner(app, event.cookies, event);
		if (!caller) return apiFail(401, 'not_joined');
		if (kind === 'write' && !writes.take(caller.me.id, app.now()))
			return apiFail(429, 'rate_limited', true, { 'Retry-After': String(BUCKET_REFILL_MS / 1000) });
		return await fn(app, caller.owner);
	} catch (err) {
		if (isHttpError(err)) throw err;
		console.error(`[core] playlists: ${(err as Error).name}`);
		return apiFail(500, 'internal', true);
	}
}
