// What every D-35 handler shares (03 §1.3): the caller from the cookies, never from the request; one 10-a-minute
// write bucket per person across Keep, Leave, Log out and Delete history; and a 500 that names no detail.
import { isHttpError, type Cookies } from '@sveltejs/kit';
import { getApp, type EncoreApp } from '../app';
import { apiFail } from '../http/api';
import { requireJsonType } from '../http/json-body';
import { AddressBucket, BUCKET_REFILL_MS } from '../people/accounts';
import { keptCaller } from '../people/keep';
import type { StoredSinger } from '../singers/repository';
import { historyOwner } from './service';
import type { HistoryOwner } from './repository';

// One per process, shared by every phone: 10 writes, one back every 6 s.
const writes = new AddressBucket();

export interface HistoryEvent {
	cookies: Cookies;
	request: Request;
	url: URL;
}

export interface HistoryCaller {
	me: StoredSinger;
	owner: HistoryOwner;
}

/** A person's bucket key: the kept person on any phone, else tonight's singer. */
const writerOf = (c: HistoryCaller) => c.owner.personId ?? c.me.id;

/** `kind`: `read` is the history actor; `write` takes the bucket; `kept` also needs this phone's device cookie to name
 *  the singer's person (403 `forbidden`), as Delete me does. */
export async function asHistoryCaller(
	event: HistoryEvent,
	kind: 'read' | 'write' | 'kept',
	fn: (app: EncoreApp, caller: HistoryCaller) => Response | Promise<Response>
): Promise<Response> {
	try {
		const app = getApp();
		const caller = historyOwner(app, event.cookies, event);
		if (!caller) return apiFail(401, 'not_joined');
		if (kind === 'kept' && !keptCaller(app, event.cookies, event)) return apiFail(403, 'forbidden');
		if (kind !== 'read' && !writes.take(writerOf(caller), app.now()))
			return apiFail(429, 'rate_limited', true, { 'Retry-After': String(BUCKET_REFILL_MS / 1000) });
		return await fn(app, caller);
	} catch (err) {
		if (isHttpError(err)) throw err;
		console.error(`[core] your nights: ${(err as Error).name}`);
		return apiFail(500, 'internal', true);
	}
}

/** Leave's own take on the shared bucket: its caller may already be gone, so the key is passed in. */
export const takeWrite = (key: string, now: number) => writes.take(key, now);

/** The parsed JSON body, `undefined` when there is none, or `BAD` for one that does not parse. */
export const BAD = Symbol('bad body');
export async function readBody(request: Request): Promise<unknown> {
	const text = await request.text();
	if (!text) return undefined;
	requireJsonType(request);
	try {
		return JSON.parse(text);
	} catch {
		return BAD;
	}
}
