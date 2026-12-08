// The shell every caller-scoped `/api/…` family shares (#3839): the caller from the session, never from the request;
// 401 `not_joined` without one; the write cap on ONE bucket per writer, so "10 a minute" is per person and not per
// route family; and a throw answered `500 internal` on the 03 §1.3 envelope, never SvelteKit's default page. Each
// family keeps only what is its own: who counts as its caller, and its gate.
import { isHttpError, type Cookies } from '@sveltejs/kit';
import { getApp, type EncoreApp } from '../app';
import { AddressBucket, BUCKET_REFILL_MS } from '../people/accounts';
import { takeHostWrite } from '../rooms/host-service';
import { apiFail } from './api';

export interface CallerEvent {
	cookies: Cookies;
	request: Request;
	url: URL;
}

/** 03's usual write cap: 10, one back every 6 s, per writer. One per process, shared by every phone and route. */
const writes = new AddressBucket();

/** A take on the shared write bucket, for a route that names its writer itself (Leave, whose caller may be gone). */
export const takeWrite = (writer: string, now: number) => writes.take(writer, now);

export interface CallerOptions<C> {
	/** Names the family in the 500's log line. */
	tag: string;
	/** Who is asking, from the session; null is 401 `not_joined`. */
	who: (app: EncoreApp, event: CallerEvent) => C | null;
	/** The family's own refusal, checked before the cap so a refused call spends nothing; null lets it through. */
	gate?: (app: EncoreApp, caller: C, event: CallerEvent) => Response | null;
	/** `write`: the shared bucket, keyed by `writer`. `host`: the room host's own 20-a-minute cap (D-02). */
	cap?: 'write' | 'host';
	/** The key `cap` counts against: the person when the family knows one, else the singer. */
	writer?: (caller: C) => string;
	/** Sent on every answer this shell makes itself (the 401, 429 and 500). */
	headers?: Record<string, string>;
}

export async function withCaller<C>(
	event: CallerEvent,
	opts: CallerOptions<C>,
	fn: (app: EncoreApp, caller: C) => Response | Promise<Response>
): Promise<Response> {
	const { headers } = opts;
	try {
		const app = getApp();
		const caller = opts.who(app, event);
		if (caller === null) return apiFail(401, 'not_joined', false, headers);
		const refused = opts.gate?.(app, caller, event);
		if (refused) return refused;
		const writer = opts.cap && opts.writer!(caller);
		if (opts.cap === 'write' && !writes.take(writer!, app.now()))
			return apiFail(429, 'rate_limited', true, { ...headers, 'Retry-After': String(BUCKET_REFILL_MS / 1000) });
		if (opts.cap === 'host' && !takeHostWrite(app, writer!))
			return apiFail(429, 'rate_limited', true, { ...headers, 'Retry-After': '60' });
		return await fn(app, caller);
	} catch (err) {
		if (isHttpError(err)) throw err;
		console.error(`[core] ${opts.tag}: ${(err as Error).name}`);
		return apiFail(500, 'internal', true, headers);
	}
}
