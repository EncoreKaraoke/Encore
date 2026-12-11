// 04 §9 Words on screen (DL-OWN-23, DL-OWN-24): the visible words on every fixture state of T-02 and T-04 (the parity
// pair list's app URLs, 05 §4.1), as the whitespace-split text of visible, unclipped text nodes (a number or a code
// word is one). T-02's median is at most 25 (T-02 test 15); T-04's, outside the lyric region and the cheer lane, at
// most 5 (T-04-AT-20). Each state's count and words are an annotation, so the run shows where the words are.
// shortcut: report-only (the median is an annotation) until #5501 rules T-02's budget and T-04's fixture Up next.
import { test, expect } from '../../world/fixtures';
import { tvStatePage, tvStates, wordsOn } from '../../world/tv-words';

// The fixture door (D-32) needs a build made with ENCORE_FIXTURES=1 (docs/E2E.md#behaviour-suites).
test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const median = (xs: number[]) => {
	const s = [...xs].sort((a, b) => a - b);
	const m = s.length >> 1;
	return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

const BUDGETS: [screen: 'T-02' | 'T-04', max: number, skip: string[]][] = [
	['T-02', 25, []],
	['T-04', 5, ['.middle > .lyrics', '[data-damage-exempt="cheer-lane"]']]
];

for (const [screen, max, skip] of BUDGETS)
	test(`${screen}: the median visible words across its states is ${max} or fewer`, async ({ world, browser }) => {
		const urls = tvStates(screen);
		test.setTimeout(30_000 + urls.length * 10_000);
		const { ctx, page } = await tvStatePage(browser, world.baseURL);
		const counts: number[] = [];
		try {
			for (const url of urls) {
				await page.goto(url);
				await expect(page.locator('main.scene')).toHaveAttribute('data-screen', screen);
				// The rotation's fade (420 ms) settles, so only the slot on screen is read.
				await page.waitForTimeout(600);
				const words = await wordsOn(page, skip);
				counts.push(words.length);
				test.info().annotations.push({ type: url, description: `${words.length}: ${words.join(' ')}` });
			}
		} finally {
			await ctx.close();
		}
		const m = median(counts);
		test.info().annotations.push({ type: 'median', description: `${m} (budget ${max}): ${counts.join(', ')}` });
		expect(counts.length, `${screen} has fixture states`).toBeGreaterThan(0);
	});
