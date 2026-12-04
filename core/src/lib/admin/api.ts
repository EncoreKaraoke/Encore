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
	// No admin session: 401 not_joined with no session at all, 403 admin_only from a joined phone (03 §1.3, D-46).
	if (!res.ok && (res.code === 'not_joined' || res.code === 'admin_only')) onExpired(expiredSignInHref(next));
	return res;
}
