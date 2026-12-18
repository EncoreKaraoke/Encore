// #5410: `countVisibleWords` counts what a person sees, and nothing a sighted reader can't see or sees twice.
import { expect, test } from '@playwright/test';
import { countVisibleWords } from './words';

const SR_ONLY = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)';
const CASES: { name: string; body: string; words: number }[] = [
	{ name: 'plain text, a glyph and a dot are not words', body: '<p>Pick a song · ★ 3</p>', words: 4 },
	{ name: 'display:none', body: '<p>Shown</p><p style="display:none">Gone twice</p>', words: 1 },
	{ name: 'visibility:hidden', body: '<p>Shown</p><p style="visibility:hidden">Gone twice</p>', words: 1 },
	{ name: 'opacity 0', body: '<p>Shown</p><p style="opacity:0">Gone twice</p>', words: 1 },
	{ name: 'screen-reader only', body: `<p>Shown</p><span style="${SR_ONLY}">Gone twice</span>`, words: 1 },
	{
		// LyricRow's shape: the line, and an aria-hidden highlight layer drawing it again.
		name: 'aria-hidden layer',
		body: '<p>Hello my love<span aria-hidden="true"><b>Hello my love</b></span></p>',
		words: 3
	},
	{
		// DL-BLD-326: a song row's title and artist are content; its "Up next" label is UI copy.
		name: 'song title and artist',
		body: '<p>Up next <b data-song-meta>Total Eclipse of the Heart</b> <span data-song-meta>Bonnie Tyler</span></p>',
		words: 2
	}
];

for (const c of CASES)
	test(`ui:words counter: ${c.name}`, async ({ page }) => {
		await page.setContent(`<!doctype html><html><body style="width:320px">${c.body}</body></html>`);
		expect(await page.evaluate(countVisibleWords)).toBe(c.words);
	});
