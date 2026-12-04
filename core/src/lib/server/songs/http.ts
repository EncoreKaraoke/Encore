// What D-36's three handlers share: the joined caller from the session, `private, no-store` on every answer, the
// search cap, and a 500 that names no detail.
import { isHttpError, json, type Cookies } from '@sveltejs/kit';
import { getApp, type EncoreApp } from '../app';
import { callerOf, type Caller } from './catalog';

/** D-36: more than this many searches in 10 s from one singer is `429 rate_limited`. */
const SEARCHES_PER_WINDOW = 20;
const WINDOW_MS = 10_000;
const searches = new WeakMap<object, Map<string, number[]>>();

const NO_STORE = { 'cache-control': 'private, no-store' };

export const ok = <T>(data: T) => json({ ok: true, data }, { headers: NO_STORE });
export const fail = (status: number, code: string, headers: Record<string, string> = {}) =>
	json(
		{ ok: false, code, retryable: status === 429 || status >= 500 },
		{ status, headers: { ...NO_STORE, ...headers } }
	);

/** Counts one search for this singer; false past 20 in 10 s. */
export function takeSearch(app: EncoreApp, singerId: string): boolean {
	let all = searches.get(app);
	if (!all) searches.set(app, (all = new Map()));
	const now = app.now();
	const recent = (all.get(singerId) ?? []).filter((t) => now - t < WINDOW_MS);
	if (recent.length >= SEARCHES_PER_WINDOW) return false;
	all.set(singerId, [...recent, now]);
	return true;
}

interface Event {
	cookies: Cookies;
	request: Request;
	url: URL;
}

export async function asCaller(
	event: Event,
	fn: (app: EncoreApp, caller: Caller) => Response | Promise<Response>
): Promise<Response> {
	try {
		const app = getApp();
		const caller = callerOf(app, event.cookies, event);
		if (!caller) return fail(401, 'not_joined');
		return await fn(app, caller);
	} catch (err) {
		if (isHttpError(err)) throw err;
		console.error(`[core] songs: ${(err as Error).name}`);
		return fail(500, 'internal');
	}
}
