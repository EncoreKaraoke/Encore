// D-33: GET /api/join/{code} (G-01, G-02, G-03, S-11) -> ApiOk<JoinPreview>: everything the join screens show before
// a session exists. No auth and no join needed; 30 a minute per address (`429 rate_limited`). `you` is this phone's
// own person or singer, from its cookies alone. See docs/SERVER.md#joining.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import type { ApiError } from '$lib/contract';
import { joinRead } from '$lib/server/singers/reads';

export const GET: RequestHandler = async (event) => {
	const r = joinRead(event, event.params.code ?? '');
	if (!r.ok) {
		const headers: HeadersInit = r.retryAfter ? { 'retry-after': String(r.retryAfter) } : {};
		return json({ ok: false, code: r.code, retryable: r.retryable ?? false } satisfies ApiError, {
			status: r.status,
			headers
		});
	}
	return json({ ok: true, data: r.data }, { headers: { 'cache-control': 'private, no-store' } });
};
