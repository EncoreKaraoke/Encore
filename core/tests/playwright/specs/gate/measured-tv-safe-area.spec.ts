// CLAIM 15 TV chrome stays inside the safe area. What counts as chrome: docs/E2E.md#speed-gate.
// The new TV (ENC-TVF-002) is held to 04 TV-05's 48/27 px at 960 x 540, the set's own viewport. Every length is rem
// of the viewport, so 1920 x 1080 lays out the same at twice the size.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { soundOn } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

test('CLAIM 15 the new TV keeps every text box inside 48/27 px at 960x540, empty room and during a song', async ({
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
		const read = () =>
			tv.evaluate(() => {
				const out: string[] = [];
				for (const el of document.querySelectorAll<HTMLElement>('[data-tv-root] *')) {
					if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue;
					const r = el.getBoundingClientRect();
					if (r.left < 47.5 || r.top < 26.5 || r.right > 960 - 47.5 || r.bottom > 540 - 26.5)
						out.push(
							`${el.nodeName} "${el.textContent!.trim().slice(0, 30)}" at ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`
						);
				}
				return out;
			});
		expect(await read(), 'CLAIM 15 the new TV at 960x540').toEqual([]);
		// A canary in the band proves the reader catches one.
		await tv.evaluate(() => {
			const s = Object.assign(document.createElement('span'), { textContent: 'canary' });
			s.style.cssText = 'position:fixed;left:10px;top:10px';
			document.querySelector('[data-tv-root]')!.appendChild(s);
		});
		expect((await read()).join('\n'), 'CLAIM 15 the reader missed a word in the band').toContain('canary');
		await tv.evaluate(() => document.querySelector('[data-tv-root] > span:last-child')?.remove());

		// During a song: the stage (T-04) is up, its lyrics and chrome on screen.
		const maya = await world.openPhone('Maya');
		await readySong(world, maya, 'caroline');
		await queueReady(maya, 'caroline');
		await expect(tv.locator(SEL.tvStage)).toBeVisible({ timeout: 30_000 });
		await tv.waitForTimeout(500);
		expect.soft(await read(), 'CLAIM 15 the new TV at 960x540, during a song').toEqual([]);
	} finally {
		await ctx.close();
		await worker.stop();
	}
});
