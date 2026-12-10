// G-10 at 320 × 568 on an ENCORE_FIXTURES=1 build (#4841): at 130 % text the song sheet's body had 21 px between the
// head and the footer, and its tag was cut in half. A phone sheet whose body would scroll in under about three lines
// scrolls as one instead, head, body and footer in order; at 100 % the body keeps its own scroll.
import { test, expect } from '../../world/flow-room';

const SHEET = '[data-region="song-sheet"]';

for (const big of [false, true])
	test(`#4841: G-10 at 320 × 568, ${big ? '130 %: the sheet scrolls as one and the tag is whole' : '100 %: the body keeps its own room'}`, async ({
		room
	}) => {
		const { guest } = await room.open('theo', { guest: '/song/dancing-queen', host: '/search', tv: '/tv' });
		const page = guest.page;
		await page.setViewportSize({ width: 320, height: 568 });
		if (big) await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		const body = page.locator(`${SHEET} [data-region="sheet-body"]`);
		const tag = body.getByText(/^Sung \d+× here$/);
		await expect(tag).toBeVisible();
		if (!big) {
			await expect(body).not.toHaveAttribute('data-cramped');
			return;
		}
		await expect(body).toHaveAttribute('data-cramped', '');
		// The body is no scroll box of its own now, so it is no tab stop either; the sheet scrolls.
		await expect(body).not.toHaveAttribute('tabindex');
		// Unscrolled: the tag is whole and in view, above the footer, and Add is in view under it.
		const foot = page.locator(`${SHEET} [data-region="sheet-foot"]`);
		await expect(tag).toBeInViewport({ ratio: 1 });
		const [t, f] = await Promise.all([tag.boundingBox(), foot.boundingBox()]);
		expect(t!.y + t!.height).toBeLessThanOrEqual(f!.y + 1);
		await expect(foot.getByRole('button', { name: /^Add/ })).toBeInViewport({ ratio: 1 });
	});

// #5189: at last call the body is empty and the head and footer alone outgrow the sheet at 200 % text (a 32 px root):
// it scrolls as one, so the footer's Add anyway can be brought into view.
test('#5189: G-10 last call at 320 × 640 and 200 %: the sheet scrolls to Add anyway', async ({ room }) => {
	const { guest } = await room.open('late', { guest: '/song/hallelujah', host: '/search', tv: '/tv' });
	const page = guest.page;
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => document.documentElement.style.setProperty('font-size', '32px'));
	const addAnyway = page.locator(`${SHEET} [data-region="sheet-foot"]`).getByRole('button', { name: 'Add anyway' });
	await expect(addAnyway).toBeVisible();
	await expect(page.locator(`${SHEET} [data-region="sheet-body"]`)).toHaveAttribute('data-cramped', '');
	await addAnyway.scrollIntoViewIfNeeded();
	await expect(addAnyway).toBeInViewport({ ratio: 1 });
});
