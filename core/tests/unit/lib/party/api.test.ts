import { expect, test } from 'bun:test';
import { adminRequest, expiredSignInHref } from '$lib/admin/api';
import { errorCopy } from '$lib/copy/errors';
import { t as admin } from '$lib/copy/en-admin';
import type { ApiError } from '$lib/contract';
import { api, pageStateFor, request } from '$lib/party/api';

const json = (status: number, body: unknown) =>
	(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

test('AR-27: a 403 locked maps to the C-24 string with the host name', async () => {
	const res = await api.post(
		'/api/room/skip',
		{},
		json(403, {
			ok: false,
			code: 'locked',
			detail: { host: 'p-alex' },
			retryable: false
		})
	);
	expect(res).toEqual({ ok: false, code: 'locked', detail: { host: 'p-alex' }, retryable: false });
	if (res.ok) throw new Error('expected an error');
	const names: Record<string, string> = { 'p-alex': 'Alex' };
	expect(errorCopy(res, (id) => names[id])).toBe('Only Alex can change this right now.');
	// An unknown host still reads as a sentence.
	expect(errorCopy(res)).toBe('Only Someone can change this right now.');
});

test('AR-27: a network failure is retryable and reads as the one offline phrase', async () => {
	const down = (async () => {
		throw new TypeError('Failed to fetch');
	}) as unknown as typeof fetch;
	const res = await api.get('/api/room', down);
	expect(res).toEqual({ ok: false, code: 'network', retryable: true });
	if (res.ok) throw new Error('expected an error');
	expect(errorCopy(res)).toBe('Reconnecting…');
});

test('AR-27: an ok body passes through, and a body that is not ApiOk|ApiError falls back on the status', async () => {
	expect(await api.get('/api/x', json(200, { ok: true, rev: 4, data: { n: 1 } }))).toEqual({
		ok: true,
		rev: 4,
		data: { n: 1 }
	});
	const html = (async () => new Response('<html>Bad gateway</html>', { status: 502 })) as unknown as typeof fetch;
	expect(await request('/api/x', {}, html)).toEqual({ ok: false, code: 'internal', retryable: true });
	expect(await request('/api/x', {}, json(404, 'nope'))).toEqual({ ok: false, code: 'not_found', retryable: false });
	expect(await request('/api/x', {}, json(503, null))).toEqual({ ok: false, code: 'starting', retryable: true });
});

test('AR-27: the body is sent as JSON', async () => {
	let seen: RequestInit | undefined;
	const spy = (async (_: string, init: RequestInit) => {
		seen = init;
		return new Response(JSON.stringify({ ok: true, data: null }));
	}) as unknown as typeof fetch;
	await api.put('/api/room/settings', { a: 1 }, spy);
	expect(seen?.method).toBe('PUT');
	expect(seen?.body).toBe('{"a":1}');
	const headers = seen?.headers as Headers;
	expect(headers.get('content-type')).toBe('application/json');
	expect(headers.get('accept')).toBe('application/json');
});

test("AR-27: a caller's headers survive in every HeadersInit shape, and its own content-type wins", async () => {
	const seen: Headers[] = [];
	const spy = (async (_: string, init: RequestInit) => {
		seen.push(init.headers as Headers);
		return new Response(JSON.stringify({ ok: true, data: null }));
	}) as unknown as typeof fetch;
	const body = 'a=1';
	await request('/api/x', { method: 'POST', body, headers: new Headers({ 'x-room': 'PINE42' }) }, spy);
	await request(
		'/api/x',
		{
			method: 'POST',
			body,
			headers: [
				['x-room', 'PINE42'],
				['content-type', 'text/plain']
			]
		},
		spy
	);
	await request('/api/x', { headers: { Accept: 'text/html' } }, spy);
	expect(seen.map((h) => [h.get('x-room'), h.get('content-type'), h.get('accept')])).toEqual([
		['PINE42', 'application/json', 'application/json'],
		['PINE42', 'text/plain', 'application/json'],
		[null, null, 'text/html']
	]);
});

test('AR-27: an unknown or missing code reads as the internal error, never a throw', () => {
	const unknown = { ok: false, code: 'brand_new_code', retryable: false } as unknown as ApiError;
	const missing = { ok: false, retryable: false } as unknown as ApiError;
	expect(errorCopy(unknown)).toBe('Something went wrong');
	expect(errorCopy(missing)).toBe('Something went wrong');
});

test('AR-27: a refusal that is not retryable does not say "Try again"', () => {
	for (const code of ['forbidden', 'admin_only', 'not_joined'] as const)
		expect(errorCopy({ ok: false, code, retryable: false }), code).not.toContain('Try again');
});

test('AR-28: a failed page load picks S-02, S-03, S-09 or S-10, and an inline error picks none', () => {
	expect(pageStateFor({ ok: false, code: 'not_found', retryable: false })).toBe('S-03');
	expect(pageStateFor({ ok: false, code: 'internal', retryable: true })).toBe('S-02');
	expect(pageStateFor({ ok: false, code: 'forbidden', retryable: false })).toBe('S-02');
	expect(pageStateFor({ ok: false, code: 'admin_only', retryable: false })).toBe('S-02');
	expect(pageStateFor({ ok: false, code: 'starting', retryable: true })).toBe('S-09');
	expect(pageStateFor({ ok: false, code: 'offline_worker', retryable: true })).toBe('S-10');
	expect(pageStateFor({ ok: false, code: 'locked', retryable: false })).toBeNull();
});

test('AR-29: an admin 401 sends the admin to A-04, which says "Paste the key again"', async () => {
	const hrefs: string[] = [];
	const res = await adminRequest(
		'/api/admin/library',
		{},
		(h) => hrefs.push(h),
		'/admin/library?q=a',
		json(401, { ok: false, code: 'not_joined', retryable: false })
	);
	expect(res.ok).toBe(false);
	expect(hrefs).toEqual(['/admin/sign-in?expired=1&next=%2Fadmin%2Flibrary%3Fq%3Da']);
	expect(expiredSignInHref('/admin')).toBe('/admin/sign-in?expired=1&next=%2Fadmin');
	expect(admin.admin.signIn.expiredTitle).toBe('Your session ran out');
	// D-46: a phone that joined the room is 403 admin_only without its admin session, and signs in the same way.
	await adminRequest(
		'/api/admin/x',
		{},
		(h) => hrefs.push(h),
		'/admin',
		json(403, { ok: false, code: 'admin_only', retryable: false })
	);
	expect(hrefs).toHaveLength(2);
	// Any other answer leaves the admin where they are.
	await adminRequest(
		'/api/admin/x',
		{},
		(h) => hrefs.push(h),
		'/admin',
		json(403, { ok: false, code: 'forbidden', retryable: false })
	);
	expect(hrefs).toHaveLength(2);
});
