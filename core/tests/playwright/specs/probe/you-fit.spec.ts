// #2705 (G-29-AT-01, G-31-AT-01, G-35-AT-01): at 320 × 640, each You page's first controls are in view without
// scrolling and clear of the Now bar, which is fixed over the page's foot (toBeInViewport doesn't see it).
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
	test("at 320 the Now bar covers none of You's, Account's or Profile's first controls", async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 320, height: 640 });

		await page.goto('/you');
		const you = page.locator('[data-screen="G-29"]');
		// ENC-NGYOU-001: under the hero, Tonight's See in the line and, with no songs yet, Find a song are the first.
		for (const name of [en.you.tonight.seeLine, en.line.findSong])
			await clearOfNowBar(page, you.getByRole('link', { name }), name);

		await page.goto('/you/account');
		const keep = page.locator('[data-screen="G-31"]').getByRole('switch', { name: en.you.account.keep });
		await clearOfNowBar(page, keep.locator('.tgl'), 'Keep me on this phone');

		// ENC-NGSET-011: This phone's switches are Profile's now.
		await page.goto('/profile');
		const profile = page.locator('[data-screen="profile"]');
		for (const label of [en.you.phone.buzzLabel, en.you.phone.bigLyrLabel])
			await clearOfNowBar(page, profile.getByRole('switch', { name: label }).locator('.tgl'), label);
		await page.screenshot({ path: test.info().outputPath('profile-p320.png') });
	});
});
