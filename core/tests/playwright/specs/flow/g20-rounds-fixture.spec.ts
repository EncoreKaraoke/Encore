// G-20 round markers on an ENCORE_FIXTURES=1 build (#5675): `/line?at=theo` with `state=solo-5` and `rounds`. On a
// phone `/line` is Now (ENC-NGBE-090), whose line heads its rounds with labels (ENC-NGNOW-003): "This round" over the
// first row, then "Round k". The rows and labels in order (AT-16), and quality with no label wrapping at p320/p390
// (AT-21).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { quality, watchQuality } from '../../../parity/quality';

const LIST = '[data-view="everyone"]';
/** The labels between rounds, past Now's "This round". */
const MARKERS = `${LIST} > li[data-rmk]:not(:first-child)`;

/** Everyone's items top to bottom: "·" for a row, a label's text. */
const items = (page: Page) =>
	page
		.locator(`${LIST} > li`)
		.evaluateAll((lis) => lis.map((li) => (li.hasAttribute('data-rmk') ? li.textContent?.trim() : '·')));

test('G-20-AT-16: solo-5 has a label between each pair of rows; rounds puts Round 2 after row 3, Round 3 after row 5', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/line', host: '/search', tv: '/tv' });
	const page = guest.page;
	await room.load('theo', 'solo-5');
	await expect(page.locator(`${LIST} [data-line-row]`)).toHaveCount(5);
	await expect(page.locator(MARKERS)).toHaveCount(4);
	expect(await items(page)).toEqual([
		'This round',
		'·',
		'Round 2',
		'·',
		'Round 3',
		'·',
		'Round 4',
		'·',
		'Round 5',
		'·'
	]);

	await room.load('theo', 'rounds');
	await expect(page.locator(`${LIST} [data-line-row]`)).toHaveCount(6);
	expect(await items(page)).toEqual(['This round', '·', '·', '·', 'Round 2', '·', '·', 'Round 3', '·']);
});

// One room per case, so each is a fresh arrival on its state.
for (const state of ['solo-5', 'rounds'])
	for (const [width, height] of [
		[320, 640],
		[390, 844]
	] as const)
		test(`G-20-AT-21: quality() for ${state} at ${width}; no label wraps, and each is at least 12 px`, async ({
			room
		}) => {
			const { guest } = await room.open('theo', { guest: '/line', host: '/search', tv: '/tv' });
			const page = guest.page;
			await page.setViewportSize({ width, height });
			await watchQuality(page);
			await page.reload();
			await room.load('theo', state);
			await expect(page.locator(MARKERS).first()).toBeVisible();
			// The peak sign (OD-20).
			const opts = { encoreAllowed: ['Encore!'] };
			expect(await quality(page, opts)).toEqual([]);
			const marks = await page
				.locator(`${MARKERS} h4`)
				.evaluateAll((hs) =>
					hs.map((h) => ({ lines: h.getClientRects().length, px: parseFloat(getComputedStyle(h).fontSize) }))
				);
			// On a phone /line is Now (ENC-NGBE-090), whose round labels are its caps labels (ENC-NGNOW-003, the
			// prototype's `.lbl`), 12 px, where the drawer's markers were 14.
			for (const m of marks) {
				expect(m.lines, 'a label on one line').toBe(1);
				expect(m.px, 'label size').toBeGreaterThanOrEqual(12);
			}
		});
