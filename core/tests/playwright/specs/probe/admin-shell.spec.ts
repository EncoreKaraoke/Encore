// ENC-ADMA-001 (00-shell §9 tests 1-3) on a real core: the admin gate, the log link's key leaving the URL before the
// page sends anything, and a session that ends mid-use coming back through sign-in, on a box that is not previewed
// (ENC-ADMA-090). "Lands on A-06" is /admin, Admin home (#2081).
import { test, expect } from '../../world/fixtures';
import { TEST_HOST_KEY } from '../../world/core';
import { readsOf } from '../../world/live';
import { t } from '$lib/copy/en-admin';
import type { Browser, Page } from '@playwright/test';

// The admin URLs of 01 §2.2 a signed-out browser may not see; unbuilt ones are gated by the catch-all route.
const GATED = [
	'/admin',
	'/admin?at=theo',
	'/admin/workers',
	'/admin/library/m-1',
	'/admin/storage',
	'/admin/access',
	'/admin/about'
];

async function freshPage(browser: Browser, baseURL: string): Promise<Page> {
	const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
	return context.newPage();
}

test('ADM-SH-01 gate: signed out, admin URLs land on /admin/sign-in?next=… and /api/admin/* GETs are 401', async ({
	world,
	browser
}) => {
	const page = await freshPage(browser, world.baseURL);
	for (const path of GATED) {
		await page.goto(path);
		await expect(page, path).toHaveURL(`${world.baseURL}/admin/sign-in?next=${encodeURIComponent(path)}`);
		await expect(page.getByRole('heading', { name: 'Server admin' }), path).toBeVisible();
	}
	// The doors render signed out, never a redirect.
	await page.goto('/admin/sign-in');
	await expect(page).toHaveURL(`${world.baseURL}/admin/sign-in`);
	const key = await page.goto('/admin/key');
	expect(page.url()).toBe(`${world.baseURL}/admin/key`);
	expect(key?.status()).toBe(200);
	// The unit test walks every route file (tests/unit/routes/admin/gate.test.ts); these are the live ones.
	for (const api of ['/api/admin/workers', '/api/admin/profile', '/api/admin/link', '/api/admin/metrics']) {
		const res = await page.request.get(api);
		expect(res.status(), api).toBe(401);
		expect(await res.json(), api).toMatchObject({ ok: false, code: 'not_joined' });
	}
});

