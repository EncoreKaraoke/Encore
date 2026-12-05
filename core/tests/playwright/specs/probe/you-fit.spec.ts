// #2705 (G-29-AT-01, G-31-AT-01, G-35-AT-01): at 320 × 640 and 130 % text, each You page's first controls are in view
// without scrolling and clear of the Now bar, which is fixed over the page's foot (toBeInViewport doesn't see it).
import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

/** The control's box ends above the Now bar's top. */
async function clearOfNowBar(page: Page, control: Locator, what: string): Promise<void> {
	const box = (await control.boundingBox())!;
	const bar = (await page.locator('[data-region="nowbar"]').boundingBox())!;
	expect(box.y + box.height, `${what} ends above the Now bar`).toBeLessThanOrEqual(bar.y);
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test("at 320 × 130 % the Now bar covers none of You's, Account's or Phone settings' first controls", async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto('/you');
		// Bigger text the way the phone sets it, so every page loads at 130 % from its first paint.
		await page.evaluate(() => {
			const d = JSON.parse(localStorage.getItem('enc-device') ?? '{}') as Record<string, unknown>;
			localStorage.setItem('enc-device', JSON.stringify({ ...d, v: 1, textSize: 130 }));
		});

		await page.goto('/you');
		await expect(page.locator('html')).toHaveAttribute('data-text', '130');
		const you = page.locator('[data-screen="G-29"]');
		await clearOfNowBar(page, you.getByRole('link', { name: new RegExp(en.you.home.roomSettings) }), 'Room settings');

		await page.goto('/you/account');
		const keep = page.locator('[data-screen="G-31"]').getByRole('switch', { name: en.you.account.keep });
		await clearOfNowBar(page, keep.locator('.tgl'), 'Keep me on this phone');

		await page.goto('/you/phone');
		const phone = page.locator('[data-screen="G-35"]');
		for (const label of [en.you.phone.buzzLabel, en.you.home.bigText])
			await clearOfNowBar(page, phone.getByRole('switch', { name: label }).locator('.tgl'), label);
		await page.screenshot({ path: test.info().outputPath('you-phone-p320-t130.png') });
	});
});
