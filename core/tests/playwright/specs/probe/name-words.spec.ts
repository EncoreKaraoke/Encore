// #5804, RoT §3.9.8: a song, artist or playlist name wraps at its spaces and is never split inside a word. At 320 px
// with the page's text at 130 % and 200 %, a word too wide for its line is cut with "…" instead, and the page never
// widens. Measured on the glyphs: a word whose letters sit on two lines is a split.
import { test, expect, type World } from '../../world/fixtures';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

// Fixture moments (parity pairs) whose rows carry the names: search rows, crate picks, line rows, playlists, the
// duet invite, the ended facts and a night's recap cards. Each with a word main split at 200 %, which must show first.
const SCREENS: [string, string, string][] = [
	['G-06 results', '/search?at=arrive&q=valer&state=joined', 'Winehouse'],
	['C-14 add songs', '/room/crates/belters/add?at=theo', 'Brightside'],
	['C-13 crate', '/room/crates/belters?at=theo', 'Somebody'],
	['G-20 packed line', '/line?at=packed', 'Everybody'],
	['G-16 playlist', '/playlists/pl-road?at=theo&state=add-all', 'Wonderwall'],
	['G-28 duet invite', '/duet/islands?at=theo&invite=t-priya&state=invite', 'Islands'],
	['S-07 ended', '/ended?at=finale&state=ended', 'Brightside'],
	['G-34 night', '/you/nights/tonight?at=late', 'Brightside']
];

/** Words (2+ letters) whose glyphs sit on more than one line, and how far the page is wider than the screen. */
const measure = (page: Page) =>
	page.evaluate(() => {
		const split: string[] = [];
		const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		const range = document.createRange();
		for (let n = walk.nextNode(); n; n = walk.nextNode()) {
			if (!n.parentElement?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
			for (const m of (n.textContent ?? '').matchAll(/[^\s/–—-]{2,}/g)) {
				range.setStart(n, m.index);
				range.setEnd(n, m.index + m[0].length);
				const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => Math.round(r.top)));
				if (tops.size > 1) split.push(m[0]);
			}
		}
		return { split, wider: document.documentElement.scrollWidth - innerWidth };
	});

async function open(world: World, path: string): Promise<Page> {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 320, height: 700 });
	const url = new URL(path, world.baseURL);
	await page.goto(url.pathname + url.search);
	const res = await fetch(`${world.baseURL}/api/dev/fixture`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: world.baseURL },
		body: JSON.stringify({ at: url.searchParams.get('at'), state: url.searchParams.get('state') ?? undefined })
	});
	expect(res.status, 'POST /api/dev/fixture: build with ENCORE_FIXTURES=1').toBe(200);
	await page.evaluate(() => document.fonts.ready.then(() => true));
	return page;
}

for (const [name, path, word] of SCREENS) {
	test(`#5804 ${name}: no word split at 320 × 130 % and 200 %`, async ({ world }) => {
		const page = await open(world, path);
		await expect(page.getByText(word).first()).toBeAttached();
		const style = await page.addStyleTag({ content: 'html { font-size: 130% !important; }' });
		for (const pct of [130, 200]) {
			await style.evaluate((s, pct) => (s.textContent = `html { font-size: ${pct}% !important; }`), pct);
			// Polled: the rows settle a frame after the text size changes.
			await expect.poll(() => measure(page), { message: `${path} at ${pct} %` }).toEqual({ split: [], wider: 0 });
		}
	});
}
