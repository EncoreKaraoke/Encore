// #2539 (S-09-AT-11, AT-14, AT-09): a phone's socket answered `{ t: 'error', code: 'starting' }` on hello, on a real
// build, previewed (DL-BLD-58). The page's socket goes through Playwright, which answers hello as a box still starting
// until the test lets it through; everything else reaches the real server.
// shortcut: the server never answers `starting` yet (fixture-fault.ts `roomStarting`); this plays its part.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const WAKING = '[data-screen="S-09"]';
// S-01's trouble plate, not its brief "back" one.
const BANNER = '[data-region="conn-banner"]:not(.ok)';

/** Answers each hello with `starting` while `starting.on`, and passes everything through once it's off. */
async function startingSocket(page: Page) {
	const starting = { on: true };
	await page.routeWebSocket(/\/ws\?role=phone/, (ws) => {
		const server = ws.connectToServer();
		ws.onMessage((m) => {
			if (starting.on && JSON.parse(String(m)).t === 'hello')
				return ws.send(JSON.stringify({ t: 'error', code: 'starting' }));
			server.send(m);
		});
		server.onMessage((m) => ws.send(m));
	});
	return starting;
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('S-09-AT-11: a starting answer on hello shows S-09 with no S-01 banner; offline still shows it; then the page', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const sam = await world.openPhone('Sam');
		const starting = await startingSocket(sam);
		await sam.goto('/discover');
		await expect(sam.locator(WAKING)).toBeVisible({ timeout: 15_000 });
		await expect(sam.locator('[data-region="nowbar"]')).toHaveCount(0);
		// Past S-01's 3 s, with redials on the backoff: still no banner (AT-14).
		await sam.waitForTimeout(5_000);
		await expect(sam.locator(BANNER)).toHaveCount(0);
		// Really offline: S-01 after its 3 s (AT-09).
		await sam.context().setOffline(true);
		await expect(sam.locator(BANNER).first()).toBeVisible({ timeout: 10_000 });
		await sam.context().setOffline(false);
		// The box is up: the next hello gets the room, and the page is back at the same URL.
		starting.on = false;
		await expect(sam.locator(WAKING)).toHaveCount(0, { timeout: 30_000 });
		await expect(sam.locator('[data-region="nowbar"]')).toBeVisible();
		expect(new URL(sam.url()).pathname).toBe('/discover');
		await expect(sam.locator(BANNER)).toHaveCount(0);
	});
});
