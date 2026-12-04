// G-04 Join: log in on this phone, the pure parts: what a login answer means, and the D-32 fixture plates.

/** What `POST /api/account/login` (D-34) answered. Wrong name and wrong password are one answer, 401 `bad_login`
 *  (no enumeration, R1). */
export function loginOutcome(status: number): 'in' | 'wrong' | 'locked' | 'error' {
	if (status >= 200 && status < 300) return 'in';
	if (status === 401) return 'wrong';
	if (status === 429) return 'locked';
	return 'error';
}

/** D-32 `?state=login-error` / `login-locked`: the sheet's plate as a refused login leaves it, with no request. */
export function fixtureLoginPlate(url: URL): 'wrong' | 'locked' | null {
	const states = url.searchParams.getAll('state').flatMap((s) => s.split(','));
	return states.includes('login-locked') ? 'locked' : states.includes('login-error') ? 'wrong' : null;
}
