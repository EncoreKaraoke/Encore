// G-02 §7: what a room code's preview says, for the code form. Only the status is read here (D-33).

/** `go`: a party answers (open, full or just ended: G-01 or S-11 says which on `/join/{code}`). */
export type FindOutcome = 'go' | 'wrong' | 'expired' | 'rate' | 'error';

export function outcomeOf(status: number, code: string | undefined): FindOutcome {
	if (status >= 200 && status < 300) return 'go';
	if (status === 410 && code === 'code_expired') return 'expired';
	// A night still in its Undo window: its own G-01 view, not a plate.
	if (status === 410 || status === 409) return 'go';
	if (status === 404 || status === 400) return 'wrong';
	if (status === 429) return 'rate';
	return 'error';
}

/** `GET /api/join/{code}`; a network failure throws, so the S-01 banner speaks for it. */
export async function findParty(code: string, fetcher: typeof fetch = fetch): Promise<FindOutcome> {
	const res = await fetcher(`/api/join/${encodeURIComponent(code)}`);
	const body = (await res.json().catch(() => null)) as { code?: string } | null;
	return outcomeOf(res.status, body?.code);
}

/** D-32 `?state=code-wrong` / `code-expired`: the plate as a failed Find leaves it, with no request. */
export function fixturePlate(url: URL): 'wrong' | 'expired' | null {
	const states = url.searchParams.getAll('state').flatMap((s) => s.split(','));
	return states.includes('code-expired') ? 'expired' : states.includes('code-wrong') ? 'wrong' : null;
}
