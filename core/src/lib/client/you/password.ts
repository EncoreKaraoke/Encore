// G-32 Set or change password: the checks made before anything is sent, and what the server's answer means for the
// sheet. Pure, so it is unit-tested apart from the sheets.
import { PASSWORD_MIN, USERNAME_RE } from '$lib/contract/me';

/** Why Save password can't send yet (§5): too short goes before don't match. */
export function passwordProblem(pw1: string, pw2: string): 'short' | 'match' | null {
	if ([...pw1].length < PASSWORD_MIN) return 'short';
	if (pw1 !== pw2) return 'match';
	return null;
}

/** The username as the server keeps it (lower-cased, trimmed), or null when it isn't 3-24 letters, numbers or _. */
export function usernameOf(raw: string): string | null {
	const name = raw.trim().toLowerCase();
	return USERNAME_RE.test(name) ? name : null;
}

/** Where a refused `PUT /api/me/password` shows (§5): beside a field, on the plate, or as Couldn't save. */
export type Refusal = 'taken' | 'wrongPassword' | 'rateLimited' | 'couldntSave';
export function refusalOf(code: string): Refusal {
	if (code === 'duplicate') return 'taken';
	if (code === 'bad_login') return 'wrongPassword';
	if (code === 'rate_limited') return 'rateLimited';
	return 'couldntSave';
}
