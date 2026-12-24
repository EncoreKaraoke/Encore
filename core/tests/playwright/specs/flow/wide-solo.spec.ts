// ENC-NGW-011 on an ENCORE_FIXTURES=1 build: the canvas's solo pages (wide.md §2 `SoloPage`). Join, the night ended,
// removed, waking, can't make songs, error and not found each show one 32rem column centred both ways, with no top
// band, Line or band. Each page's baselines are checked against the r6 shots (`r6-spot-<page>-*`) in the PR that
// changes them.
import type { Browser, Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';

const CHROME = ['[data-region="top-band"]', '[data-region="line-pane"]', '[data-region="nowbar"]'];

interface Solo {
	name: string;
	screen: string;
	/** The column: its content box is the solo page's `.sin`. */
	col: string;
	/** Reached on a joined phone (the room's own pages), or on one never joined. */
	joined: boolean;
	path: string;
}

const SOLO: Solo[] = [
	{ name: 'join-code', screen: 'G-02', col: '[data-screen="G-02"] .col', joined: false, path: '/join' },
	{ name: 'join', screen: 'G-01', col: '[data-screen="G-01"] .col', joined: false, path: '/join/PINE42?at=arrive' },
	{
		name: 'join-full',
		screen: 'S-11',
		col: '[data-screen="S-11"]',
		joined: false,
		path: '/join/PINE42?at=arrive&state=join-full'
	},
	{ name: 'ended', screen: 'S-07', col: '[data-screen="S-07"]', joined: true, path: '/ended?at=finale&state=ended' },
	{
		name: 'removed',
		screen: 'S-08',
		col: '[data-screen="S-08"]',
		joined: false,
		path: '/removed?at=theo&state=removed'
	},
	{ name: 'waking', screen: 'S-09', col: '[data-screen="S-09"]', joined: true, path: '/?at=theo&state=waking' },
	{ name: 'cantmake', screen: 'S-10', col: '[data-screen="S-10"]', joined: true, path: '/?maker=off&state=cantmake' },
	{ name: 'error', screen: 'S-02', col: '[data-screen="S-02"]', joined: true, path: '/?at=theo&state=error' },
	{ name: 'notfound', screen: 'S-03', col: '[data-screen="S-03"]', joined: true, path: '/no-such-page' }
];

/** True when some chrome region is drawn and not covered at its centre (Can't make songs is over the canvas). */
const chromeShows = (page: Page) =>
	page.evaluate((sels) => {
		for (const el of document.querySelectorAll(sels.join(','))) {
			const r = el.getBoundingClientRect();
			if (!r.width || !r.height) continue;
			const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
			if (hit && el.contains(hit)) return el.getAttribute('data-region');
		}
		return null;
	}, CHROME);

async function phone(world: World, browser: Browser, joined: boolean): Promise<Page> {
	if (joined) return world.openPhone('Sam');
	return (await browser.newContext({ baseURL: world.baseURL })).newPage();
}

/** The column's content box and its visible children's extent, in px and rem. */
const measure = (page: Page, sel: string) =>
	page.locator(sel).evaluate((el) => {
		const r = el.getBoundingClientRect();
		const s = getComputedStyle(el);
		const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
		const left = r.left + parseFloat(s.paddingLeft) + parseFloat(s.borderLeftWidth);
		const right = r.right - parseFloat(s.paddingRight) - parseFloat(s.borderRightWidth);
		const kids = [...el.children].map((c) => c.getBoundingClientRect()).filter((b) => b.height > 0);
		const top = Math.min(...kids.map((b) => b.top));
		const bottom = Math.max(...kids.map((b) => b.bottom));
		return { widthRem: (right - left) / rem, left, right: innerWidth - right, top, bottom: innerHeight - bottom };
	});

for (const [w, h] of [
	[1180, 820],
	[820, 1180]
] as const)
	for (const solo of SOLO)
		test(`AT-W-31: ${solo.name} at ${w} × ${h} is one centred column with no Line and no band`, async ({
			world,
			browser
		}) => {
			const page = await phone(world, browser, solo.joined);
			try {
				await page.setViewportSize({ width: w, height: h });
				await page.goto(solo.path);
				await expectScreen(page, solo.screen);
				expect(await chromeShows(page)).toBeNull();
				const m = await measure(page, solo.col);
				expect(m.widthRem).toBeLessThanOrEqual(32.01);
				expect(Math.abs(m.left - m.right), 'centred across').toBeLessThanOrEqual(1);
				// The column's own insets (xs over, xl under) are the only difference between the gaps.
				expect(Math.abs(m.top - m.bottom), 'centred down').toBeLessThanOrEqual(40);
				await expect(page).toHaveScreenshot(`solo-${solo.name}-${w}x${h}.png`, { animations: 'disabled' });
			} finally {
				// An unjoined page has its own context; the world closes the joined phones.
				if (!solo.joined) await page.context().close();
			}
		});
