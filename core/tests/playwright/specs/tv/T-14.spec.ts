// T-14 Copy: Words only (#2124, screens/tv/T-14 §11): `role=words` on the new TV, at fixture moments on a build. Three
// centred lines with the current at 48 px and no bands; text fit at 1.0 and 1.3 with a duet; between songs Next up or
// the mic free; no AudioContext; no blur on any lyric part; nothing focusable; the stack contained; the §12.1a row.
// The sync chip (AT-03, AT-04) under a fixture's `drift=`; the real relay is T-14-relay.spec.ts. The throttled trace is tv-perf/T-14.perf.ts.
import type { Browser } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { tvBudget, tvQuality, TV_SCALES, TV_VIEWPORT } from '../../world/tv';
import { screenBudget } from '../../world/tv-budgets';
import { needsTvBranch } from '../../world/tv-branches';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const ROOT = 'main.scene';

/** Counts the AudioContexts the page makes (AT-05). */
function audioSpy() {
	const w = window as unknown as { __contexts: number };
	w.__contexts = 0;
	const Real = window.AudioContext;
	window.AudioContext = class extends Real {
		constructor(o?: AudioContextOptions) {
			super(o);
			w.__contexts++;
		}
	};
}

async function open(browser: Browser, baseURL: string, q: string, scale = 1) {
	if (q.includes('drift=')) needsTvBranch('?drift=');
	const ctx = await browser.newContext({ baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	await ctx.addInitScript(audioSpy);
	if (scale !== 1)
		await ctx.addInitScript((s) => {
			document.addEventListener('DOMContentLoaded', () => {
				const st = document.createElement('style');
				st.textContent = `html{font-size:calc(min(100vw / 60, 100vh / 33.75) * ${s}) !important}`;
				document.head.append(st);
			});
		}, scale);
	const page = await ctx.newPage();
	await watchQuality(page);
	await page.goto(`/tv?ui=next&role=words&${q}`);
	await expect(page.locator(ROOT)).toHaveAttribute('data-screen', 'T-14');
	await page.evaluate(() => document.fonts.ready);
	return { ctx, page };
}

test('AT-01: three centred lines, the current at 48 px, no bands; the chip says Words only', async ({
	browser,
	world
}, testInfo) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		await expect(page.locator('.copychip')).toHaveText('Words only');
		const cur = page.locator(`${ROOT} .ly[data-role="cur"]`).first();
		await expect(cur).toBeVisible();
		expect(await cur.evaluate((el) => getComputedStyle(el).fontSize)).toBe('48px');
		expect(await cur.evaluate((el) => getComputedStyle(el).textAlign)).toBe('center');
		// prev, cur, next and no far-ahead line (T-14 §3).
		const roles = await page.locator(`${ROOT} .ly`).evaluateAll((els) => els.map((e) => e.getAttribute('data-role')));
		expect(roles.length).toBeLessThanOrEqual(3);
		expect(roles).not.toContain('far');
		// No top or bottom band, no cheer layer.
		await expect(page.locator(`${ROOT} .top, ${ROOT} .bottom, ${ROOT} .cheers`)).toHaveCount(0);
		// The current line's box is centred on the stage.
		const r = (await cur.boundingBox())!;
		expect(Math.abs(r.x + r.width / 2 - 480)).toBeLessThanOrEqual(2);
		await page.screenshot({ path: testInfo.outputPath('t14-theo-960.png') });
	} finally {
		await ctx.close();
	}
});

