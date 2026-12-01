// #1652: on Processing stats at 320 a table that runs past the card fades its cut-off column, so it reads as "more this
// way", and the fade goes once it is scrolled to the end. At 1280 the tables fit and show none. The machine facts
// are words, never a raw `contained false` or `accelerator cpu`.
import { test, expect } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Locator, Page, TestInfo } from '@playwright/test';

/** The fade's width: `--edge` drives the scroller's mask, 0 when there is nothing further. */
const edge = (scroller: Locator) =>
	scroller.evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--edge')) || 0);

async function frame(page: Page, testInfo: TestInfo, width: number, height: number): Promise<void> {
	await page.setViewportSize({ width, height });
	const path = testInfo.outputPath(`metrics-${width}.png`);
	await page.screenshot({ path });
	await testInfo.attach(`metrics-${width}`, { path, contentType: 'image/png' });
}

test('#1652 · a table cut off at 320 fades its edge until scrolled to the end; facts are words', async ({
	world
}, testInfo) => {
	test.setTimeout(120_000);
	await startFakeWorker(world);
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	await readySong(world, host, 'caroline');
	await host.setViewportSize({ width: 320, height: 568 });
	await host.goto('/metrics');
	// "Each step", the table the issue's frame shows cut off at "measured | a…".
	const steps = host.locator('.scroller', { hasText: 'remove vocals' }).first();
	await expect(steps).toBeVisible({ timeout: 20_000 });

	expect(await steps.evaluate((el) => el.scrollWidth > el.clientWidth), 'the table fits at 320').toBe(true);
	await expect.poll(() => edge(steps), { message: 'no fade on a table that runs past the card' }).toBeGreaterThan(0);
	await steps.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
	await expect.poll(() => edge(steps), { message: 'still fading at the end of the table' }).toBe(0);
	await steps.evaluate((el) => el.scrollTo({ left: 0 }));
	await steps.scrollIntoViewIfNeeded();
	await frame(host, testInfo, 320, 568);

	await expect(host.getByText('cpu cores', { exact: true })).toBeVisible();
	await expect(host.locator('main')).not.toContainText('contained');
	await expect(host.locator('main')).not.toContainText('accelerator');

	await frame(host, testInfo, 390, 844);
	await host.setViewportSize({ width: 1280, height: 800 });
	await expect(host.locator('.scroller').first()).toBeVisible();
	for (const s of await host.locator('.scroller').all()) {
		if (await s.evaluate((el) => el.scrollWidth <= el.clientWidth))
			expect(await edge(s), 'a table that fits fades').toBe(0);
	}
	await frame(host, testInfo, 1280, 800);
});
