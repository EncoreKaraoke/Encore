// #1070: the list under a cooking card holds still when the card changes state. Theo's song waits with no maker,
// a failing worker takes it (the card is "Making karaoke…", a row shorter, for about a frame) and fails it, and
// Try again goes round once more. No layout shift with Reduce Motion or without, and under Reduce Motion the row
// under the card is drawn at one place throughout. On main, under Reduce Motion, that row jumped 28 px up and back.
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, openQueue, queueReady, readySong } from '../../world/actors';
import type { Page, TestInfo } from '@playwright/test';

const SECS = 40;
test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }] });

type Seen = { shifts: string[]; heights: number[]; under: number[] };
/** From now on, every layout shift, and each new card height and drawn top of the row under the card, per frame. */
const watch = (page: Page) =>
	page.evaluate(() => {
		const w = window as unknown as { seen: Seen };
		const seen: Seen = (w.seen = { shifts: [], heights: [], under: [] });
		new PerformanceObserver((l) => {
			for (const e of l.getEntries() as unknown as { value: number; sources: { node?: Node }[] }[])
				seen.shifts.push(`${e.value.toFixed(4)} ${e.sources.map((s) => (s.node as Element)?.className).join(' ')}`);
		}).observe({ type: 'layout-shift' });
		const note = (xs: number[], x: number) => xs.at(-1) !== x && xs.push(x);
		const tick = () => {
			const rows = [...document.querySelectorAll('.qrow')];
			const card = document.querySelector('.qrow.proc');
			const under = card && rows[rows.indexOf(card) + 1];
			if (card) note(seen.heights, Math.round(card.getBoundingClientRect().height));
			if (under) note(seen.under, Math.round(under.getBoundingClientRect().top));
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: Seen }).seen);

async function frame(page: Page, testInfo: TestInfo, name: string) {
	const path = testInfo.outputPath(`${name}.png`);
	await page.screenshot({ path });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

for (const motion of ['reduce', 'no-preference'] as const)
	for (const [width, height] of [
		[390, 844],
		[320, 640]
	] as const) {
		test(`${width}, ${motion} motion: the list under a cooking card holds still from waiting to failed and back`, async ({
			world
		}, testInfo) => {
			test.setTimeout(150_000);
			const worker = await startFakeWorker(world, { seconds: SECS });
			const maya = await world.openPhone('Maya');
			const theo = await world.openPhone('Theo');
			await theo.setViewportSize({ width, height });
			await theo.emulateMedia({ reducedMotion: motion });
			await readySong(world, maya, 'caroline');
			await readySong(world, maya, 'bohemian');
			await world.openTv();
			await queueReady(maya, 'caroline');
			await worker.stop();
			// Theo's song queues with no maker, then Maya's ready one queues under it: the row that would move.
			await theo.goto('/');
			await openBrowseFromHome(theo);
			await theo.locator(SEL.search).fill('livin');
			await theo.locator(`${SEL.addTurn}, ${SEL.sing}`).first().click();
			await queueReady(maya, 'bohemian');
			await openQueue(theo);
			await expect(theo.locator(SEL.stalledTurn)).toHaveCount(1, { timeout: 15_000 });
			await expect(theo.locator(`${SEL.stalledTurn} + .qrow`)).toBeVisible();
			await theo.waitForTimeout(1_000);
			await watch(theo);
			const tag = `phone-${width}-${motion === 'reduce' ? 'reduced' : 'motion'}`;
			await frame(theo, testInfo, `${tag}-waiting`);

			const bad = await startFakeWorker(world, { seconds: SECS, workerId: 'bad-1', fail: 'stems' });
			try {
				await expect(theo.locator(SEL.failedTurn)).toBeAttached({ timeout: 60_000 });
				await theo.waitForTimeout(600);
				await frame(theo, testInfo, `${tag}-failed`);
				await theo.locator(`${SEL.failedTurn} [data-testid="card-retry"]`).click();
				await expect(theo.locator(SEL.processing).first()).toContainText('Trying again…');
				await expect(theo.locator(SEL.failedTurn)).toBeAttached({ timeout: 60_000 });
				await theo.waitForTimeout(600);
				const s = await seen(theo);
				const report = JSON.stringify(s);
				console.log(`#1070 ${tag}: ${report}`);
				testInfo.annotations.push({ type: 'frames', description: report });
				expect(s.shifts, report).toEqual([]);
				// With motion the row glides by transform, which is the hold's design; under Reduce Motion it must not move.
				if (motion === 'reduce') expect(s.under, `the row under the card moved: ${report}`).toHaveLength(1);
			} finally {
				await bad.stop();
			}
		});
	}
