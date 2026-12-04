// 00-shell §3.2: the key, typed or from the log link, swapped for an `encore_admin` session (D-03).
import { request } from '$lib/party/api';

/** Signed in, with the session's end for A-04's toast; or why not. */
export type SignInResult = { until: string } | 'wrong' | 'locked' | 'unreachable';

/** A-04 §11: past this a paste is no key, so it gets the wrong-key message without a request. */
export const KEY_MAX = 512;

/** POSTs the key in the body, never the URL (ADM-SH-14). One answer for every refusal, as A-04 §7 says; a 429 from a
 *  deployment that limits tries is its own (`locked`), and anything else is `unreachable`. */
export async function signInWithKey(key: string, fetchFn: typeof fetch = fetch): Promise<SignInResult> {
	const presented = key.trim();
	if (!presented || presented.length > KEY_MAX) return 'wrong';
	const res = await request<{ until: string; via: 'key' }>(
		'/api/admin/session',
		{ method: 'POST', credentials: 'same-origin', body: JSON.stringify({ key: presented }) },
		fetchFn
	);
	if (res.ok) return { until: res.data.until };
	if (res.code === 'forbidden' || res.code === 'bad_request') return 'wrong';
	return res.code === 'rate_limited' ? 'locked' : 'unreachable';
}
