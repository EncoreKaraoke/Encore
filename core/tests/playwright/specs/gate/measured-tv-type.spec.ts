// CLAIM 5 the TV type floor, on the new TV (ENC-QA-034). 04 TV-02: the root is `min(100vw / 60, 100vh / 33.75)`, 16 px
// at 960 x 540, the set's own viewport. 04 TV-06: no text under 20 px, and a sentence (`data-tv-text="body"`) not under
// 24 px. Read on the render, empty room and during a song, as CLAIM 15 reads the safe area.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { soundOn } from '../../world/tv-room';
import { TV_FLOOR } from '../../world/tv';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

test('CLAIM 5 the new TV keeps every word at 20 px or more and every sentence at 24, empty room and during a song', async ({
	world,
	browser
}) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 960, height: 540 } });
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const tv = await ctx.newPage();
		await tv.addInitScript(soundOn);
		await tv.goto('/tv?ui=next');
		await expect(tv.locator('[data-tv-code]')).toHaveAttribute('data-tv-code', world.code);
		expect(
			await tv.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)),
			'CLAIM 5 the TV root at 960x540'
		).toBeCloseTo(16, 1);
		const read = () =>
			tv.evaluate((floor) => {
				const out: string[] = [];
				for (const el of document.querySelectorAll<HTMLElement>('[data-tv-root] *')) {
					if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue;
					if (!el.checkVisibility()) continue;
					const r = el.getBoundingClientRect();
					// Screen-reader-only text (a 1 px clipped box) is not shown.
					if (r.width <= 1 && r.height <= 1) continue;
					const px = parseFloat(getComputedStyle(el).fontSize);
					const min = el.closest('[data-tv-text="body"]') ? floor.body : floor.any;
					if (px < min - 0.01)
						out.push(`${el.nodeName} "${el.textContent!.trim().slice(0, 30)}" is ${px} px, under ${min}`);
				}
				return out;
			}, TV_FLOOR);
		expect(await read(), 'CLAIM 5 the new TV at 960x540').toEqual([]);
		// A canary under the floor proves the reader catches one, and a 20 px sentence that it holds sentences to 24.
		await tv.evaluate(() => {
			const root = document.querySelector('[data-tv-root]')!;
			const word = Object.assign(document.createElement('span'), { textContent: 'canary' });
			word.style.fontSize = '12px';
			const sentence = Object.assign(document.createElement('p'), { textContent: 'a sentence' });
			sentence.style.fontSize = '20px';
			sentence.dataset.tvText = 'body';
			for (const el of [word, sentence]) {
				el.dataset.canary = '';
				root.append(el);
			}
		});
		const caught = (await read()).join('\n');
		expect(caught, 'CLAIM 5 the reader missed a word under 20 px').toContain('"canary" is 12 px');
		expect(caught, 'CLAIM 5 the reader missed a sentence under 24 px').toContain('"a sentence" is 20 px');
		await tv.evaluate(() => document.querySelectorAll('[data-canary]').forEach((e) => e.remove()));

		// During a song: the stage (T-04) is up, its lyrics and bands on screen.
		const maya = await world.openPhone('Maya');
		await readySong(world, maya, 'caroline');
		await queueReady(maya, 'caroline');
		await expect(tv.locator(SEL.tvStage)).toBeVisible({ timeout: 30_000 });
		await tv.waitForTimeout(500);
		expect.soft(await read(), 'CLAIM 5 the new TV at 960x540, during a song').toEqual([]);
	} finally {
		await ctx.close();
		await worker.stop();
	}
});
