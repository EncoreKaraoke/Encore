// THE QUEUE'S LATER LIST AND ITS EMPTY STATE (#1429), at 390x844 and 320x568: a guest waiting, the singer on deck,
// the singer singing, and the host's empty queue with "Show the night". Evidence for the PR; `probe/queue-later-flat`
// pins the look. `QUEUE_SHOTS_OUT=<dir>` writes the PNGs there.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { openQueue, queueReady, readySong } from '../../world/actors';
import type { Page, TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

/** Long enough that the first song is still on for every frame. */
const SECS = 150;
test.use({
	demoLibrary: [
		[
			...DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })),
			{ file: 'mr-brightside.wav', seconds: SECS, hz: [207.65, 261.63, 311.13] }
		],
		{ scope: 'test' }
	]
});

const SIZES = [
	{ width: 390, height: 844 },
	{ width: 320, height: 568 }
];

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	const out = process.env.QUEUE_SHOTS_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	for (const size of SIZES) {
		await page.setViewportSize(size);
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.evaluate(() => window.scrollTo(0, 0));
		await page.evaluate(() => document.fonts.ready.then(() => true));
		const path = join(out, `${name}-${size.width}.png`);
		// The viewport, not the full page: the dock is fixed, so a full-page frame draws it mid-page.
		await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
		await testInfo.attach(`${name}-${size.width}.png`, { path, contentType: 'image/png' });
		// At 320 the Later list can sit under the fold, so it gets a second frame scrolled to its heading.
		const head = page.locator('.grouphead');
		if (size.width === 320 && (await head.count())) {
			await head.evaluate((el) => el.scrollIntoView({ block: 'start' }));
			const list = join(out, `${name}-${size.width}-list.png`);
			await page.screenshot({ path: list, animations: 'disabled', caret: 'hide' });
			await testInfo.attach(`${name}-${size.width}-list.png`, { path: list, contentType: 'image/png' });
		}
	}
}

test('the queue with a song on: waiting, on deck and singing', async ({ world }, testInfo) => {
	const worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		for (const q of ['caroline', 'believin', 'prayer', 'brightside', 'bohemian']) await readySong(world, maya, q);
		await queueReady(maya, 'caroline');
		await expect(maya.locator(SEL.npStripTitle)).toContainText(/caroline/i);
		await queueReady(theo, 'believin');
		await queueReady(ana, 'prayer');
		await queueReady(maya, 'bohemian');
		await queueReady(ana, 'brightside');
		// One row marked Everyone's up (#1447), so the frames show that state on the flat row too.
		await openQueue(ana);
		const mine = ana.locator(SEL.queueRow, { hasText: 'mr-brightside' });
		await mine.getByTestId('row-for-room').click();
		await expect(mine.getByTestId('row-for-room')).toHaveAttribute('aria-pressed', 'true');

		for (const [page, name] of [
			[ana, 'queue-waiting'],
			[theo, 'queue-on-deck'],
			[maya, 'queue-singing']
		] as const) {
			await openQueue(page);
			await expect(page.locator(SEL.queueRow).first()).toBeVisible();
			await shoot(page, testInfo, name);
		}
	} finally {
		await worker.stop();
	}
});

/* A reorder as numbered frames (`reorder-<width>-NN.png`) for a GIF: Ana drags her last row up past Maya's by touch-
   size pointer steps, then moves it back down with the grip's ArrowDown. */
test('a reorder, by drag and by keyboard, frame by frame', async ({ world }, testInfo) => {
	const out = process.env.QUEUE_SHOTS_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	const worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const maya = await world.openPhone('Maya');
		const ana = await world.openPhone('Ana');
		for (const q of ['caroline', 'prayer', 'bohemian', 'brightside']) await readySong(world, maya, q);
		await queueReady(maya, 'caroline');
		await expect(maya.locator(SEL.npStripTitle)).toContainText(/caroline/i);
		await queueReady(ana, 'prayer');
		await queueReady(maya, 'bohemian');
		await queueReady(ana, 'brightside');
		await ana.setViewportSize({ width: 390, height: 844 });
		await openQueue(ana);
		const rows = ana.locator(SEL.queueRow);
		await expect(rows).toHaveCount(3);
		// Centred: the fixed dock covers the bottom of the page, and a press there hits the dock.
		await rows.last().evaluate((el) => el.scrollIntoView({ block: 'center' }));
		const first = (await rows.first().boundingBox())!;
		const clip = { x: 0, y: Math.max(0, first.y - 36), width: 390, height: 300 };
		let n = 0;
		const frame = async () => {
			const path = join(out, `reorder-390-${String(n++).padStart(2, '0')}.png`);
			await ana.screenshot({ path, clip, caret: 'hide' });
		};
		await frame();
		const grip = rows.last().locator(SEL.queueGrip);
		const a = (await grip.boundingBox())!;
		const mid = (await rows.nth(1).boundingBox())!;
		const x = a.x + a.width / 2;
		await ana.mouse.move(x, a.y + a.height / 2);
		await ana.mouse.down();
		for (let i = 1; i <= 8; i++) {
			await ana.mouse.move(x, a.y + a.height / 2 + ((mid.y + 4 - a.y - a.height / 2) * i) / 8, { steps: 2 });
			await frame();
		}
		await ana.mouse.up();
		await expect(ana.locator(SEL.queueTitle)).toHaveText(['livin-on-a-prayer', 'mr-brightside', 'bohemian-rhapsody']);
		for (let i = 0; i < 4; i++) await frame();
		await rows.nth(1).locator(SEL.queueGrip).focus();
		await frame();
		await ana.keyboard.press('ArrowDown');
		for (let i = 0; i < 6; i++) await frame();
		await expect(ana.locator(SEL.queueTitle)).toHaveText(['livin-on-a-prayer', 'bohemian-rhapsody', 'mr-brightside']);
		await expect(rows.last().locator(SEL.queueGrip)).toBeFocused();
		await frame();
	} finally {
		await worker.stop();
	}
});

test('the empty queue, for the host', async ({ world }, testInfo) => {
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	await openQueue(host);
	await expect(host.getByTestId('show-night')).toBeVisible();
	await shoot(host, testInfo, 'queue-empty-host');
});
