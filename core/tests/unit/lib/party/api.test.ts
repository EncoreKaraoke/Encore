import { expect, test } from 'bun:test';
import { adminRequest, expiredSignInHref } from '$lib/admin/api';
import { errorCopy } from '$lib/copy/errors';
import { t as admin } from '$lib/copy/en-admin';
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
	expect((seen?.headers as Record<string, string>)['content-type']).toBe('application/json');
});

test('AR-28: a failed page load picks S-02, S-03, S-09 or S-10, and an inline error picks none', () => {
	expect(pageStateFor({ ok: false, code: 'not_found', retryable: false })).toBe('S-03');
	expect(pageStateFor({ ok: false, code: 'internal', retryable: true })).toBe('S-02');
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
	expect(admin.admin.signIn.expiredLine).toContain('Paste the key again');
	// Any other answer leaves the admin where they are.
	await adminRequest(
		'/api/admin/x',
		{},
		(h) => hrefs.push(h),
		'/admin',
		json(403, { ok: false, code: 'admin_only', retryable: false })
	);
	expect(hrefs).toHaveLength(1);
});