for (const scale of TV_SCALES)
	test(`AT-02 at ×${scale}: text fits, a duet's labels too; no blur on a lyric part; contained; the §12.1a row`, async ({
		browser,
		world
	}, testInfo) => {
		for (const q of ['at=theo', 'at=duet', 'at=crowd20&line=200']) {
			const { ctx, page } = await open(browser, world.baseURL, q, scale);
			try {
				await expect(page.locator(`${ROOT} .ly[data-role="cur"]`).first()).toBeVisible();
				// The wipe runs the line's length on the song clock and stays under reduced motion (TV-21, §10), so the
				// 1.5 s and reduced-motion rules are not its; every other part still answers to them.
				const wipe = /\[(reduced-motion|motion-budget)\] +on span\.ly-(wipe|fill)\b/;
				expect(
					(await tvQuality(page)).filter((f) => !wipe.test(f)),
					`${q} ×${scale}`
				).toEqual([]);
				// AT-06 (TV-70): no text-shadow and no filter on any lyric part.
				const glow = await page.evaluate(
					() =>
						[...document.querySelectorAll('.ly, .ly-base, .ly-wipe, .ly-fill')]
							.map((el) => getComputedStyle(el))
							.filter((s) => s.textShadow !== 'none' || s.filter !== 'none').length
				);
				expect(glow, q).toBe(0);
				// AT-08: the stack repaints only itself.
				expect(await page.locator(`${ROOT} .lyrics`).evaluate((el) => getComputedStyle(el).contain)).toBe(
					'layout paint'
				);
				expect(await tvBudget(page, { ...screenBudget('T-14'), sampleMs: 400 }), q).toEqual([]);
				if (q === 'at=duet') await page.screenshot({ path: testInfo.outputPath(`t14-duet-x${scale}.png`) });
			} finally {
				await ctx.close();
			}
		}
	});

test('AT-05, AT-07: no AudioContext is made over a song; nothing is focusable', async ({ browser, world }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo');
	try {
		await page.waitForTimeout(3_000);
		expect(await page.evaluate(() => (window as unknown as { __contexts: number }).__contexts)).toBe(0);
		const focusable = await page.evaluate(
			() =>
				document.querySelectorAll(
					'[data-tv-root] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))'
				).length
		);
		expect(focusable).toBe(0);
	} finally {
		await ctx.close();
	}
});

test('§5 between songs: Up next and the next singer; nobody next, the mic is free', async ({
	browser,
	world
}, testInfo) => {
	const next = await open(browser, world.baseURL, 'at=jo&state=T-02');
	try {
		await expect(next.page.locator('[data-between] .label')).toHaveText('Up next');
		await expect(next.page.locator('[data-between] .who')).not.toBeEmpty();
	} finally {
		await next.ctx.close();
	}
	const free = await open(browser, world.baseURL, 'at=doors');
	try {
		await expect(free.page.locator('[data-between] .who')).toHaveText('The mic is free');
		await free.page.screenshot({ path: testInfo.outputPath('t14-mic-free-960.png') });
	} finally {
		await free.ctx.close();
	}
});

const SYNC = `${ROOT} [data-sync]`;

// The 1.2 s and 1 s budgets are timed on the real relay, where the drift starts mid-song (T-14-relay.spec.ts); here
// it is there from the first paint, before the page has hydrated.
test('AT-03: a main TV 600 ms behind the room shows Catching up, at the right, beside Words only', async ({
	browser,
	world
}, testInfo) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&drift=600');
	try {
		await expect(page.locator(SYNC)).toHaveText('Catching up...', { timeout: 3_000 });
		const chip = (await page.locator(SYNC).boundingBox())!;
		const copy = (await page.locator(`${ROOT} .copychip`).boundingBox())!;
		expect(chip.x).toBeGreaterThan(copy.x + copy.width);
		expect(Math.abs(chip.y + chip.height / 2 - (copy.y + copy.height / 2))).toBeLessThanOrEqual(2);
		const wipe = /\[(reduced-motion|motion-budget)\] +on span\.ly-(wipe|fill)\b/;
		expect((await tvQuality(page)).filter((f) => !wipe.test(f))).toEqual([]);
		await page.screenshot({ path: testInfo.outputPath('t14-drift-960.png') });
	} finally {
		await ctx.close();
	}
});

test('AT-04: 150 ms out shows no chip', async ({ browser, world }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&drift=150');
	try {
		await page.waitForTimeout(2_500);
		await expect(page.locator(SYNC)).toHaveCount(0);
	} finally {
		await ctx.close();
	}
});
