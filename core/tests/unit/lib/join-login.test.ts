// G-04: what a login or reset answer means, and the D-32 plates.
import { expect, test } from 'bun:test';
import { fixtureLoginPlate, loginOutcome } from '$lib/client/join/login';
import { request } from '$lib/party/api';

/** The answer as the sheet reads it: through the typed client (#3993). `null`: no network. */
const answer = (status: number, body: string | null) =>
	request('/api/account/login', { method: 'POST' }, (async () => {
		if (body === null) throw new TypeError('Failed to fetch');
		return new Response(body, { status });
	}) as unknown as typeof fetch);
const fail = (code: string) => JSON.stringify({ ok: false, code, retryable: false });
const plain = JSON.stringify({ error: 'x' });

test('a login answer: in, wrong (401, one answer for name and password), locked, else an error', async () => {
	const login = async (status: number, body: string | null) => loginOutcome(await answer(status, body), false);
	expect(await login(200, JSON.stringify({ ok: true, data: { person: { name: 'Ana', slot: 1 } } }))).toBe('in');
	expect(await login(401, fail('bad_login'))).toBe('wrong');
	expect(await login(429, fail('rate_limited'))).toBe('locked');
	expect(await login(400, fail('bad_request'))).toBe('error');
	expect(await login(500, fail('internal'))).toBe('error');
	// #3993: a page that isn't an API answer is decided by its status; no network is its own plate.
	expect(await login(503, '<html>')).toBe('error');
	expect(await login(0, null)).toBe('unsent');
});

test('a reset answer: in, a wrong code, locked, the password rule (400), else an error (#3993, #3999)', async () => {
	const reset = async (status: number, body: string | null) => loginOutcome(await answer(status, body), true);
	expect(await reset(200, JSON.stringify({ ok: true, data: { person: { name: 'Ana', slot: 1 } } }))).toBe('in');
	expect(await reset(401, fail('bad_login'))).toBe('wrongCode');
	expect(await reset(429, fail('rate_limited'))).toBe('locked');
	expect(await reset(400, fail('bad_request'))).toBe('rule');
	// A page that isn't an API answer (a proxy's) is still decided by its status.
	expect(await reset(401, plain)).toBe('wrongCode');
	expect(await reset(400, plain)).toBe('rule');
	expect(await reset(502, '<html>')).toBe('error');
	expect(await reset(0, null)).toBe('unsent');
});

test('?state=login-error and login-locked set the plate; nothing else does', () => {
	const at = (q: string) => fixtureLoginPlate(new URL(`http://x/join/PINE42/login${q}`));
	expect(at('?at=arrive&state=returning,login-error')).toBe('wrong');
	expect(at('?state=returning&state=login-locked')).toBe('locked');
	expect(at('?at=arrive&state=returning')).toBeNull();
	expect(at('')).toBeNull();
});
