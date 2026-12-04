// CLAIM 14's two named exceptions (02 DS-21, OD-03) and Reduce motion on new screens (DS-14). NO WORLD, NO CORE:
// each case is a page the test serves itself with the real src/lib/design/motion.css, measured by the gate's own
// in-page recorder (speed-measure.ts), so a change to either is what these cases see.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { repoRoot } from '../../world/core';
import { instrument, readState, tooLong, type Anim } from './speed-measure';

const MOTION_CSS = readFileSync(join(repoRoot, 'src/lib/design/motion.css'), 'utf8');
const ORIGIN = 'http://motion.gate.test';

/** One 500 ms slide (over the 400 ms budget) and one loop, inside a new screen. */
const html = (wrapper: string) => `<!doctype html><html><head><style>
@keyframes slide { from { transform: translateX(0) } to { transform: translateX(10%) } }
.m { animation: slide 500ms both }
.loop { animation: slide 900ms infinite }
${MOTION_CSS}
</style></head><body><main data-ui="enc"><div ${wrapper}><p class="m">You're up</p></div><p class="loop">.</p></main></body></html>`;

async function animationsOn(page: Page, wrapper: string, path = '/'): Promise<Anim[]> {
	await page.route(`${ORIGIN}/**`, (r) => r.fulfill({ contentType: 'text/html', body: html(wrapper) }));
	await instrument(page);
	await page.goto(ORIGIN + path);
	await expect.poll(async () => (await readState(page)).anims.length, { timeout: 5_000 }).toBeGreaterThan(0);
	return (await readState(page)).anims;
}

test('CLAIM 14 fails a 500 ms animation that carries no exception attribute', async ({ page }) => {
	const long = tooLong(await animationsOn(page, ''));
	expect(long.map((a) => [a.name, a.duration])).toEqual([['slide', 500]]);
});

test.describe('CLAIM 14 passes the two named exceptions, and nothing else', () => {
	for (const name of ['youre-up', 'flicker-on'])
		test(`data-motion-exception="${name}"`, async ({ page }) => {
			const anims = await animationsOn(page, `data-motion-exception="${name}"`);
			expect(anims.some((a) => a.duration === 500 && a.exception === name)).toBe(true);
			expect(tooLong(anims)).toEqual([]);
		});

	test('an unknown exception name is still over budget', async ({ page }) => {
		const long = tooLong(await animationsOn(page, 'data-motion-exception="intro"'));
		expect(long.map((a) => a.exception)).toEqual(['intro']);
	});
});

test.describe('DS-14 Reduce motion: no finite animation over 1 ms, and loops stop, on a new screen', () => {
	const noFiniteMotion = (page: Page) =>
		page.evaluate(() =>
			document
				.getAnimations()
				.map((a) => a.effect!.getComputedTiming())
				.filter((t) => t.iterations === Infinity || Number(t.duration) + Number(t.delay) > 1)
				.map((t) => `${t.duration}ms x ${t.iterations}`)
		);

	test('from the OS setting (prefers-reduced-motion)', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.route(`${ORIGIN}/**`, (r) => r.fulfill({ contentType: 'text/html', body: html('') }));
		await page.goto(ORIGIN);
		expect(await noFiniteMotion(page)).toEqual([]);
	});

	test("from G-35's switch (html[data-motion=reduce]), even on an exception", async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await page.route(`${ORIGIN}/**`, (r) =>
			r.fulfill({
				contentType: 'text/html',
				body: html('data-motion-exception="youre-up"').replace('<html>', '<html data-motion="reduce">')
			})
		);
		await page.goto(ORIGIN);
		expect(await noFiniteMotion(page)).toEqual([]);
	});

	test('without either source the same page still moves (the control)', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await page.route(`${ORIGIN}/**`, (r) => r.fulfill({ contentType: 'text/html', body: html('') }));
		await page.goto(ORIGIN);
		expect((await noFiniteMotion(page)).length).toBe(2);
	});
});
