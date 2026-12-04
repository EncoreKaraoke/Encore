// AR-29: an admin call whose session ran out sends the admin to A-04, which says "Paste the key again".
import { request, type ApiResult } from '$lib/party/api';

/** A-04 with the expired banner, coming back to `next` after sign-in. */
export function expiredSignInHref(next: string): string {
	return `/admin/sign-in?expired=1&next=${encodeURIComponent(next)}`;
}

export async function adminRequest<T>(
	path: string,
	init: RequestInit,
	onExpired: (href: string) => void,
	next: string,
	fetchFn: typeof fetch = fetch
): Promise<ApiResult<T>> {
	const res = await request<T>(path, init, fetchFn);
	// 401 not_joined on /api/admin/* means the admin session is missing (03 §1.3).
	if (!res.ok && res.code === 'not_joined') onExpired(expiredSignInHref(next));
	return res;
}
