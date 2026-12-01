// THE SONG PAGE ON THE SPOTLIGHT GROUND (#1433, docs/design/redesign.md §2): no card and no card inside it, headings
// and labels in dim sentence case, the same names in the same tab order, and no layout shift as it loads.
import { test, expect } from '../../world/fixtures';
import { hostOnSongPage } from '../../world/song-page';

for (const width of [390, 320]) {
	test(`at ${width}: flat, sentence case, no layout shift, the same names in the same order`, async ({ world }) => {
		const phone = await hostOnSongPage(world, true, width);
		await expect(phone.getByRole('heading', { name: 'Timing' })).toBeVisible();

		// No surface in `main`: no `.card`, and the facts and the nudge draw no fill and no border.
		await expect(phone.locator('main .card')).toHaveCount(0);
		for (const sel of ['.facts', '.nudge']) {
			const box = await phone.locator(sel).evaluate((el) => {
				const s = getComputedStyle(el);
				return { bg: s.backgroundColor, border: s.borderTopWidth };
			});
			expect(box, sel).toEqual({ bg: 'rgba(0, 0, 0, 0)', border: '0px' });
		}
		// No eyebrows: every heading and label reads as written.
		const dress = await phone.locator('main h2, main .lab').evaluateAll((els) =>
			els.map((el) => {
				const s = getComputedStyle(el);
				return `${el.textContent?.trim()} ${s.textTransform} ${s.letterSpacing}`;
			})
		);
		expect(dress).toEqual([
			'Key none normal',
			'Range none normal',
			'Lyrics none normal',
			'Words none normal',
			'Timing none normal'
		]);

		// The names and their order, so a keyboard or screen-reader user meets the same page. The steppers are −/+
		// marks named Earlier and Later, and the peek is a badge (#1468).
		await expect(phone.locator('main [tabindex]:not([tabindex="-1"]):not([tabindex="0"])')).toHaveCount(0);
		const order = await phone
			.locator('main')
			.getByRole('button')
			.evaluateAll((els) =>
				els.map((el) => el.getAttribute('aria-label') ?? el.textContent?.replace(/\s+/g, ' ').trim())
			);
		expect(order).toEqual(['Lyrics Auto', 'Edit words', 'Earlier', 'Later']);
		await expect(phone.getByRole('region', { name: 'Song details' })).toBeVisible();
	});

	test(`at ${width}: loading the page shifts nothing`, async ({ world }) => {
		const phone = await hostOnSongPage(world, true, width);
		await expect(phone.getByRole('heading', { name: 'Timing' })).toBeVisible();
		await phone.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		const { cls, shifts } = await phone.evaluate(() => {
			const w = window as unknown as { __cls: number; __shifts: string[] };
			return { cls: w.__cls, shifts: w.__shifts };
		});
		expect(cls, shifts.join('\n')).toBe(0);
		// The note was the shift: it showed before the first handshake. A real drop still shows it.
		await expect(phone.locator('.offline-note')).toHaveCount(0);
		await phone.context().setOffline(true);
		await expect(phone.locator('.offline-note')).toHaveText('Reconnecting…');
	});
}

test('with no lyrics the host is told why, on the same flat ground', async ({ world }) => {
	const phone = await hostOnSongPage(world, false);
	await expect(phone.getByRole('heading', { name: 'Lyrics' })).toBeVisible();
	await expect(phone.getByRole('heading', { name: 'Timing' })).toHaveCount(0);
	await expect(phone.locator('main .card')).toHaveCount(0);
	// A "No lyrics" badge, and why behind its (i), whose name is the reason (#1468).
	await expect(phone.locator('.reselect-empty')).toContainText('No lyrics');
	await expect(phone.locator('.reselect-empty summary')).toHaveAccessibleName(/^None were found for this song/);
});