test('ADM-SH-02 fragment: the key is stripped before the first request, no request carries it, and it lands on /admin', async ({
	world,
	browser
}) => {
	const page = await freshPage(browser, world.baseURL);
	// Timestamps on the page's own clock: when the fragment left, and when the page first asked the network anything.
	await page.addInitScript(() => {
		const w = window as unknown as { __strippedAt?: number; __firstCallAt?: number };
		const replace = history.replaceState.bind(history);
		// SvelteKit's own replaceState at start keeps the URL, so only the call that removed `k=` counts.
		history.replaceState = (...args: Parameters<History['replaceState']>) => {
			const had = location.hash.includes('k=');
			replace(...args);
			if (w.__strippedAt === undefined && had && !location.hash.includes('k=')) w.__strippedAt = performance.now();
		};
		const first = () => (w.__firstCallAt ??= performance.now());
		const f = window.fetch.bind(window);
		window.fetch = ((...args: Parameters<typeof fetch>) => (first(), f(...args))) as typeof fetch;
		const open = XMLHttpRequest.prototype.open;
		XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]) {
			first();
			return (open as (...a: unknown[]) => void).apply(this, args);
		} as typeof open;
		const beacon = navigator.sendBeacon?.bind(navigator);
		if (beacon) navigator.sendBeacon = (...args: Parameters<Navigator['sendBeacon']>) => (first(), beacon(...args));
	});
	const requests: { url: string; referer: string }[] = [];
	page.on('request', (r) => requests.push({ url: r.url(), referer: r.headers()['referer'] ?? '' }));
	const posts: string[] = [];
	page.on('request', (r) => {
		if (r.method() === 'POST') posts.push(r.url());
	});

	await page.goto(`/admin#k=${TEST_HOST_KEY}`);
	await page.waitForURL((u) => u.pathname === '/admin');
	await expect(page.getByRole('heading', { level: 1, name: 'Admin home' })).toBeVisible();

	const timing = await page.evaluate(() => {
		const w = window as unknown as { __strippedAt?: number; __firstCallAt?: number };
		const calls = performance
			.getEntriesByType('resource')
			.filter((e) => ['fetch', 'xmlhttprequest', 'beacon'].includes((e as PerformanceResourceTiming).initiatorType))
			.map((e) => e.startTime);
		return { strippedAt: w.__strippedAt, firstCallAt: w.__firstCallAt, firstResourceCall: Math.min(...calls) };
	});
	expect(timing.strippedAt, 'the fragment was stripped with replaceState').toBeDefined();
	expect(timing.firstCallAt, 'the page signed in with a request').toBeDefined();
	expect(timing.strippedAt!).toBeLessThan(timing.firstCallAt!);
	expect(timing.strippedAt!).toBeLessThan(timing.firstResourceCall);
	expect(posts.some((u) => new URL(u).pathname === '/api/admin/session')).toBe(true);
	for (const r of requests) {
		expect(r.url, 'no request URL carries the key').not.toContain(TEST_HOST_KEY);
		expect(r.referer, 'no Referer carries the key').not.toContain(TEST_HOST_KEY);
	}
	expect(await page.evaluate(() => location.href)).not.toContain('k=');
	// Sign-in is a moment (AR-30): it replaced itself, so it is not one Back away.
	expect(await page.evaluate(() => location.pathname)).toBe('/admin');
});

test('ADM-SH-02 link while signed in: the key is dropped and nothing is sent', async ({ world, browser }) => {
	const page = await freshPage(browser, world.baseURL);
	await world.becomeHost(page);
	const sessionPosts: string[] = [];
	page.on('request', (r) => {
		if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/admin/session') sessionPosts.push(r.url());
	});
	await page.goto(`/admin#k=${TEST_HOST_KEY}`);
	await expect(page.getByRole('heading', { level: 1, name: 'Admin home' })).toBeVisible();
	await expect.poll(() => page.evaluate(() => location.hash)).toBe('');
	expect(sessionPosts).toEqual([]);
});

test('ADM-SH-18: signed in, the admin page opens /ws?role=admin and shows no banner; sign-in opens no admin socket', async ({
	world,
	browser
}) => {
	const isAdminSocket = (url: string) => new URL(url).searchParams.get('role') === 'admin';
	const signedOut = await freshPage(browser, world.baseURL);
	const outSockets: string[] = [];
	signedOut.on('websocket', (ws) => void (isAdminSocket(ws.url()) && outSockets.push(ws.url())));
	await signedOut.goto('/admin');
	await signedOut.waitForURL((u) => u.pathname === '/admin/sign-in');
	await signedOut.waitForTimeout(500);
	expect(outSockets, 'a refused admin socket on sign-in would read as offline').toEqual([]);

	const page = await freshPage(browser, world.baseURL);
	await world.becomeHost(page);
	const opened = page.waitForEvent('websocket', (ws) => isAdminSocket(ws.url()));
	await page.goto('/admin');
	await expect(page.getByRole('heading', { level: 1, name: 'Admin home' })).toBeVisible();
	await opened;
	await expect(page.locator('[data-region="admin-conn-banner"]')).toHaveCount(0);
});

