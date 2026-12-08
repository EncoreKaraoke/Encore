// G-04 Join: log in on this phone, the pure parts: what a login answer means, and the D-32 fixture plates.
import type { ApiResult } from '$lib/party/api';

export type LoginOutcome = 'in' | 'wrong' | 'wrongCode' | 'locked' | 'rule' | 'unsent' | 'error';

/** What `POST /api/account/login` (D-34), or the host-code reset, answered. Wrong name and wrong password are one
 *  answer, 401 `bad_login` (no enumeration, R1); on a reset it is a wrong code, and 400 `bad_request` a password the
 *  rule refuses (#3993, #3999). A page that isn't an API answer is decided by its status. */
export function loginOutcome(res: ApiResult<unknown>, resetting: boolean): LoginOutcome {
	if (res.ok) return 'in';
	if (res.code === 'network') return 'unsent';
	if (res.code === 'rate_limited') return 'locked';
	if (res.code === 'bad_login' || res.code === 'not_joined') return resetting ? 'wrongCode' : 'wrong';
	if (resetting && res.code === 'bad_request') return 'rule';
	return 'error';
}

/** D-32 `?state=login-error` / `login-locked`: the sheet's plate as a refused login leaves it, with no request. */
export function fixtureLoginPlate(url: URL): 'wrong' | 'locked' | null {
	const states = url.searchParams.getAll('state').flatMap((s) => s.split(','));
	return states.includes('login-locked') ? 'locked' : states.includes('login-error') ? 'wrong' : null;
}
