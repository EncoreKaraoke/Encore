// G-02 Join: room code. What a code's preview status means for the form (§5, §7), the fixture plates (D-32), and the
// paste normalising the boxes rely on (AT-08).
import { test, expect } from 'bun:test';
import { findParty, fixturePlate, outcomeOf } from '$lib/client/join/find';
import { normaliseCode } from '$lib/client/join/code';
import { isStateName } from '$lib/server/dev/fixture-registry';

test('G-02 §7: an answer opens /join/{code}; not found and a bad shape are the wrong plate; a changed code its own', () => {
	expect(outcomeOf(200, undefined)).toBe('go');
	expect(outcomeOf(404, 'not_found')).toBe('wrong');
	expect(outcomeOf(400, 'bad_request')).toBe('wrong');
	expect(outcomeOf(410, 'code_expired')).toBe('expired');
	// A night in its Undo window, or a full party: G-01's ended view and S-11 live on /join/{code}.
	expect(outcomeOf(410, 'room_ended')).toBe('go');
	expect(outcomeOf(409, 'room_full')).toBe('go');
	expect(outcomeOf(429, 'rate_limited')).toBe('rate');
	expect(outcomeOf(500, 'internal')).toBe('error');
});

test('G-02 §7: Find asks GET /api/join/{code} and reads its error code', async () => {
	const asked: string[] = [];
	const fetcher = (async (url: string) => {
		asked.push(url);
		return new Response(JSON.stringify({ ok: false, code: 'code_expired' }), { status: 410 });
	}) as unknown as typeof fetch;
	expect(await findParty('PINE41', fetcher)).toBe('expired');
	expect(asked).toEqual(['/api/join/PINE41']);
	// No network: it throws, and the S-01 banner speaks for it.
	const down = (async () => Promise.reject(new TypeError('offline'))) as unknown as typeof fetch;
	expect(findParty('PINE42', down)).rejects.toThrow();
});

test('G-02-AT-05: ?state=code-wrong and code-expired are fixture states the door accepts, and the page reads them', () => {
	expect(isStateName('code-wrong')).toBe(true);
	expect(isStateName('code-expired')).toBe(true);
	expect(fixturePlate(new URL('http://x/join?at=arrive&state=code-wrong'))).toBe('wrong');
	expect(fixturePlate(new URL('http://x/join?at=arrive&state=lock-all,code-expired'))).toBe('expired');
	expect(fixturePlate(new URL('http://x/join?at=arrive'))).toBeNull();
});

test('G-02-AT-06/AT-08: typed spaces and a pasted link become the bare code', () => {
	expect(normaliseCode('pine 42')).toBe('PINE42');
	expect(normaliseCode('http://encore.local/join/PINE42')).toBe('PINE42');
});
