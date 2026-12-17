// 04 §9 Words on screen (DL-OWN-23, DL-OWN-24): the visible words on every fixture state of T-02 and T-04 (the parity
// pair list's app URLs, 05 §4.1), as the whitespace-split text of visible, unclipped text nodes (a number or a code
// word is one). T-02's median is at most 25 (T-02 test 15); T-04's, outside the lyric region and the cheer lane, at
// most 5 (T-04-AT-20). Each state's count and words are an annotation, so the run shows where the words are. A token
// with no letter or digit is not a word, and the states are the app as built, with no fixture Up next (DL-BLD-175, 176).
// T-02's is a hard gate: it reads 23 after DL-OWN-28's cuts (31 before). On T-04 (#5585, the conductor's Q2 and Q3) a
// status tag ("Paused by Sam", "Catching up") is not words, and the long-name crowd states are fit-checked by the
// text-fit gate and left out of the median. shortcut: T-04 stays report-only. With the lock chip (DL-BLD-314) it reads
// 6, not DL-BLD-314's 5: the owner's #5644 put the artist back after the title, one word or more on every state.
// Whether "the song" counts its artist is EncoreUI's call; the gate goes hard on that ruling.
import { test, expect } from '../../world/fixtures';
import { tvStatePage, tvStates, wordsOn } from '../../world/tv-words';

// The fixture door (D-32) needs a build made with ENCORE_FIXTURES=1 (docs/E2E.md#behaviour-suites).
test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const median = (xs: number[]) => {
	const s = [...xs].sort((a, b) => a - b);
	const m = s.length >> 1;
	return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

interface Budget {
	screen: 'T-02' | 'T-04';
	max: number;
	/** What isn't counted: regions outside the budget and status tags. */
	skip: string[];
	/** States counted for their fit only, not in the median. */
	fitOnly?: RegExp;
	/** The median fails the run over `max`; else it is an annotation only. */
	hard: boolean;
}
const BUDGETS: Budget[] = [
	{ screen: 'T-02', max: 25, skip: [], hard: true },
	{
		screen: 'T-04',
		max: 5,
		hard: false,
		skip: ['.middle > .lyrics', '[data-damage-exempt="cheer-lane"]', '[data-region="band"]', 'footer.band .tag'],
		fitOnly: /[?&]at=crowd\d+/
	}
];

for (const { screen, max, skip, fitOnly, hard } of BUDGETS)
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
				const counted = !fitOnly?.test(url);
				if (counted) counts.push(words.length);
				const note = `${words.length}${counted ? '' : ' (fit only)'}: ${words.join(' ')}`;
				test.info().annotations.push({ type: url, description: note });
			}
		} finally {
			await ctx.close();
		}
		const m = median(counts);
		test.info().annotations.push({ type: 'median', description: `${m} (budget ${max}): ${counts.join(', ')}` });
		expect(counts.length, `${screen} has fixture states`).toBeGreaterThan(0);
		if (hard) expect(m, `${screen}'s median words (${counts.join(', ')})`).toBeLessThanOrEqual(max);
	});
