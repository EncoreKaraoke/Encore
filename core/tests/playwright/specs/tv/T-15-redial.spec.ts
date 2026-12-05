// T-15 (#2125 follow-up): "This one opens by itself when there's room" is true. With room for one cookieless screen
// (ENCORE_MAX_SCREENS=1) and a script holding it, a new TV with no cookie is one too many and shows T-15; it asks again
// every 8 s (PartyClient FULL_RETRY_MS), and once the slot frees it is let in and leaves T-15 by itself.
import WebSocket from 'ws';
import { request } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1', ENCORE_MAX_SCREENS: '1' } });

test('a too-many TV asks again every 8 s and leaves T-15 once a slot frees', async ({ world, browser }) => {
	test.setTimeout(90_000);
	// A script's screen takes the one cookieless slot.
	const holder = new WebSocket(`${world.baseURL.replace(/^http/, 'ws')}/ws?role=tv`);
	await new Promise((r, j) => (holder.once('open', r), holder.once('error', j)));
	holder.send(JSON.stringify({ t: 'hello' }));
	await new Promise((r) => holder.once('message', r));

	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	await ctx.addInitScript(soundOn);
	try {
		const page = await ctx.newPage();
		// No cookie for this TV: drop the page's own Set-Cookie, so its socket is cookieless, as a shell's can be.
		// `route.fetch()` would store the cookie in this context, so the page and its data come through one of its own.
		const api = await request.newContext();
		await page.route('**/*', async (route) => {
			if (!['document', 'fetch'].includes(route.request().resourceType())) return route.continue();
			const res = await api.fetch(route.request());
			const headers = { ...res.headers() };
			delete headers['set-cookie'];
			await route.fulfill({ status: res.status(), headers, body: await res.body() });
		});
		const dials: number[] = [];
		page.on('websocket', () => dials.push(Date.now()));
		await page.goto('/tv?ui=next');
		expect(
			(await ctx.cookies()).map((c) => c.name),
			'a cookieless TV'
		).toEqual([]);
		const root = page.locator('[data-ui="enc-tv"]');
		await expect(root).toHaveAttribute('data-screen', 'T-15', { timeout: 15_000 });
		await expect(root).toHaveAttribute('data-connection', 'full');
		await expect(page.locator('[data-shut-out="too-many"]')).toContainText('This party already shows on 1 screen.');
		// It asks again, about 8 s apart, and stays T-15 (never T-16) while the room is full.
		await expect.poll(() => dials.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
		expect(dials[1]! - dials[0]!).toBeGreaterThanOrEqual(7_500);
		await expect(root).toHaveAttribute('data-screen', 'T-15');
		// The slot frees: by the next ask the TV is in, online, and off T-15 by itself.
		holder.close();
		await expect(root).not.toHaveAttribute('data-screen', 'T-15', { timeout: 12_000 });
		await expect(root).toHaveAttribute('data-connection', 'online');
	} finally {
		holder.close();
		await ctx.close();
	}
});
