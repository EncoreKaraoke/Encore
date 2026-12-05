// ENC-TVF-001 (TV-41, TV-46, TV-47): previewed (DL-BLD-58), `/tv?ui=next` is the new TV, and its first paint is the
// server's TvSnapshot: the right scene and the room's real code before the socket says anything. Plain `/tv` stays the
// old TV, previewed or not, so a box trying the new phone screens keeps a TV that plays.
// shortcut: the warm-start (< 1.5 s) and §8 base-tier budgets are measured by the TV perf harness (ENC-TVP-001,
// ENC-TVP-010) once it lands; the T- screens render inside the root as their tasks land.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { soundOn } from '../../world/tv-room';

const NEW_TV = 'data-ui="enc-tv"';
const html = async (page: Page, path: string) => (await page.request.get(path)).text();

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('TV-41, TV-46, TV-47: the first paint is the new TV with the real room before the socket connects; then it connects', async ({
		world,
		browser
	}, testInfo) => {
		const phone = await world.openPhone('Sam');
		// The server's HTML alone, no script run: the root, a scene and the room's code are in it.
		const first = await html(phone, '/tv?ui=next');
		expect(first).toContain(NEW_TV);
		expect(first).toMatch(/data-scene="[a-z-]+"/);
		expect(first).toContain(world.code);
		expect(await html(phone, '/tv')).not.toContain(NEW_TV);

		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 960, height: 540 } });
		await ctx.addInitScript(soundOn);
		try {
			// The socket is held: nothing it would send ever arrives.
			const held = await ctx.newPage();
			await held.routeWebSocket(/\/ws/, () => {});
			await held.goto('/tv?ui=next&shell=android');
			const root = held.locator('[data-ui="enc-tv"]');
			await expect(root).toHaveAttribute('data-scene', /^[a-z-]+$/);
			// The code as it is: a screen may space it for reading (T-02's "PINE 42").
			await expect(held.locator('[data-tv-code]')).toHaveAttribute('data-tv-code', world.code);
			await expect(root).toHaveAttribute('data-shell', 'android');
			await held.screenshot({ path: testInfo.outputPath('tvf001-held-960.png') });

			// The real socket: online, the same room, and its dial went to this page's own origin (TV-46).
			const live = await ctx.newPage();
			const dialed: string[] = [];
			live.on('websocket', (ws) => dialed.push(ws.url()));
			await live.goto('/tv?ui=next');
			await expect(live.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-connection', 'online');
			await expect(live.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-shell', 'browser');
			await expect(live.locator('[data-tv-code]')).toHaveAttribute('data-tv-code', world.code);
			expect(dialed.length).toBeGreaterThan(0);
			for (const u of dialed) expect(new URL(u).host).toBe(new URL(world.baseURL).host);
		} finally {
			await ctx.close();
		}
	});
});

test('unpreviewed, /tv?ui=next goes to the old /tv, which is unchanged', async ({ world }) => {
	const tv = await world.openTv();
	await tv.goto('/tv?ui=next');
	await expect(tv).toHaveURL(/\/tv$/);
	await expect(tv.locator('[data-ui="enc-tv"]')).toHaveCount(0);
	// The old TV's attract panel, with the room's code, as before.
	await expect(tv.getByText(world.code).first()).toBeVisible();
});
