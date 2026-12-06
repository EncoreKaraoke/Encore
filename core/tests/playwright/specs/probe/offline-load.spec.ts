// #1637: a phone that LOADS a page while offline gets its bar's "Reconnecting…", as a phone that goes offline after
// loading does, and the page fills in by itself when the network is back. It used to be grey rows with no dock and
// nothing to tap. Discover at / has the Now bar (G-18). The old dock, its `/queue` and that page's own client-side
// way to G-02 went with the old dock; every (client) page is sent to `/join` by its server guard (AR-31, route-groups).
import { test, expect, type World } from '../../world/fixtures';
import type { Page, TestInfo } from '@playwright/test';

/** A joined phone under the service worker, which is what serves the app shell to a reload with no network. */
async function installedPhone(world: World): Promise<Page> {
	const maya = await world.openPhone('Maya');
	await maya.evaluate(() => navigator.serviceWorker.ready.then(() => true));
	await maya.reload();
	await expect
		.poll(() => maya.evaluate(() => !!navigator.serviceWorker?.controller), {
			timeout: 10_000,
			message: 'the service worker did not control the phone after a reload'
		})
		.toBe(true);
	await maya.locator(BAR).first().waitFor({ state: 'attached' });
	return maya;
}

/** The Now bar (G-18), on Discover at `/`. */
const BAR = '[data-region="nowbar"]';
/** S-01, the connection banner (conn-banner.spec.ts). */
const BANNER = '[data-region="conn-banner"]';

async function frame(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	for (const width of [390, 320]) {
		await page.setViewportSize({ width, height: 844 });
		const path = testInfo.outputPath(`${name}-${width}.png`);
		await page.screenshot({ path });
		await testInfo.attach(`${name}-${width}.png`, { path, contentType: 'image/png' });
	}
	await page.setViewportSize({ width: 390, height: 844 });
}

test('#1637, S-01 · / loaded offline shows the Now bar and the banner saying Reconnecting, which clears when back online', async ({
	world
}, testInfo) => {
	test.setTimeout(90_000);
	const maya = await installedPhone(world);
	await maya.context().setOffline(true);
	await maya.reload();
	// With no turn in the line the pill has nothing to keep, so the S-01 banner is what says it (3 s to show).
	const banner = maya.locator(BANNER);
	await expect(maya.locator(BAR), 'no Now bar on Discover loaded offline').toBeVisible({ timeout: 10_000 });
	await expect(banner, 'the banner never said Reconnecting').toContainText('Reconnecting…', { timeout: 10_000 });
	await frame(maya, testInfo, 'offline-load');

	await maya.context().setOffline(false);
	await expect(banner, 'still Reconnecting once back online').not.toContainText('Reconnecting', { timeout: 30_000 });
	await expect(maya.locator(BAR)).toBeVisible();
	await frame(maya, testInfo, 'back-online');
});
