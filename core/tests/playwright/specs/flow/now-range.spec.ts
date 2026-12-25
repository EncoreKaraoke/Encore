// ENC-NGBE-010 (NEW-02, now.md `now-range`) on an ENCORE_FIXTURES=1 build: Now's Range row. The fixture's song on stage
// carries the prototype's range, G#3–C5; `key-two` sets Sam's song 2 up; `NEW-02/norange` takes the range away.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';

const NOW = '[data-region="now-page"]';

async function open(page: Page, w: number, h: number, state: string) {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: w, height: h });
	await page.goto(`/now?at=theo&state=${state}`);
	await expect(page.locator(NOW).getByRole('heading', { level: 2 })).toBeVisible({ timeout: 15_000 });
}
const blockX = (page: Page) => page.locator(`${NOW} .rbar .b`).evaluate((el) => el.getBoundingClientRect().left);

test('AT-BE-11: Range opens to its readout and bar, Key +2 shifts both two semitones, and no data is no row', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await open(page, 390, 844, 'youre-up');
	const row = page.getByRole('button', { name: 'Range G#3 to C5' });
	await expect(row).toHaveAttribute('aria-expanded', 'false');
	await expect(row).toContainText('G#3–C5');
	await expect(page.locator(`${NOW} .rbar`)).toBeHidden();
	await row.click();
	await expect(row).toHaveAttribute('aria-expanded', 'true');
	await expect(page.locator(`${NOW} .rbar`)).toBeVisible();
	await expect(page.locator(`${NOW} .rbar`)).toContainText('Alto');
	await expect(page.locator(NOW).getByText('1.3 oct')).toBeVisible();
	const at0 = await blockX(page);
	const axis = await page.locator(`${NOW} .rbar`).evaluate((el) => el.getBoundingClientRect().width);

	await open(page, 390, 844, 'youre-up,key-two');
	const up2 = page.getByRole('button', { name: 'Range A#3 to D5' });
	await expect(up2).toContainText('A#3–D5');
	await up2.click();
	expect(Math.abs((await blockX(page)) - at0 - (axis * 2) / 48)).toBeLessThan(1);

	await open(page, 390, 844, 'youre-up,NEW-02/norange');
	await expect(page.locator(NOW).getByRole('button', { name: 'Key up' })).toBeVisible();
	await expect(page.locator('[data-now-range]')).toHaveCount(0);
});

// Committed baselines, checked against now.md's `now-range` shot (390) in the PR that changes them.
for (const [w, h] of [
	[390, 844],
	[360, 780]
] as const)
	test(`ENC-NGBE-010: Now with Range open at ${w} px matches its baseline`, async ({ world }) => {
		const page = await world.openPhone('Sam');
		await open(page, w, h, 'youre-up');
		await page.getByRole('button', { name: 'Range G#3 to C5' }).click();
		await expect(page.locator(`${NOW} .rbar`)).toBeVisible();
		// ENC-NGNOW-004 (#5906): You're up's "starts in" count ticks.
		await expect(page).toHaveScreenshot(`now-range-open-${w}.png`, {
			animations: 'disabled',
			fullPage: true,
			mask: [page.locator('[data-now-turn] .st b')]
		});
	});
