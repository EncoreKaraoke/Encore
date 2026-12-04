// 00-shell §3.2: the key, typed or from the log link, swapped for an `encore_admin` session (D-03).
import { request } from '$lib/party/api';

export type SignInResult = 'ok' | 'wrong' | 'unreachable';

/** POSTs the key in the body, never the URL (ADM-SH-14). One answer for every refusal, as A-04 §7 says. */
export async function signInWithKey(key: string, fetchFn: typeof fetch = fetch): Promise<SignInResult> {
	const presented = key.trim();
	if (!presented) return 'wrong';
	const res = await request<{ until: string; via: 'key' }>(
		'/api/admin/session',
		{ method: 'POST', credentials: 'same-origin', body: JSON.stringify({ key: presented }) },
		fetchFn
	);
	if (res.ok) return 'ok';
	return res.code === 'forbidden' || res.code === 'bad_request' ? 'wrong' : 'unreachable';
}
