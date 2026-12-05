// THE QUEUE TAB HOLDS STILL WHEN A SONG STARTS AND ENDS. Theo watches /queue on his phone in an idle room. Maya takes
// a turn, the room starts its FIRST song, then it is skipped with nothing playable behind it. Nothing on the page may
// move: since #1475 there is no Now card to arrive or leave (the dock says what is playing), and a page that drew one
// back would jump everything under it by its height (CLS about 0.31 at 390 before the holds). Nobody on Theo's phone
// touches anything, so every entry counts. Two rooms: an empty queue, and one where Theo's own song is still cooking.
//
// THE PAGE, NOT THE DOCK: the fixed dock is the phone layout's, on every tab, so only entries naming something inside
// `main` count. NOR A ROW'S OWN CONTENT: Maya's turn reaches the queue a beat before it plays, so for about 100 ms
// Theo's cooking row has a neighbour, grows its reorder grip, and its title slides sideways; the row BOX moving fails.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { goOffline, openBrowseFromHome, openQueue, queueReady, readySong, transportTap } from '../../world/actors';
import type { Page } from '@playwright/test';

type Watch = { shifts: { value: number; sources: string[] }[]; before: number };

/** From now on: every layout-shift entry with a source inside `main`, and where the page's first block is drawn. */
async function watchPage(page: Page): Promise<void> {
	await page.evaluate(() => {
		const w = window as unknown as { __watch: Watch; __obs?: PerformanceObserver };
		const main = document.querySelector('main')!;
		const first = () => main.querySelector(':scope > .below')!.firstElementChild!.getBoundingClientRect().top;
		w.__obs?.disconnect();
		w.__watch = { shifts: [], before: first() };
		(w as unknown as { __first: () => number }).__first = first;
		w.__obs = new PerformanceObserver((list) => {
			for (const e of list.getEntries() as unknown as { value: number; sources: { node?: Node | null }[] }[]) {
				const inPage = e.sources.filter(
					(s) => !!s.node && main.contains(s.node) && !(s.node as Element).parentElement?.closest('.qrow')
				);
				if (inPage.length)
					w.__watch.shifts.push({
						value: e.value,
						sources: inPage.map((s) => (s.node as Element).className?.toString() ?? '?')
					});
			}
		});
		w.__obs.observe({ type: 'layout-shift', buffered: false });
	});
}

async function expectStill(page: Page, moment: string): Promise<void> {
	const { w, now } = await page.evaluate(() => {
		const x = window as unknown as { __watch: Watch; __first: () => number };
		return { w: x.__watch, now: x.__first() };
	});
	/* Under 0.001: a block that moves less than the holds' 0.5 px is not held (`+page.svelte`), and with no Now card's
	   full-height move to absorb it that sub-pixel wobble is filed (0.0001 measured). The first block's top is
	   asserted to 2 px below, which is what catches a real jump. */
	expect
		.soft(
			w.shifts.filter((s) => s.value >= 0.001),
			`layout shift inside main ${moment}`
		)
		.toEqual([]);
	expect.soft(Math.abs(now - w.before), `px the page's first block moved ${moment}`).toBeLessThan(2);
	await expect.soft(page.locator('main .now'), `a Now card drew ${moment}`).toHaveCount(0);
}

for (const width of [390, 320]) {
	for (const under of ['empty', 'row'] as const) {
		test(`${width}px, ${under}: /queue holds still as the first song starts and as it leaves`, async ({ world }) => {
			const worker = await startFakeWorker(world);
			const maya = await world.openPhone('Maya');
			const theo = await world.openPhone('Theo');
			await theo.setViewportSize({ width, height: 844 });
			try {
				await readySong(world, maya, 'caroline');
			} finally {
				// No worker from here, so a song Theo asks for stays cooking (p19's fixture).
				await worker.stop();
			}
			if (under === 'row') {
				await openBrowseFromHome(theo);
				await theo.locator(SEL.search).fill('believin');
				await theo.locator(SEL.sing).first().click();
			}
			await openQueue(theo);
			if (under === 'row') await expect(theo.locator(SEL.processing)).toHaveCount(1);
			else await expect(theo.getByText('Nothing queued yet')).toBeVisible();
			await theo.evaluate(() => document.fonts.ready.then(() => true));

			// MOMENT 1: the room's first song starts. The room is idle, so Maya's turn plays at once.
			await watchPage(theo);
			await queueReady(maya, 'caroline');
			await expect(theo.locator(SEL.npStripTitle)).toContainText(/caroline/i, { timeout: 10_000 });
			await theo.waitForTimeout(1_000);
			await expectStill(theo, 'as the first song started');

			// MOMENT 2: skipped, with nothing playable behind it.
			await watchPage(theo);
			await transportTap(maya, 'skip');
			await expect(theo.locator(SEL.npStripTitle)).toHaveCount(0, { timeout: 10_000 });
			await theo.waitForTimeout(1_000);
			await expectStill(theo, 'as the song left');
			if (under === 'row') await expect(theo.locator(SEL.processing)).toHaveCount(1);
			else await expect(theo.getByText('Nothing queued yet')).toBeVisible();
		});
	}
}

// A SONG THE PAGE WAS TOLD ABOUT LATE CAME WITH THE PAGE: a reload during a song, and a reconnect after the song
// changed, ease nothing (`data-settle` is the holds' easing).
test('390px: a reload during a song, and a reconnect after the song changed, are a cut', async ({ world }) => {
	const worker = await startFakeWorker(world);
	const maya = await world.openPhone('Maya');
	const theo = await world.openPhone('Theo');
	await theo.setViewportSize({ width: 390, height: 844 });
	try {
		await readySong(world, maya, 'caroline');
		await readySong(world, maya, 'believin');
	} finally {
		await worker.stop();
	}
	await theo.addInitScript(() => {
		const w = window as unknown as { __settled: boolean };
		w.__settled = false;
		new MutationObserver(() => {
			if (document.querySelector('main [data-settle]')) w.__settled = true;
		}).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-settle'] });
	});
	const settled = () => theo.evaluate(() => (window as unknown as { __settled: boolean }).__settled);
	await openQueue(theo);
	await queueReady(maya, 'caroline');
	// Another phone queues the next song: Maya's is on /turn once hers starts.
	await queueReady(await world.openPhone('Ana'), 'believin');
	await expect(theo.locator(SEL.npStripTitle)).toContainText(/caroline/i, { timeout: 10_000 });

	await theo.reload();
	await expect(theo.locator(SEL.npStripTitle)).toContainText(/caroline/i, { timeout: 10_000 });
	await theo.waitForTimeout(1_000);
	expect.soft(await settled(), 'the page eased on a reload').toBe(false);

	await theo.evaluate(() => void ((window as unknown as { __settled: boolean }).__settled = false));
	await goOffline(theo);
	await expect(theo.locator(SEL.npStripOffline)).toContainText('Reconnecting…', { timeout: 15_000 });
	await transportTap(maya, 'skip');
	await expect(maya.locator(SEL.npStripTitle)).toContainText(/believin/i, { timeout: 10_000 });
	await theo.context().setOffline(false);
	await expect(theo.locator(SEL.npStripTitle)).toContainText(/believin/i, { timeout: 15_000 });
	await theo.waitForTimeout(1_000);
	expect.soft(await settled(), 'the page eased on a reconnect').toBe(false);
});
