// What every /api/room/host* write shares (D-02, D-40): the joined singer from the session, the 20-a-minute host write
// cap, and the 03 §1.3 envelope for the answer.
import type { Cookies } from '@sveltejs/kit';
import { getApp, type EncoreApp } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { takeHostWrite, type HostResult } from './host-service';

export async function hostWrite<T>(
	cookies: Pick<Cookies, 'get'>,
	fn: (app: EncoreApp, singerId: string) => HostResult<T> | Promise<HostResult<T>>
): Promise<Response> {
	const singerId = joinedSingerId(cookies);
	if (!singerId) return apiError(401, 'not_joined');
	const app = getApp();
	if (!takeHostWrite(app, singerId))
		return Response.json(
			{ ok: false, code: 'rate_limited', retryable: true },
			{ status: 429, headers: { 'Retry-After': '60' } }
		);
	const r = await fn(app, singerId);
	return r.ok ? Response.json({ ok: true, data: r.data }) : apiError(r.status, r.code, r.detail);
}
