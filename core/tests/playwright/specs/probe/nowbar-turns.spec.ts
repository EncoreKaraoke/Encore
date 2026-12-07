// The Now bar across song changes on a real build, previewed (DL-BLD-58), in a real room: Zed and Bo each queue the
// 8 s seed song, and the TV plays them in turn. #2978: a phone on Discover watches the pill go from idle to queued,
// to Zed singing, to Bo, and back to idle, with CLS < 0.01 across each change, at 390 and 320. #2979: Zed's own phone
// offers Clap again on Bo's song once his own has ended.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const BAR = '[data-region="nowbar"]';

/** Every layout shift not caused by input, summed from the page's first paint. */
async function watchShifts(page: Page): Promise<() => Promise<number>> {
	await page.addInitScript(() => {
		const w = window as unknown as { __cls: number };
		w.__cls = 0;
		new PerformanceObserver((list) => {
			for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[])
				if (!e.hadRecentInput) w.__cls += e.value;
		}).observe({ type: 'layout-shift', buffered: true });
	});
	return () => page.evaluate(() => (window as unknown as { __cls: number }).__cls);
}

const pillText = (page: Page) => page.locator(`${BAR} .nbpill .tx`).innerText();
/** The pill's line 1, who's singing what ("Zed · sweet-caroline", or "Nobody's singing"). */
const line1 = (page: Page) => page.locator(`${BAR} .nbpill .l1`).innerText();

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	for (const [width, height] of [
		[390, 844],
		[320, 640]
	] as const)
		test(`#2978: at ${width}, idle → queued → Zed → Bo → idle, each change shifts the page < 0.01`, async ({
			world
		}) => {
			test.setTimeout(180_000);
			const worker = await startFakeWorker(world);
			const zed = await world.openPhone('Zed');
			const bo = await world.openPhone('Bo');
			await readySong(world, zed, 'caroline');
			const fay = await world.openPhone('Fay');
			await fay.setViewportSize({ width, height });
			const cls = await watchShifts(fay);
			await fay.goto('/');
			await expect(fay.locator(`${BAR} .nbpill`)).toBeVisible({ timeout: 15_000 });
			await fay.waitForLoadState('networkidle');
			await fay.waitForTimeout(800);

			let before = await cls();
			let was = await pillText(fay);
			/** Wait for the pill to change (or its line 1 to say `want`), let it settle, and check what it moved. */
			const step = async (label: string, want?: RegExp) => {
				if (want)
					await expect
						.poll(() => line1(fay), { timeout: 60_000, message: `${label}: line 1 never said so` })
						.toMatch(want);
				else
					await expect
						.poll(() => pillText(fay), { timeout: 60_000, message: `${label}: the pill never changed` })
						.not.toBe(was);
				await fay.waitForTimeout(800);
				const now = await cls();
				expect(now - before, `${label}: layout shift`).toBeLessThan(0.01);
				before = now;
				was = await pillText(fay);
			};

			await queueReady(zed, 'caroline');
			await step('queued');
			await queueReady(bo, 'caroline');
			await world.openTv();
			await step('Zed singing', /^Zed · /);
			await step('Bo singing', /^Bo · /);
			await step('idle again', /^Nobody's singing/);
			expect(await cls(), 'across the whole run').toBeLessThan(0.01);
			await worker.stop();
		});

	test("#2979: the singer's phone offers Clap again on the next singer's song once their own has ended", async ({
		world
	}) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world);
		const zed = await world.openPhone('Zed');
		const bo = await world.openPhone('Bo');
		await readySong(world, zed, 'caroline');
		for (const p of [zed, bo]) await p.setViewportSize({ width: 390, height: 844 });
		await queueReady(zed, 'caroline');
		await queueReady(bo, 'caroline');
		await world.openTv();

		// Zed's song and then its after-song are full screen on /turn, with no bar (G-24, G-18 R10). Pick your next song
		// leaves for a page with the bar, which offers Clap for Bo's song.
		await zed.getByRole('button', { name: 'Pick your next song' }).click({ timeout: 30_000 });
		await expect(zed.locator(BAR).getByRole('button', { name: /^Clap for Bo/ })).toBeVisible({ timeout: 30_000 });
		await worker.stop();
	});
});
