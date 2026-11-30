// AN UNMADE SONG SAYS HOW LONG IT TAKES TO MAKE, BEFORE THE PICK (proposal 45, #1426). One song is made first so the
// box has history; then a search row that is neither ready nor being made ends its byline with "<time> to make", in the
// processing card's own words, and after the tap the card shows the same time. The row being made, and a ready row,
// say nothing of it; neither does a fresh box. `MAKE_TIME_OUT=<dir>` writes the search at 390, 320 and 320 at 200%
// text, with and without history, a long title among the rows.
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, openQueue } from '../../world/actors';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = process.env.MAKE_TIME_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

const LONG = 'the-longest-song-title-anyone-has-ever-tried-to-sing-at-karaoke-night';
test.use({
	demoLibrary: [[...DEMO_LIBRARY, { file: `${LONG}.wav`, seconds: 8, hz: [220, 330] }], { scope: 'test' }]
});

/** One song made end to end, quickly, so the next one has a history to be timed against. */
async function makeHistory(world: World): Promise<void> {
	const quick = await startFakeWorker(world, { workerId: 'box', slowMs: 150, ranAsAsked: true });
	const theo = await world.openPhone('Theo');
	const first = await world.awaitDemoTrack('believin');
	expect((await theo.request.post('/api/process', { data: { mediaId: first.id } })).ok()).toBe(true);
	await expect
		.poll(
			async () => {
				const body = (await theo.request.get('/api/library').then((r) => r.json())) as {
					library: { id: string; lyricsRef?: string | null; instrumentalRef?: string | null }[];
				};
				return body.library.some((m) => m.id === first.id && !!m.instrumentalRef && !!m.lyricsRef);
			},
			{ timeout: 60_000, message: 'the history song never finished' }
		)
		.toBe(true);
	await quick.stop();
	await theo.close();
}

const row = (phone: Page, query: RegExp) => phone.locator(SEL.songRow).filter({ hasText: query }).first();
const byline = (phone: Page, query: RegExp) => row(phone, query).locator('.byline');

async function search(phone: Page, q: string): Promise<void> {
	await phone.locator(SEL.search).fill(q);
	await expect(row(phone, new RegExp(q, 'i'))).toBeVisible({ timeout: 15_000 });
}

/** The search at 390, 320 and 320 with the text doubled, as `<name>-<label>.png`. */
async function frames(phone: Page, name: string): Promise<void> {
	if (!OUT) return;
	for (const [label, width, root] of [
		['390', 390, ''],
		['320', 320, ''],
		['320-200', 320, '32px']
	] as const) {
		await phone.setViewportSize({ width, height: 700 });
		await phone.evaluate((size) => document.documentElement.style.setProperty('font-size', size), root);
		await phone.waitForTimeout(200);
		await phone.screenshot({ path: `${OUT}/${name}-${label}.png` });
	}
	await phone.evaluate(() => document.documentElement.style.removeProperty('font-size'));
	await phone.setViewportSize({ width: 390, height: 844 });
}

test('with history, an unmade row says how long it takes to make, and the processing card agrees', async ({
	world
}) => {
	test.setTimeout(180_000);
	await makeHistory(world);
	const slow = await startFakeWorker(world, { workerId: 'box', slowMs: 3_000, keepaliveMs: 250, ranAsAsked: true });
	try {
		await world.awaitDemoTrack('caroline');
		await world.awaitDemoTrack(LONG.slice(0, 20));
		const maya = await world.openPhone('Maya');
		await openBrowseFromHome(maya);

		// A ready row: no estimate. It is the song the history was made from.
		await search(maya, 'believin');
		await expect(byline(maya, /believin/i)).not.toContainText('to make');

		await search(maya, 'longest');
		await expect(byline(maya, /longest/i)).toContainText(/ to make$/);
		await frames(maya, 'make-long');

		await search(maya, 'caroline');
		const line = byline(maya, /caroline/i);
		await expect(line).toContainText(/ · (under a minute|~\d+ min) to make$/);
		const promised = (await line.textContent())!.match(/ · (under a minute|~\d+ min) to make$/)![1]!;
		await frames(maya, 'make-history');

		// The tap: the row is being made and drops the estimate; the card shows the same time.
		await row(maya, /caroline/i)
			.locator(SEL.singAction)
			.click();
		await expect(byline(maya, /caroline/i)).not.toContainText('to make', { timeout: 15_000 });
		await openQueue(maya);
		await expect(maya.locator(SEL.processing).first()).toContainText(promised, { timeout: 30_000 });
	} finally {
		await slow.stop();
	}
});

test('a fresh box says nothing about how long a song takes to make', async ({ world }) => {
	test.setTimeout(120_000);
	const quick = await startFakeWorker(world, { workerId: 'box', slowMs: 150, ranAsAsked: true });
	try {
		await world.awaitDemoTrack('caroline');
		const maya = await world.openPhone('Maya');
		await openBrowseFromHome(maya);
		await search(maya, 'caroline');
		await expect(row(maya, /caroline/i).locator(SEL.singAction)).toBeVisible();
		await expect(byline(maya, /caroline/i)).not.toContainText('to make');
		await frames(maya, 'make-no-history');
	} finally {
		await quick.stop();
	}
});
