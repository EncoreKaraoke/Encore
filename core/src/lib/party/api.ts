// AR-27: the one typed HTTP client. Every call resolves to ApiOk | ApiError and never throws.
import type { ApiError, ApiOk, ErrorCode } from '$lib/contract';

/** The request never reached the box (offline, DNS, reset). Client-side only; the server never sends it. */
export interface NetworkError {
	ok: false;
	code: 'network';
	retryable: true;
}
export type ApiResult<T> = ApiOk<T> | ApiError | NetworkError;
export type ClientErrorCode = ErrorCode | 'network';

// When the body is not an ApiError (a proxy page, a crash), the status alone decides (03 §1.3).
function fromStatus(status: number): ApiError {
	if (status === 400) return { ok: false, code: 'bad_request', retryable: false };
	if (status === 404) return { ok: false, code: 'not_found', retryable: false };
	if (status === 503) return { ok: false, code: 'starting', retryable: true };
	if (status === 401) return { ok: false, code: 'not_joined', retryable: false };
	if (status === 403) return { ok: false, code: 'forbidden', retryable: false };
	if (status === 429) return { ok: false, code: 'rate_limited', retryable: true };
	return { ok: false, code: 'internal', retryable: status >= 500 };
}

function isApiBody(b: unknown): b is ApiOk<unknown> | ApiError {
	return typeof b === 'object' && b !== null && typeof (b as { ok?: unknown }).ok === 'boolean';
}

export async function request<T>(
	path: string,
	init: RequestInit = {},
	fetchFn: typeof fetch = fetch
): Promise<ApiResult<T>> {
	const headers = new Headers(init.headers);
	if (!headers.has('accept')) headers.set('accept', 'application/json');
	if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
	let res: Response;
	try {
		res = await fetchFn(path, { ...init, headers });
	} catch {
		return { ok: false, code: 'network', retryable: true };
	}
	const body: unknown = await res.json().catch(() => null);
	if (isApiBody(body) && body.ok === res.ok) return body as ApiOk<T> | ApiError;
	if (res.ok) return { ok: true, data: body as T };
	return fromStatus(res.status);
}

const send =
	(method: string) =>
	<T>(path: string, body?: unknown, fetchFn?: typeof fetch) =>
		request<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }, fetchFn);

export const api = {
	get: <T>(path: string, fetchFn?: typeof fetch) => request<T>(path, { method: 'GET' }, fetchFn),
	post: send('POST'),
	put: send('PUT'),
	patch: send('PATCH'),
	delete: send('DELETE')
};

/** AR-28: which full-screen state a failed page load renders; null = the screen shows the error inline. */
export function pageStateFor(err: ApiError | NetworkError): 'S-02' | 'S-03' | 'S-09' | 'S-10' | null {
	if (err.code === 'not_found') return 'S-03';
	if (err.code === 'starting') return 'S-09';
	if (err.code === 'offline_worker') return 'S-10';
	if (['internal', 'bad_request', 'forbidden', 'admin_only'].includes(err.code)) return 'S-02';
	return null;
}
