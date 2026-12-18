// G-20 round markers on an ENCORE_FIXTURES=1 build (#5675): `/line?at=theo` with `state=solo-5` and `rounds`.
// The rows and markers in order (AT-16), and quality with no marker wrapping at p320/p390 (AT-21).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { quality, watchQuality } from '../../../parity/quality';

const LIST = '[data-view="everyone"]';

/** Everyone's items top to bottom: "·" for a row, a marker's "Round k". */
const items = (page: Page) =>
	page
		.locator(`${LIST} > li`)
		.evaluateAll((lis) => lis.map((li) => li.querySelector('[role="separator"]')?.getAttribute('aria-label') ?? '·'));

test('G-20-AT-16: solo-5 has a marker between each pair of rows; rounds puts Round 2 after row 3, Round 3 after row 5', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/line', host: '/search', tv: '/tv' });
	const page = guest.page;
	await room.load('theo', 'solo-5');
	await expect(page.locator(`${LIST} [data-line-row]`)).toHaveCount(5);
	const solo = page.locator(`${LIST} [role="separator"]`);
	await expect(solo).toHaveCount(4);
	for (const [i, k] of [2, 3, 4, 5].entries()) await expect(solo.nth(i)).toHaveAccessibleName(`Round ${k}`);
	expect(await items(page)).toEqual(['·', 'Round 2', '·', 'Round 3', '·', 'Round 4', '·', 'Round 5', '·']);

	await room.load('theo', 'rounds');
	await expect(page.locator(`${LIST} [data-line-row]`)).toHaveCount(6);
	expect(await items(page)).toEqual(['·', '·', '·', 'Round 2', '·', '·', 'Round 3', '·']);
});

// One room per case, so each is a fresh arrival on its state.
for (const state of ['solo-5', 'rounds'])
	for (const [width, height] of [
		[320, 640],
		[390, 844]
	] as const)
		test(`G-20-AT-21: quality() for ${state} at ${width}; no marker wraps, its label at least 14 px`, async ({
			room
		}) => {
			const { guest } = await room.open('theo', { guest: '/line', host: '/search', tv: '/tv' });
			const page = guest.page;
			await page.setViewportSize({ width, height });
			await watchQuality(page);
			await page.reload();
			await room.load('theo', state);
			await expect(page.locator(`${LIST} [role="separator"]`).first()).toBeVisible();
			// Discover's rails under the sheet scroll sideways by design, the line itself may not; and the peak sign (OD-20).
			const opts = { scrollX: `ul:not(${LIST})`, encoreAllowed: ['Encore!'] };
			expect(await quality(page, opts)).toEqual([]);
			const marks = await page
				.locator(`${LIST} [role="separator"] > span`)
				.evaluateAll((spans) =>
					spans.map((s) => ({ lines: s.getClientRects().length, px: parseFloat(getComputedStyle(s).fontSize) }))
				);
			for (const m of marks) {
				expect(m.lines, 'a marker on one line').toBe(1);
				expect(m.px, 'label size').toBeGreaterThanOrEqual(14);
			}
		});