test('ADM-SH-21 (#5253): offline and back are read once each from a status region in the page from boot; the plate is none', async ({
	world,
	browser
}) => {
	const page = await freshPage(browser, world.baseURL);
	await world.becomeHost(page);
	await page.goto('/admin');
	await expect(page.getByRole('heading', { level: 1, name: 'Admin home' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	const said = await readsOf(page, '[data-region="admin-conn-status"]');
	const plate = page.locator('[data-region="admin-conn-banner"]');

	await page.context().setOffline(true);
	await expect(plate).toContainText(t.admin.conn.title, { timeout: 10_000 });
	await expect(page.locator('[data-region="admin-conn-banner"]:is([role], [aria-live])')).toHaveCount(0);
	await page.context().setOffline(false);
	await expect(plate).toHaveText(t.admin.conn.back, { timeout: 10_000 });
	await expect(plate).toHaveCount(0, { timeout: 4_000 });
	expect(await said()).toEqual([`${t.admin.conn.title} ${t.admin.conn.line}`, t.admin.conn.back]);
});

test('ADM-SH-03 expiry: a revoked session goes back through sign-in, with the banner, and returns to `next`', async ({
	world,
	browser
}) => {
	const page = await freshPage(browser, world.baseURL);
	await world.becomeHost(page);
	await page.goto('/admin');
	await expect(page.getByRole('heading', { level: 1, name: 'Admin home' })).toBeVisible();

	// Revoke server-side from another browser: "sign out everywhere" ends this page's session too.
	const other = await browser.newContext({ baseURL: world.baseURL });
	expect((await other.request.post('/api/admin/session', { data: { key: TEST_HOST_KEY } })).status()).toBe(200);
	expect((await other.request.delete('/api/admin/sessions')).status()).toBe(200);
	await other.close();

	// The next admin call is a 401 not_joined: the AR-29 trip (sessionLost, unit-tested) lands here.
	const refused = await page.request.get('/api/admin/workers');
	expect(refused.status()).toBe(401);
	await page.goto('/admin/sign-in?expired=1&next=%2Fadmin%3Fat%3Dtheo');
	await expect(page.getByRole('status').filter({ hasText: 'Your session ran out' })).toBeVisible();

	// A wrong key first: the one message, the field marked.
	const field = page.getByLabel('Admin key');
	await expect(field).toHaveAttribute('type', 'password');
	await expect(field).toHaveAttribute('autocomplete', 'off');
	await field.fill('wrong');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('alert')).toHaveText("That's not the admin key.");
	await expect(field).toHaveAttribute('aria-invalid', 'true');

	await field.fill(TEST_HOST_KEY);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => u.pathname === '/admin' && u.searchParams.get('at') === 'theo');
	await expect(page.getByRole('heading', { level: 1, name: 'Admin home' })).toBeVisible();
});

test('A-20-AT-02: Sign out everywhere lands on plain sign-in, never the session-ran-out panel', async ({
	world,
	browser
}) => {
	const page = await freshPage(browser, world.baseURL);
	await world.becomeHost(page);
	const socket = page.waitForEvent('websocket', (ws) => new URL(ws.url()).searchParams.get('role') === 'admin');
	await page.goto('/admin/access');
	await (await socket).waitForEvent('framereceived');
	// Sign-in's data is held, so the socket's 4401 close (the server ending this session) lands mid-navigation.
	await page.route('**/admin/sign-in/__data.json*', async (r) => {
		await new Promise((done) => setTimeout(done, 1500));
		await r.continue();
	});
	await page.getByRole('button', { name: /^Sign out everywhere/ }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out everywhere' }).click();
	await expect(page.getByRole('heading', { name: 'Server admin' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	expect(page.url()).toBe(`${world.baseURL}/admin/sign-in`);
	await expect(page.getByRole('status').filter({ hasText: 'Your session ran out' })).toHaveCount(0);
});

test('A-20: Sign out everywhere ends the session but its reply is lost → the session-ran-out sign-in, not a dead page', async ({
	world,
	browser
}) => {
	const page = await freshPage(browser, world.baseURL);
	await world.becomeHost(page);
	const socket = page.waitForEvent('websocket', (ws) => new URL(ws.url()).searchParams.get('role') === 'admin');
	await page.goto('/admin/access');
	const ws = await socket;
	await ws.waitForEvent('framereceived');
	// The server ends every session and closes this page's socket with 4401; the reply never reaches the page.
	await page.route('**/api/admin/sessions', async (r) => {
		if (r.request().method() !== 'DELETE') return r.continue();
		await r.fetch();
		// The close can land before the reply is back; waiting on an event already gone would hang.
		if (!ws.isClosed()) await ws.waitForEvent('close');
		await r.abort();
	});
	await page.getByRole('button', { name: /^Sign out everywhere/ }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out everywhere' }).click();
	await page.waitForURL((u) => u.pathname === '/admin/sign-in');
	expect(page.url()).toBe(`${world.baseURL}/admin/sign-in?expired=1&next=%2Fadmin%2Faccess`);
});

test('ENC-ADMA-090: signed in, an unknown admin URL is the admin error page inside the admin shell', async ({
	world,
	browser
}) => {
	const page = await freshPage(browser, world.baseURL);
	await world.becomeHost(page);
	const res = await page.goto('/admin/no-such-screen');
	expect(res?.status()).toBe(404);
	await expect(page.locator('[data-region="admin-shell"]')).toHaveCount(1);
	await expect(page.locator('[data-region="admin-error"]')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Back to the room' })).toHaveCount(0);
});

// 00-shell §9.3 with A-12's edited lyric line (ADM-SH-13) is a12-seed.spec.ts's "A-12-AT-06" test.

test('A-04: Sign in tapped before the page hydrates is held, never a POST that answers 403 and a blank page', async ({
	world,
	browser
}) => {
	// With scripts off the page is what a slow first load shows before it hydrates.
	const context = await browser.newContext({ baseURL: world.baseURL, javaScriptEnabled: false });
	const page = await context.newPage();
	const posts: string[] = [];
	page.on('request', (r) => void (r.method() === 'POST' && posts.push(r.url())));
	await page.goto('/admin/sign-in');
	const field = page.getByLabel('Admin key');
	await field.fill(TEST_HOST_KEY);
	for (const [how, tap] of [
		['the button', () => page.getByRole('button', { name: 'Sign in' }).click({ force: true, timeout: 5_000 })],
		['Enter', () => field.press('Enter', { timeout: 5_000 })]
	] as const) {
		await tap();
		await page.waitForTimeout(500);
		expect(posts, `${how} sent nothing`).toEqual([]);
		await expect(page.getByRole('heading', { name: 'Server admin' }), `${how} left A-04 up`).toBeVisible();
	}
	await context.close();
});

test('#5287: no seed and no snapshot for 10 s says so; Try again dials again and keeps the page', async ({
	world,
	browser
}) => {
	const page = await freshPage(browser, world.baseURL);
	expect((await page.request.post('/api/admin/session', { data: { key: TEST_HOST_KEY } })).status()).toBe(200);
	// The socket opens and says nothing (the admin channel has no liveness watchdog), and the page's seed is cut.
	let silent = true;
	await page.routeWebSocket(/\/ws\?role=admin/, (ws) => void (silent || ws.connectToServer()));
	await page.route('**/admin/network', async (route) => {
		const res = await route.fetch();
		await route.fulfill({ response: res, body: (await res.text()).replace('seed:{', 'seed:null,cut:{') });
	});
	await page.goto('/admin/network');
	const stalled = page.getByRole('alert').filter({ hasText: t.admin.common.loadFailed });
	await expect(stalled).toBeVisible({ timeout: 15_000 });
	silent = false;
	// A full reload would drop this; the refetch keeps the page.
	await page.evaluate(() => ((window as { kept?: boolean }).kept = true));
	await stalled.getByRole('button', { name: t.admin.common.retry }).click();
	await expect(stalled).toHaveCount(0);
	await expect(page.locator('[data-region="admin-pill"]')).toBeVisible();
	expect(await page.evaluate(() => (window as { kept?: boolean }).kept)).toBe(true);
});
