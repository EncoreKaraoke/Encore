// D-33: GET /api/join/{code} (G-01, G-02, G-03, S-11) -> ApiOk<JoinPreview>: everything the join screens show before
// a session exists. No auth and no join needed; 30 a minute per address (`429 rate_limited`). `you` is this phone's
// own person or singer, from its cookies alone. See docs/SERVER.md#joining.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { normalizeRoomCodeInput, type ApiError } from '$lib/contract';
import { joinPreview } from '$lib/server/singers/join-request';

export const GET: RequestHandler = async ({ params, cookies, request, url, getClientAddress }) => {
	// Normalised as the code entry does, so a QR's raw value and a typed code resolve alike.
	// A malformed code is joinPreview's 400, after the per-address bucket (#5036).
	const code = normalizeRoomCodeInput(params.code ?? '');
	const r = joinPreview(getApp(), code, getClientAddress(), cookies, { request, url });
	if ('status' in r) {
		const headers: HeadersInit = r.retryAfter ? { 'retry-after': String(r.retryAfter) } : {};
		return json({ ok: false, code: r.code, retryable: r.status === 429 } satisfies ApiError, {
			status: r.status,
			headers
		});
	}
	return json({ ok: true, data: r }, { headers: { 'cache-control': 'private, no-store' } });
};
