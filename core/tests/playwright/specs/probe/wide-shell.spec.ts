// ENC-NGW-001 (wide.md §2 Canvas; AT-W-01, G-19-AT-06 wide): the (client) shell wider than 37.5em, on a real build.
// The canvas has no tab bar or rail (ENC-WIDE-001's, retired with it, AT-W-32): the top band leads, and the Now strip
// is the band along the foot, the full width, until ENC-NGW-003 redraws it. Its centre column scrolls on its own.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const NAV = 'nav[aria-label="Main"]';
const BAR = '.enc-canvas > [data-region="nowbar"]';
const PILL = `${BAR} .pill`;
const TOP = '[data-region="top-band"]';

const shot = async (page: Page, name: string) => {
	const dir = process.env.WIDE_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
};

test.describe('previewed', () => {
	test('AT-W-01: at 768 × 1024, 1024 × 768 and 1280 × 800 the top band leads and the band runs along the foot, with no tabs', async ({
		world
	}) => {
		const page = await world.openPhone('Ana');
		for (const [width, height] of [
			[768, 1024],
			[1024, 768],
			[1280, 800]
		] as const) {
			await page.setViewportSize({ width, height });
			await page.goto('/');
			const at = `${width} × ${height}`;
			await expect(page.locator(TOP), at).toBeVisible();
			await expect(page.locator(NAV), at).toHaveCount(0);
			const band = (await page.locator(BAR).boundingBox())!;
			expect(band.x, at).toBeCloseTo(0, 0);
			expect(band.x + band.width, at).toBeCloseTo(width, 0);
			expect(band.y + band.height, at).toBeCloseTo(height, 0);
			await expect(page.locator(`${BAR} .handle`), at).toBeHidden();
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), at).toBe(true);
			await shot(page, `canvas-${width}x${height}`);
		}
	});

	test('the band: Line and controls opens the drawer’s parts in the side panel, and the URL stays the page’s', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/');
		// G-19 §6 (#4963): the top band comes before the band in DOM order, so the keyboard reaches it first.
		const topFirst = await page.evaluate(
			([t, b]) => !!(document.querySelector(t)!.compareDocumentPosition(document.querySelector(b)!) & 4),
			[TOP, BAR]
		);
		expect(topFirst).toBe(true);
		// It opens the drawer's parts where the pill would (C-DRW-01), in the side panel (C1b, side-panel.spec.ts).
		await page.getByRole('button', { name: 'Line and controls' }).click();
		await expect(page).toHaveURL(/:\d+\/$/);
		await expect(page.locator('aside [data-region="song-card"]')).toBeVisible();
	});

	test('G-19-AT-06 (wide): with touch at 1280 a focused field hides the pill, and the top band stays', async ({
		world
	}) => {
		const page = await world.openPhone('Dee');
		await page.setViewportSize({ width: 1280, height: 800 });
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
		await page.goto('/search');
		await expect.poll(() => page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
		// Search's field takes focus on arrival.
		await expect(page.locator(`${BAR} [data-keyboard]`)).toHaveCount(1);
		await expect(page.locator(PILL)).toBeHidden();
		await expect(page.locator(TOP)).toBeVisible();
		await page.locator('input').first().blur();
		await expect(page.locator(PILL)).toBeVisible();
	});

	test('#6090 doors: Yours opens Playlists, the avatar opens You, and each has Back to Discover; the phone has neither', async ({
		world
	}) => {
		const page = await world.openPhone('Eve');
		await page.setViewportSize({ width: 1180, height: 820 });
		await page.goto('/');
		const yours = page.getByRole('region', { name: 'Yours' });
		await yours.getByRole('link', { name: /^Playlists/ }).click();
		await expect(page).toHaveURL(/\/playlists$/);
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/:\d+\/$/);
		await page.locator(`${TOP} a[href="/you"]`).click();
		await expect(page).toHaveURL(/\/you$/);
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/:\d+\/$/);
		// Cold, Back stays in the app: Discover in this entry's place.
		await page.goto('/playlists');
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/:\d+\/$/);

		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page.locator('[data-region="yours"]')).toHaveCount(0);
		await page.goto('/you');
		await expect(page.locator('[data-region="discover-back"]')).toHaveCount(0);
	});
});
