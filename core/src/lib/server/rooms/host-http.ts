// What every /api/room/host* write shares (D-02, D-40): the joined singer from the session, the 20-a-minute host write
// cap, the 03 §1.3 envelope for the answer, and a throw answered `500 internal` (withCaller, #3839).
import type { EncoreApp } from '$lib/server/app';
import { joinedSingerId } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { withCaller, type CallerEvent } from '$lib/server/http/with-caller';
import type { HostResult } from './host-service';

export function hostWrite<T>(
	event: CallerEvent,
	fn: (app: EncoreApp, singerId: string) => HostResult<T> | Promise<HostResult<T>>
): Promise<Response> {
	const who = (_: EncoreApp, e: CallerEvent) => joinedSingerId(e.cookies) ?? null;
	return withCaller(
		event,
		{ tag: 'host', who, cap: 'host', writer: (id) => ({ id, personId: null }) },
		async (app, singerId) => {
			const r = await fn(app, singerId);
			return r.ok ? apiOk(r.data) : apiFail(r.status, r.code, false, undefined, r.detail);
		}
	);
}
