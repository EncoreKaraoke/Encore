// #3839: the shell every caller-scoped `/api/…` family shares. No caller is 401 `not_joined`, a gate answers before
// the cap, writes take one bucket per writer whichever family asks, a throw is `500 internal` naming nothing, and
// SvelteKit's own `error()` and `redirect()` still pass through.
import { test, expect, afterEach, spyOn } from 'bun:test';
import { error, redirect } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { takeWrite, withCaller, type CallerEvent, type Writer } from '$lib/server/http/with-caller';
import { BUCKET_SIZE } from '$lib/server/people/accounts';

const APP_KEY = Symbol.for('encore.app');
const now = 1_700_000_000_000;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function app() {
	const built = { now: () => now };
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = built;
	return built;
}
const event = { cookies: { get: () => undefined }, request: new Request('http://x/'), url: new URL('http://x/') };
const ev = event as unknown as CallerEvent;
const as = (id: string | null) => ({ tag: 'test', who: () => id, writer: (c: string) => ({ id: c, personId: null }) });
const body = async (res: Response) => [res.status, ((await res.json()) as { code?: string }).code ?? 'ok'];

test('no caller is 401 not_joined, and the handler never runs', async () => {
	app();
	let ran = false;
	const res = await withCaller(ev, as(null), () => ((ran = true), apiOk({})));
	expect(await body(res)).toEqual([401, 'not_joined']);
	expect(ran).toBe(false);
});

test('a gate answers before the cap: a refused caller spends no write', async () => {
	const box = app();
	const id = `gate-${now}`;
	const gate = () => apiFail(403, 'forbidden');
	for (let i = 0; i < BUCKET_SIZE + 2; i++) {
		const res = await withCaller(ev, { ...as(id), gate, cap: 'write' }, () => apiOk({}));
		expect(await body(res)).toEqual([403, 'forbidden']);
	}
	expect(takeWrite(box, { id, personId: null })).toBe(true);
});

test('a kept person has one bucket across their phones, through withCaller and the routes that take it themselves', async () => {
	const box = app();
	const person = `p-${now}`;
	const phones = [`s1-${now}`, `s2-${now}`].map((id) => ({ id, personId: person }));
	const viaWrapper = { tag: 'playlists', who: () => phones[0]!, cap: 'write' as const, writer: (c: Writer) => c };
	for (let i = 0; i < BUCKET_SIZE / 2; i++) {
		expect((await withCaller(ev, viaWrapper, () => apiOk({}))).status).toBe(200);
		expect(takeWrite(box, phones[1]!)).toBe(true);
	}
	expect(takeWrite(box, phones[0]!)).toBe(false);
	expect(takeWrite(box, phones[1]!)).toBe(false);
});

test('the write cap is per app: a new app starts every writer full', () => {
	const writer = { id: `fresh-${now}`, personId: null };
	const first = app();
	for (let i = 0; i < BUCKET_SIZE; i++) expect(takeWrite(first, writer)).toBe(true);
	expect(takeWrite(first, writer)).toBe(false);
	expect(takeWrite(app(), writer)).toBe(true);
});

test('Keep me / Delete me never hands a phone a fresh bucket: its singer is charged every time', () => {
	const box = app();
	const id = `cycler-${now}`;
	let taken = 0;
	// The #4000 review's attack: a person on, off, a new person on, off, ... while writing.
	for (let i = 0; i < 50; i++) {
		const personId = i % 2 === 0 ? `p${i}-${now}` : null;
		if (takeWrite(box, { id, personId })) taken++;
	}
	expect(taken).toBe(BUCKET_SIZE);
});

test('one write bucket per writer, shared by every family', async () => {
	app();
	const id = `shared-${now}`;
	const ok = () => apiOk({});
	for (let i = 0; i < BUCKET_SIZE / 2; i++) {
		expect((await withCaller(ev, { ...as(id), tag: 'nights', cap: 'write' }, ok)).status).toBe(200);
		expect((await withCaller(ev, { ...as(id), tag: 'playlists', cap: 'write' }, ok)).status).toBe(200);
	}
	const res = await withCaller(ev, { ...as(id), cap: 'write' }, ok);
	expect(await body(res)).toEqual([429, 'rate_limited']);
	expect(res.headers.get('Retry-After')).toBe('6');
	// Reads take nothing.
	expect((await withCaller(ev, as(id), ok)).status).toBe(200);
});

test('the host cap is its own: 20 a minute, Retry-After 60', async () => {
	app();
	const id = `host-${now}`;
	const ok = () => apiOk({});
	for (let i = 0; i < 20; i++) expect((await withCaller(ev, { ...as(id), cap: 'host' }, ok)).status).toBe(200);
	const res = await withCaller(ev, { ...as(id), cap: 'host' }, ok);
	expect(await body(res)).toEqual([429, 'rate_limited']);
	expect(res.headers.get('Retry-After')).toBe('60');
});

test('a throw is 500 internal naming nothing; the log has its request id and message; headers ride every answer', async () => {
	app();
	const logged = spyOn(console, 'error').mockImplementation(() => {});
	const headers = { 'cache-control': 'private, no-store' };
	const res = await withCaller(ev, { ...as('x'), headers }, () => {
		throw new TypeError('secret detail');
	});
	expect(res.status).toBe(500);
	expect(await res.json()).toEqual({ ok: false, code: 'internal', retryable: true });
	expect(res.headers.get('cache-control')).toBe('private, no-store');
	const lines = logged.mock.calls.map((c) => String(c[0]));
	expect(lines).toHaveLength(1);
	expect(lines[0]).toMatch(/^\[core\] test: error requestId=\S+ route=\/ status=500 TypeError: secret detail$/);
	logged.mockRestore();
	const refused = await withCaller(ev, { ...as(null), headers }, () => apiOk({}));
	expect(refused.headers.get('cache-control')).toBe('private, no-store');
});

test("SvelteKit's error() and redirect() pass through", async () => {
	app();
	await expect(withCaller(ev, as('x'), () => error(404, 'gone'))).rejects.toMatchObject({ status: 404 });
	await expect(withCaller(ev, as('x'), () => redirect(303, '/join'))).rejects.toMatchObject({
		status: 303,
		location: '/join'
	});
});
