// #1637: a phone that LOADS a page while offline gets its bar's "Reconnecting…", as a phone that goes offline after
// loading does, and the page fills in by itself when the network is back. It used to be grey rows with no dock and
// nothing to tap. Discover at / has the new Now bar since the switch (#2007); the old /queue keeps the old dock.
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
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
	await maya.locator(`${BAR}, ${SEL.dock}`).first().waitFor({ state: 'attached' });
	return maya;
}

/** The new Now bar (G-18) on Discover at / since the switch (#2007); the old dock on /queue until #2821. */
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

// The old dock still serves the old /queue until Room settings' switch deletes both (#2821).
test('#1637 · /queue loaded offline shows the dock saying Reconnecting, and fills in when back online', async ({
	world
}) => {
	test.setTimeout(90_000);
	const maya = await installedPhone(world);
	await maya.goto('/queue');
	await maya.context().setOffline(true);
	await maya.reload();
	const dock = maya.locator(SEL.dock);
	await expect(dock, 'no dock on a tab loaded offline').toBeVisible({ timeout: 10_000 });
	await expect(maya.locator(SEL.npStripOffline), 'the dock never said Reconnecting').toBeVisible();
	await maya.context().setOffline(false);
	await expect(maya.locator('[data-room-pending]'), 'the tab never filled in').toHaveCount(0, { timeout: 30_000 });
	await expect(maya.locator(SEL.npStripOffline), 'still Reconnecting once back online').toHaveCount(0, {
		timeout: 30_000
	});
	await expect(dock).toBeVisible();
});

test('#1637 · a guest who never joined, loaded with /api/me unreachable, lands on the join screen when it answers', async ({
	browser,
	world
}) => {
	const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: world.baseURL });
	const guest = await ctx.newPage();
	try {
		// `/queue`: it has no server load, so only the phone's own answer sends it to G-02 (`/` is sent by the server).
		await guest.route('**/api/me', (r) => r.abort('internetdisconnected'));
		await guest.goto('/queue');
		await expect(guest.locator(SEL.npStripOffline)).toBeVisible({ timeout: 6_000 });
		await guest.unroute('**/api/me');
		await expect(guest.locator(SEL.joinColumn), 'the guest never got the join screen').toBeVisible({ timeout: 10_000 });
		await expect(guest).toHaveURL(/\/join$/);
		await expect(guest.locator(SEL.dock), 'a dock stayed on the join screen').toHaveCount(0);
	} finally {
		await ctx.close();
	}
});
