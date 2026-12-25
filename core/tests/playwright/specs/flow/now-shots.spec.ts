// ENC-NGNOW-001 and -002's drift test on an ENCORE_FIXTURES=1 build: Now (layout B) against committed baselines,
// at 390 and at 360. Waiting: Sam's own song on stage in its intro, waiting for Start (`youre-up`). Guide open: the
// same, with ⋯ showing the guide level inline. Locked: Theo's song with Alex the host and every control locked
// (`lock-all`), so Key and Guide are one row naming whose controls they are and Skip shows its lock, then its cheers
// row's ⋯ opens the Cheers picker. A Now
// change that moves a pixel updates its baseline in that PR. A playing song's progress and time left are masked.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';

const NOW = '[data-region="now-page"]';
const SOUND = '[data-region="now-sound"]';

async function open(page: Page, w: number, h: number, at: string) {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: w, height: h });
	await page.goto(`/now?at=${at}`);
	await expect(page.locator(NOW).getByRole('heading', { level: 2 })).toBeVisible({ timeout: 15_000 });
	await expect(page.locator(SOUND)).toBeVisible();
}

for (const [w, h] of [
	[390, 844],
	[360, 780]
] as const)
	test(`ENC-NGNOW-001: Now waiting, with the guide open, and locked at ${w} px matches its baselines`, async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		// ENC-NGNOW-004 (#5906): You're up leads, its "starts in" count masked as it ticks.
		const count = { mask: [page.locator('[data-now-turn] .st b')] };
		await open(page, w, h, 'theo&state=youre-up');
		await expect(page).toHaveScreenshot(`now-waiting-${w}.png`, { animations: 'disabled', fullPage: true, ...count });

		await page.locator(SOUND).getByRole('button', { name: 'More guide levels' }).click();
		await expect(page.locator(SOUND).getByRole('slider', { name: 'Guide level' })).toBeVisible();
		// The line's sticky Everyone and Mine: with the guide open, the pressed one's edge differs by some 20 pixels run
		// to run (about 1 in 3), cause unknown (#6265). The shot is the guide's; the waiting shot has them whole.
		await expect(page).toHaveScreenshot(`now-guide-open-${w}.png`, {
			animations: 'disabled',
			fullPage: true,
			mask: [...count.mask, page.locator('[data-region="line"] .seg')]
		});

		await open(page, w, h, 'theo&state=lock-all');
		await expect(page.locator(SOUND)).toContainText("Alex's controls");
		await expect(page).toHaveScreenshot(`now-locked-${w}.png`, {
			animations: 'disabled',
			fullPage: true,
			mask: [page.locator(`${NOW} .prog`), page.locator(`${NOW} .time`)]
		});

		// NEW-01 (ENC-NGBE-009): the row's ⋯ pushes the Cheers picker.
		await page.locator('[data-region="cheers-row"]').getByRole('button', { name: 'More cheers' }).click();
		await expect(page.getByRole('heading', { level: 1, name: 'Cheers' })).toBeVisible();
		await expect(page).toHaveScreenshot(`now-cheers-picker-${w}.png`, { animations: 'disabled', fullPage: true });
	});
