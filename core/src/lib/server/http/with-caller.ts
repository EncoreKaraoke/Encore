// The shell every caller-scoped `/api/…` family shares (#3839): the caller from the session, never from the request;
// 401 `not_joined` without one; the write cap on ONE bucket per writer, so "10 a minute" is per person and not per
// route family; and a throw answered `500 internal` on the 03 §1.3 envelope, never SvelteKit's default page. Each
// family keeps only what is its own: who counts as its caller, and its gate.
import { isHttpError, isRedirect, type Cookies } from '@sveltejs/kit';
import { reportError } from '../../error-report';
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

/** The one key a singer writes under: their kept person when linked, else the singer, so a kept person has one
 *  bucket whichever phone or route they write from. */
export const writerKey = (s: { id: string; personId: string | null }) => s.personId ?? s.id;

/** A take on the shared write bucket, for a route that checks it itself (Leave, whose caller may be gone). */
export const takeWrite = (s: { id: string; personId: string | null }, now: number) => writes.take(writerKey(s), now);

export interface CallerOptions<C> {
	/** Names the family in the 500's log line. */
	tag: string;
	/** Who is asking, from the session; null is 401 `not_joined`. */
	who: (app: EncoreApp, event: CallerEvent) => C | null;
	/** The family's own refusal, checked before the cap so a refused call spends nothing; null lets it through. */
	gate?: (app: EncoreApp, caller: C, event: CallerEvent) => Response | null;
	/** `write`: the shared bucket, keyed by `writer`. `host`: the room host's own 20-a-minute cap (D-02). */
	cap?: 'write' | 'host';
	/** The key `cap` counts against: `writerKey` of the caller's singer for `write`, so every route shares one bucket. */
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
		// SvelteKit's own answers (error(), redirect()) are thrown on purpose and pass through.
		if (isHttpError(err) || isRedirect(err)) throw err;
		// The one line handleError would write (S-02): a request id, the route and the message's first line.
		reportError(err, { route: event.url.pathname, status: 500 }, (line) =>
			console.error(`[core] ${opts.tag}: ${line}`)
		);
		return apiFail(500, 'internal', true, headers);
	}
}
