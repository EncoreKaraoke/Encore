// What every D-35 handler shares (03 §1.3): the caller from the cookies, never from the request; the shared
// 10-a-minute write bucket, per person; and a 500 that names no detail (withCaller, #3839).
import type { EncoreApp } from '../app';
import { apiFail } from '../http/api';
import { requireJsonType } from '../http/json-body';
import { withCaller, type CallerEvent } from '../http/with-caller';
import { keptCaller } from '../people/keep';
import type { StoredSinger } from '../singers/repository';
import { historyOwner } from './service';
import type { HistoryOwner } from './repository';

export type HistoryEvent = CallerEvent;

export interface HistoryCaller {
	me: StoredSinger;
	owner: HistoryOwner;
}

/** A person's bucket key: the kept person on any phone, else tonight's singer. */
const writerOf = (c: HistoryCaller) => c.owner.personId ?? c.me.id;

/** `kind`: `read` is the history actor; `write` takes the bucket; `kept` also needs this phone's device cookie to name
 *  the singer's person (403 `forbidden`), as Delete me does. */
export function asHistoryCaller(
	event: HistoryEvent,
	kind: 'read' | 'write' | 'kept',
	fn: (app: EncoreApp, caller: HistoryCaller) => Response | Promise<Response>
): Promise<Response> {
	const who = (app: EncoreApp, e: CallerEvent) => historyOwner(app, e.cookies, e);
	const cap = kind === 'read' ? undefined : 'write';
	const gate = (app: EncoreApp, _: HistoryCaller, e: CallerEvent) =>
		kind === 'kept' && !keptCaller(app, e.cookies, e) ? apiFail(403, 'forbidden') : null;
	return withCaller(event, { tag: 'your nights', who, gate, cap, writer: writerOf }, fn);
}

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
