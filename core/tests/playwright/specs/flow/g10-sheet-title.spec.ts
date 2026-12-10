// G-10 on an ENCORE_FIXTURES=1 build (guest audit nit): beside the art, the ⋯ and the ×, a song sheet's title had
// about 70 px at 320 × 130 % and broke inside a word ("Dancin/g Queen"). Below 22.5em a phone sheet with a lead puts
// its title on its own row under them, at any text size; from 22.5em it stays beside the art. Either way no word of the
// title breaks.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';

const SHEET = '[data-region="song-sheet"]';

/** Whether the title sits under the art, and how many lines its first word takes. */
const head = (page: Page) =>
	page.locator(`${SHEET} [data-region="sheet-head"]`).evaluate((h) => {
		const title = h.querySelector('.title')!;
		const art = h.querySelector('.lead')!.getBoundingClientRect();
		const text = [...title.childNodes].find((n) => n.nodeType === Node.TEXT_NODE)!;
		const word = document.createRange();
		word.setStart(text, 0);
		word.setEnd(text, (text.textContent ?? '').indexOf(' '));
		const lines = new Set([...word.getClientRects()].map((r) => Math.round(r.top))).size;
		return { below: title.getBoundingClientRect().top >= art.bottom - 1, lines };
	});

for (const [width, big] of [
	[320, false],
	[320, true],
	[360, false],
	[360, true]
] as const)
	test(`G-10 at ${width} × ${big ? 130 : 100} %: the title is whole, ${width < 360 ? 'on its own row' : 'beside the art'}`, async ({
		room
	}) => {
		const { guest } = await room.open('theo', { guest: '/song/dancing-queen', host: '/search', tv: '/tv' });
		const page = guest.page;
		await page.setViewportSize({ width, height: 640 });
		if (big) await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		await expect(page.locator(SHEET).getByRole('heading', { name: /^Dancing Queen/ })).toBeVisible();
		await expect.poll(() => head(page)).toEqual({ below: width < 360, lines: 1 });
	});
