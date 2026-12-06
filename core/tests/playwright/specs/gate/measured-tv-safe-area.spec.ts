// CLAIM 15 TV chrome stays inside --tv-safe-x/y at 1920x1080. What counts as chrome: docs/E2E.md#speed-gate.
// The new TV (/tv?ui=next, ENC-TVF-002) is held to 04 TV-05's 48/27 px at 960 x 540, the set's own viewport.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { soundOn } from '../../world/tv-room';

async function outside(page: Page) {
	return page.evaluate(() => {
		const probe = document.createElement('div');
		probe.style.cssText = 'position:fixed;left:var(--tv-safe-x);top:var(--tv-safe-y);width:0;height:0';
		document.querySelector('.tv')!.appendChild(probe);
		const sx = probe.getBoundingClientRect().left;
		const sy = probe.getBoundingClientRect().top;
		probe.remove();
		const W = window.innerWidth;
		const H = window.innerHeight;
		const out: { what: string; box: number[] }[] = [];
		const stage = '.lyrics:not(.no-lyrics), .stage, .visualizer, .backdrop, canvas, video';
		for (const el of document.querySelectorAll<HTMLElement>('.tv *')) {
			if (el.closest(stage)) continue;
			const leaf =
				el.matches('img, button, svg, [role="img"]') ||
				[...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== '');
			if (!leaf || (el.closest('svg') !== null && !el.matches('svg'))) continue;
			if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
			const r = el.getBoundingClientRect();
			if (r.width === 0 || r.height === 0) continue;
			// Half a pixel for subpixel layout.
			if (r.left < sx - 0.5 || r.top < sy - 0.5 || r.right > W - sx + 0.5 || r.bottom > H - sy + 0.5)
				out.push({
					what: `${el.nodeName}.${String(el.getAttribute('class') ?? '').slice(0, 40)} "${(el.textContent ?? '').trim().slice(0, 30)}"`,
					box: [r.left, r.top, r.right, r.bottom].map(Math.round)
				});
		}
		return { safe: [Math.round(sx * 10) / 10, Math.round(sy * 10) / 10], out };
	});
}

test('CLAIM 15 TV chrome stays inside the safe area at 1920x1080, empty room and during a song', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const tv = await world.openTv();
		await expect(tv.locator(SEL.attractCode).first()).toBeVisible();
		await tv.waitForTimeout(1000); // the attract phrase's ruled 600 ms fade
		const empty = await outside(tv);
		expect.soft(empty.out, `CLAIM 15 empty room, safe area ${empty.safe.join(' x ')} px`).toEqual([]);
		// A canary in the band proves the reader catches one.
		await tv.evaluate(() => {
			const s = document.createElement('span');
			s.id = 'sa-canary';
			s.textContent = 'canary';
			s.style.cssText = 'position:fixed;left:10px;top:10px;font-size:20px';
			document.querySelector('.tv')!.appendChild(s);
		});
		const canary = await outside(tv);
		await tv.evaluate(() => document.getElementById('sa-canary')?.remove());
		expect(
			canary.out.map((o) => o.what),
			'CLAIM 15 the reader missed a word in the overscan band'
		).toContainEqual(expect.stringContaining('canary'));

		const maya = await world.openPhone('Maya');
		await readySong(world, maya, 'caroline');
		await queueReady(maya, 'caroline');
		await expect(tv.locator(SEL.stateNext)).toBeHidden({ timeout: 30_000 });
		await tv.waitForTimeout(500);
		const song = await outside(tv);
		expect.soft(song.out, `CLAIM 15 during a song, safe area ${song.safe.join(' x ')} px`).toEqual([]);
	} finally {
		await worker.stop();
	}
});

test.describe('the new TV', () => {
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
});
