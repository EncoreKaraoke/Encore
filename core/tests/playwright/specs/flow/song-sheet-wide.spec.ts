// G-10-AT-14 on an ENCORE_FIXTURES=1 build (the song-sheet probe's `?at=` shortcut): at 1280 the song sheet is the
// centred dialog, 546 px, with no handle and the place line plain; with the side panel open the panel stays in the DOM
// under it, out of reach, and shows again once the sheet closes. AR-32: Report's own URL loads cold over Discover.
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

const SHEET = '[data-region="song-sheet"]';
const PANEL = '[data-region="nowbar"][data-sided]';

test('G-10-AT-14: wide, the sheet is a 546 px dialog with no handle and a plain place line; the side panel stays', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/?at=arrive&state=joined');
	await page.locator('[data-region="nowbar"]').getByRole('button', { name: 'Line and controls' }).click();
	await expect(page.locator(PANEL)).toBeVisible();
	await page.locator('[data-shelf] [data-song-card="tile"] .open').first().click();
	const sheet = page.locator(SHEET);
	await expect(sheet).toBeVisible({ timeout: 10_000 });
	await expect(sheet).toHaveAttribute('data-enc-sheet', 'wide');
	expect(Math.round((await sheet.boundingBox())!.width)).toBe(546);
	await expect(sheet.locator('[data-region="sheet-handle"], .handle')).toHaveCount(0);
	const when = sheet.locator('[data-region="sheet-foot"] .when');
	await expect(when).toBeVisible();
	expect(await when.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
	// Under the open dialog the panel is still there, out of reach: the dialog is modal and Tab never leaves it.
	await expect(page.locator(PANEL)).toBeAttached();
	await expect(sheet).toHaveAttribute('aria-modal', 'true');
	for (let i = 0; i < 8; i++) {
		await page.keyboard.press('Tab');
		expect(await sheet.evaluate((e) => e.contains(document.activeElement)), `Tab ${i + 1}`).toBe(true);
	}
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);
	await expect(page.locator(PANEL)).toBeVisible();
});

test('AR-32: a cold /song/…/report opens Report over Discover on its own entry; Escape lands on /', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.goto('/song/creep/report?at=arrive&state=joined');
	const report = page.locator('[data-region="report-sheet"]');
	await expect(report).toBeVisible({ timeout: 10_000 });
	await expect(report.getByRole('heading', { name: en.song.report.title })).toBeVisible();
	await expect(page.locator('[data-region="discover"]')).toBeAttached();
	await page.keyboard.press('Escape');
	await expect(report).toHaveCount(0);
	await expect(page).toHaveURL(/:\d+\/(\?.*)?$/);
});
