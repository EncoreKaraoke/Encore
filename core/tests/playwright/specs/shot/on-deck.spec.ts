// ON DECK, driven for real: three singers, a fake worker so the songs are ready, Theo singing, Maya next, Ana
// behind her. Maya sets −2 on her on-deck card before her turn; Theo skips; the new TV (`/tv?ui=next`) opens on
// Maya's song. Frames go to ON_DECK_OUT (or the test's output dir), phone at 390x844 in both colour schemes, TV at
// 1920x1080.
//
// The fixture tracks are 8 seconds long, so the song before yours is ALWAYS inside the 30-second heads-up: the
// on-deck frame here is the heads-up state. The resting state is on the dev-only /components gallery.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openQueue, queueReady, readySong, transportTap } from '../../world/actors';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

test('on deck: the card, the preset, and the singer on the TV', async ({ world }, testInfo) => {
	const out = process.env.ON_DECK_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	const worker = await startFakeWorker(world);
	try {
		const theo = await world.openPhone('Theo');
		const maya = await world.openPhone('Maya', { stop: 'End' });
		const ana = await world.openPhone('Ana');
		await readySong(world, theo, 'believin');
		await readySong(world, theo, 'caroline');
		await readySong(world, theo, 'prayer');

		await queueReady(theo, 'believin');
		await expect(theo.locator(SEL.npStripTitle)).toBeAttached();
		await queueReady(maya, 'caroline');
		await queueReady(ana, 'prayer');

		await openQueue(maya);
		const deck = maya.locator('.deck:not(.up)');
		await expect(deck).toBeVisible();
		await expect(deck.getByRole('button', { name: 'Not yet — let Ana go first' })).toHaveText('Let Ana go first');
		await deck.getByRole('button', { name: /^Lower .+ by one semitone$/ }).click();
		await deck.getByRole('button', { name: /^Lower .+ by one semitone$/ }).click();
		await expect(deck).toContainText('Key · −2');
		await expect(deck).toContainText('You’re next');
		// The key is said once on this screen: the card's "A minor → G minor", not again on Maya's queued row.
		await expect(maya.locator('.qrow', { hasText: 'sweet-caroline' })).not.toContainText('minor');
		await expect(maya.locator('.qrow', { hasText: 'livin-on-a-prayer' })).toContainText('minor');

		// The viewport, not `fullPage`: the dock is fixed, and a full-page capture paints it over the card's middle.
		await deck.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		for (const scheme of ['dark', 'light'] as const) {
			await maya.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
			await maya.screenshot({ path: join(out, `phone-on-deck-${scheme}.png`) });
		}

		// Theo's turn ends; Maya's starts in the key she set, and her phone goes to `/turn` (G-24, since the switch #2007):
		// the old card's focus handoff on /queue is no longer on screen.
		await transportTap(theo, 'skip');
		await expect(maya.locator('[data-turn-screen="up"], [data-turn-screen="singing"]')).toBeVisible();
		await expect(maya.locator(SEL.npStripTitle)).toContainText(/caroline/i);
		await maya.screenshot({ path: join(out, 'phone-singing-after-preset.png') });

		// The new TV's stage names Maya and her song. Dropped: the old lower third's "Key -2" (#992's words). T-04 shows no
		// key at all; the preset moves the audio only (TV-34).
		const tv = await world.openTv();
		const stage = tv.locator('[data-screen="T-04"] .t04');
		await expect(stage.locator('header.band .chip .name')).toHaveText('Maya', { timeout: 30_000 });
		await expect(stage.locator('header.band .song')).toContainText(/caroline/i);
		await expect(stage).not.toContainText('Key');
		for (const scheme of ['dark', 'light'] as const) {
			await tv.emulateMedia({ colorScheme: scheme });
			await tv.screenshot({ path: join(out, `tv-stage-${scheme}.png`) });
		}
	} finally {
		await worker.stop();
	}
});

