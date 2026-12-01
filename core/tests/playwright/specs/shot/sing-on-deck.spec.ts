// SING KNOWS WHEN YOU'RE ON DECK (redesign T5, #1431). Theo sings; Ana is On deck and Maya is after her, on the Sing
// tab. Ana taps Not yet, so Maya is On deck now without touching her phone: every layout shift on Maya's screen counts.
// The now-line says "You're next · Theo · <song>" and links to her card, a screen reader hears it once, and nothing moves.
// It clears when Maya taps Not yet herself, and when her turn starts. `SHOT_OUT=<dir>` writes the frames.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openQueue, queueReady, readySong, transportTap } from '../../world/actors';
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

type Watch = { shifts: number[]; said: string[] };

/** From the first frame: every layout shift with no input in front of it, and each text the On deck live region took. */
async function watch(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const w = window as unknown as { __w: Watch };
		w.__w = { shifts: [], said: [] };
		new PerformanceObserver((l) => {
			for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
				if (!e.hadRecentInput) w.__w.shifts.push(e.value);
		}).observe({ type: 'layout-shift', buffered: true });
		const hook = () => {
			const live = document.querySelector('.dock .strip .next[role="status"]');
			if (!live) return void requestAnimationFrame(hook);
			new MutationObserver(() => {
				const t = live.textContent?.trim() ?? '';
				if (t) w.__w.said.push(t);
			}).observe(live, { childList: true, characterData: true, subtree: true });
		};
		hook();
	});
}
const read = (page: Page) => page.evaluate(() => (window as unknown as { __w: Watch }).__w);

/** Theo singing, Ana On deck, Maya after her and on Sing at `width`; then Ana's Not yet puts Maya On deck. */
async function mayaGoesOnDeck(world: World, width: number, out: string) {
	const theo = await world.openPhone('Theo');
	const ana = await world.openPhone('Ana');
	const maya = await world.openPhone('Maya');
	await readySong(world, theo, 'believin');
	await readySong(world, theo, 'prayer');
	await readySong(world, theo, 'caroline');
	await queueReady(theo, 'believin');
	await expect(theo.locator(SEL.npStripTitle)).toBeAttached();
	await queueReady(ana, 'prayer');
	await queueReady(maya, 'caroline');

	await maya.setViewportSize({ width, height: width === 320 ? 568 : 844 });
	await maya.emulateMedia({ reducedMotion: 'reduce' });
	await watch(maya);
	await maya.goto('/');
	const line = maya.locator(SEL.npStrip);
	await expect(line).toContainText(/believin/i);
	await maya.screenshot({ path: join(out, `sing-before-on-deck-${width}.png`) });
	const before = (await read(maya)).shifts.length;

	await openQueue(ana);
	await ana
		.locator('.deck:not(.up)')
		.getByRole('button', { name: /^Not yet/ })
		.click();
	await expect(ana.locator('.deck:not(.up)')).toHaveCount(0);
	await maya.waitForTimeout(800);
	await maya.screenshot({ path: join(out, `sing-on-deck-${width}.png`) });
	return { theo, maya, line, before };
}

for (const width of [390, 320]) {
	test(`Sing on deck at ${width}: the now-line says you're next, once, and nothing moves; Not yet clears it`, async ({
		world
	}, testInfo) => {
		test.setTimeout(240_000);
		const out = process.env.SHOT_OUT ?? testInfo.outputDir;
		mkdirSync(out, { recursive: true });
		const worker = await startFakeWorker(world, { seconds: 120 });
		try {
			const { maya, line, before } = await mayaGoesOnDeck(world, width, out);
			// THE CUE: in front of who sings what on the now-line, which links to the On deck card, with Theo's mic
			// after it so the line reads "you're next; Theo is singing" (#1503). The playing title stays where every
			// reader of the line looks for it.
			await expect(line.locator('.next')).toHaveText("You're next");
			await expect(line.locator('.who')).toHaveText('Theo');
			await expect(maya.locator(SEL.npStripTitle)).toContainText(/believin/i);
			await expect(line.locator('a.meta')).toHaveAttribute('href', '/queue');
			await expect(line.locator('.dot')).toBeVisible();
			const w = await read(maya);
			expect(w.shifts.slice(before), 'the cue moved the layout').toEqual([]);
			expect(w.said, 'a screen reader should hear the cue once').toEqual(["You're next"]);

			// LARGE TEXT (#1538): at 200% the cue, the name and the title wrap inside the line rather than running under
			// the heart and Cheer keys. Doubling the root is how p15 models the guest's text-size setting.
			const big = await maya.addStyleTag({ content: 'html { font-size: 200% !important; }' });
			const over = await line.locator('a.meta').evaluate((m) => m.scrollWidth - m.clientWidth);
			expect(over, "at 200% text the now-line runs past its own box, under the dock's keys").toBeLessThanOrEqual(0);
			await big.evaluate((s) => (s as Element).remove());

			// Maya's own Not yet: Ana is On deck again, and Sing stops saying Maya is next.
			await openQueue(maya);
			await maya
				.locator('.deck:not(.up)')
				.getByRole('button', { name: /^Not yet/ })
				.click();
			await expect(maya.locator('.deck:not(.up)')).toHaveCount(0);
			await maya.goto('/');
			await expect(line).toContainText(/believin/i);
			await expect(line).not.toContainText("You're next");
			await expect(line.locator('.next')).toHaveText('');
			await maya.screenshot({ path: join(out, `sing-after-not-yet-${width}.png`) });
		} finally {
			await worker.stop();
		}
	});
}

test('Sing on deck: the cue clears the moment your turn starts', async ({ world }, testInfo) => {
	test.setTimeout(240_000);
	const out = process.env.SHOT_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const { theo, line } = await mayaGoesOnDeck(world, 390, out);
		await expect(line).toContainText("You're next");
		await transportTap(theo, 'skip');
		await expect(line).toContainText(/caroline/i);
		await expect(line).not.toContainText("You're next");
		await expect(line.locator('.next')).toHaveText('');
	} finally {
		await worker.stop();
	}
});
