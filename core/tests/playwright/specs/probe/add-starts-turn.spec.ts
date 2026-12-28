// G-05 §7, G-24 §1.1: an Add in an empty room starts your song, and the phone shows the You're up banner over the page
// (ENC-NGSH-003). The banner is the answer, so no Add toast follows it (#3215's follow-up). Two of the Add paths, Search's and
// See all's (G-07); both are AddSong (songs/add.svelte.ts), as every Add is (#3842).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { readySong, UP_BANNER } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const PATHS: { name: string; open: (page: Page) => Promise<void> }[] = [
	{
		name: 'Search',
		open: async (page) => {
			await page.goto('/search');
			await page.locator(SEL.search).fill('believin');
		}
	},
	{ name: 'See all', open: (page) => page.goto('/browse/ready').then(() => {}) }
];

for (const path of PATHS) {
	test(`an Add on ${path.name} that starts your song shows You're up with no toast over it`, async ({ world }) => {
		test.setTimeout(120_000);
		const worker = await startFakeWorker(world, { seconds: 120 });
		try {
			const maya = await world.openPhone('Maya');
			const ben = await world.openPhone('Ben');
			await ben.setViewportSize({ width: 390, height: 760 });
			await readySong(world, maya, 'believin');
			await world.openTv();
			await path.open(ben);
			// See all's card says its Add is a ready song's (`add`); Search's flat row (ENC-NGSR-002) has its one Add.
			const add = ben
				.locator(SEL.songRow, { hasText: /believin/i })
				.first()
				.locator('> button[data-kind="add"], button.sra');
			await expect(add).toHaveCount(1);
			// Every toast text shown from the tap on.
			await ben.evaluate(() => {
				const w = window as unknown as { __toasts: string[] };
				w.__toasts = [];
				new MutationObserver(() => {
					for (const el of document.querySelectorAll('[data-sonner-toast]'))
						if (!w.__toasts.includes(el.textContent ?? '')) w.__toasts.push(el.textContent ?? '');
				}).observe(document.body, { subtree: true, childList: true });
			});
			// Enter, as a flat row's Add shows only under the keyboard. ENC-NGSH-003: the You're up banner over the page,
			// which stays.
			await add.press('Enter');
			await expect(ben.locator(UP_BANNER)).toBeVisible({ timeout: 10_000 });
			// Past the ack's settle window and the toaster's load.
			await ben.waitForTimeout(3_000);
			expect(await ben.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts)).toEqual([]);
		} finally {
			await worker.stop();
		}
	});
}