// Mid-song, the singer goes from Singing to Search and queues her next song (#2966), and Search stays put.
test('on deck: no card, and no "grab the mic", while you are the one singing', async ({ world }) => {
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const maya = await world.openPhone('Maya', { stop: 'End' });
		await readySong(world, maya, 'caroline');
		await readySong(world, maya, 'prayer');
		await queueReady(maya, 'caroline');
		const singing = maya.locator('[data-turn-screen="singing"]');
		await expect(singing).toBeVisible({ timeout: 15_000 });
		await expect(maya.locator(SEL.npStripTitle)).toContainText(/caroline/i);
		await singing.locator('[data-region="turn-search"]').click();
		await expect(maya).toHaveURL(/\/search$/);
		await queueReady(maya, 'prayer');
		await maya.waitForTimeout(1_000);
		await expect(maya, 'the Add mid-song leaves the singer on Search').toHaveURL(/\/search/);
		await openQueue(maya);
		await expect(maya.locator(SEL.npStripTitle)).toContainText(/caroline/i);
		await expect(maya.locator(SEL.queueTitle)).toHaveText(['livin-on-a-prayer']);
		await expect(maya.locator('.deck:not(.up)')).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});

// #1636: on your own card the clock and the "Your song" label never overlap, at 320 with 200% text too; at 390 with
// 200% text there is room, so the label stays.
test('your song: the clock never overlaps the label, at 200% text', async ({ world }) => {
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const maya = await world.openPhone('Maya');
		await readySong(world, maya, 'caroline');
		await queueReady(maya, 'caroline');
		await openQueue(maya);
		await expect(maya.locator('main .deck.up .clock')).toBeVisible({ timeout: 15_000 });
		await maya.addStyleTag({ content: 'html { font-size: 200% !important; }' });
		const read = () =>
			maya.locator('main .deck.up').evaluate((deck) => {
				const label = deck.querySelector('.meta > span')!;
				const a = label.getBoundingClientRect();
				const b = deck.querySelector('.clock')!.getBoundingClientRect();
				const shown = getComputedStyle(label).visibility !== 'hidden';
				return { shown, overlap: shown && a.right > b.left && b.right > a.left };
			});
		await maya.setViewportSize({ width: 320, height: 568 });
		expect((await read()).overlap, 'the clock overlaps "Your song" at 320, 200% text').toBe(false);
		await maya.setViewportSize({ width: 390, height: 844 });
		expect(await read(), 'at 390, 200% text the label has room').toEqual({ shown: true, overlap: false });
	} finally {
		await worker.stop();
	}
});

test('on deck: Not yet lets the next singer go first, once', async ({ world }, testInfo) => {
	const out = process.env.ON_DECK_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	const worker = await startFakeWorker(world);
	try {
		const theo = await world.openPhone('Theo');
		const maya = await world.openPhone('Maya', { stop: 'End' });
		const ana = await world.openPhone('Ana');
		await readySong(world, theo, 'believin');
		await readySong(world, theo, 'caroline');
		await readySong(world, theo, 'prayer');
		await queueReady(theo, 'believin');
		await expect(theo.locator(SEL.npStripTitle)).toBeAttached();
		await queueReady(maya, 'caroline');
		await queueReady(ana, 'prayer');

		await openQueue(maya);
		const deck = maya.locator('.deck:not(.up)');
		await deck.getByRole('button', { name: 'Not yet — let Ana go first' }).click();
		await expect(deck).toHaveCount(0);
		await expect
			.poll(() => maya.locator(SEL.queueTitle).allInnerTexts())
			.toEqual(['livin-on-a-prayer', 'sweet-caroline']);
		await maya.emulateMedia({ reducedMotion: 'reduce' });
		await maya.screenshot({ path: join(out, 'phone-after-not-yet.png') });

		// Ana sings; Maya is on deck again, and the button is gone for good.
		await transportTap(theo, 'skip');
		await expect(deck).toBeVisible();
		await expect(deck.getByRole('button', { name: /Not yet/ })).toHaveCount(0);
		await deck.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		await maya.screenshot({ path: join(out, 'phone-on-deck-not-yet-spent.png') });
	} finally {
		await worker.stop();
	}
});
