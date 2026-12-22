// ENC-WIDE-001 (02 C1, WIDE.md; G-19-AT-06 wide, AT-09): the (client) shell wider than a phone, on a real build,
// previewed (DL-BLD-58). Tablet keeps the pill and the tab bar; from 64em the tab bar is the rail on the left (the icon
// rail to 80em, the full rail with "Encore" from there) and the pill is the docked strip along the page column's
// bottom. shortcut: rooms have no name yet, so the brand line and the strip's party name are untested until one does.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const NAV = 'nav[aria-label="Main"]';
const BAR = '[data-region="nowbar"]';
const PILL = `${BAR} .pill`;

/** Each region's box, in CSS px. */
async function boxes(page: Page) {
	const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
	const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
	return { nav: await box(NAV), pill: await box(PILL), rem };
}

const shot = async (page: Page, name: string) => {
	const dir = process.env.WIDE_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
};

test.describe('previewed', () => {
	test('tablet (768 × 1024): the pill over the tab bar, both at the bottom, as on a phone', async ({ world }) => {
		const page = await world.openPhone('Ana');
		await page.setViewportSize({ width: 768, height: 1024 });
		await page.goto('/');
		const { nav, pill } = await boxes(page);
		expect(nav.y + nav.height).toBeCloseTo(1024, 0);
		expect(nav.width).toBeCloseTo(768, 0);
		expect(pill.y + pill.height).toBeLessThanOrEqual(nav.y + 0.5);
		await expect(page.locator(`${BAR} .handle`)).toBeVisible();
		await expect(page.locator(`${BAR} .side`)).toBeHidden();
		await shot(page, 'tablet-768x1024');
	});

	test('G-19-AT-09: at 1024 the icon rail, size.rail-icon wide, no brand; at 1280 the full rail with "Encore"', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		await page.setViewportSize({ width: 1024, height: 768 });
		await page.goto('/');
		let b = await boxes(page);
		expect(b.nav).toMatchObject({ x: 0, y: 0, height: 768 });
		expect(b.nav.width).toBeCloseTo(4.5 * b.rem, 0); // size.rail-icon: 72 px
		await expect(page.locator(NAV).getByText('Encore', { exact: true })).toBeHidden();
		await shot(page, 'wide-1024x768');

		await page.setViewportSize({ width: 1280, height: 800 });
		b = await boxes(page);
		expect(b.nav).toMatchObject({ x: 0, y: 0, height: 800 });
		expect(b.nav.width).toBeCloseTo(14 * b.rem, 0); // size.rail: 224 px
		await expect(page.locator(NAV).getByText('Encore', { exact: true })).toBeVisible();
		await expect(page.locator(NAV).getByRole('link', { name: 'Discover' })).toHaveAttribute('aria-current', 'page');
		await shot(page, 'wide-1280x800');

		await page.setViewportSize({ width: 1440, height: 900 });
		await shot(page, 'wide-1440x900');
	});

	test('the docked strip: along the page column from the rail’s edge, no handle, Line and controls opens the panel', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/');
		const { nav, pill } = await boxes(page);
		expect(pill.x).toBeCloseTo(nav.width, 0);
		expect(pill.x + pill.width).toBeCloseTo(1280, 0);
		expect(pill.y + pill.height).toBeCloseTo(800, 0);
		await expect(page.locator(`${BAR} .handle`)).toBeHidden();
		// G-19 §6 (#4963): the rail comes before the strip in DOM order, so the keyboard reaches it first.
		const railFirst = await page.evaluate(
			([n, p]) => !!(document.querySelector(n)!.compareDocumentPosition(document.querySelector(p)!) & 4),
			[NAV, PILL]
		);
		expect(railFirst).toBe(true);
		// The page makes room for the rail: nothing of it under the rail.
		const main = (await page.locator('.enc-shell-page').first().boundingBox())!;
		const pad = await page
			.locator('.enc-shell-page')
			.first()
			.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));
		expect(main.x + pad).toBeCloseTo(nav.width, 0);
		// It opens the drawer's parts where the pill would (C-DRW-01), in the side panel beside the page (C1b,
		// side-panel.spec.ts), so the URL stays the page's.
		await page.getByRole('button', { name: 'Line and controls' }).click();
		await expect(page).toHaveURL(/:\d+\/$/);
		await expect(page.locator('aside [data-region="song-card"]')).toBeVisible();
	});

	test('G-19-AT-06 (wide): with touch at 1280 a focused field hides the strip, and the rail stays', async ({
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
		await expect(page.locator(NAV)).toBeVisible();
		await page.locator('input').first().blur();
		await expect(page.locator(PILL)).toBeVisible();
	});
});
