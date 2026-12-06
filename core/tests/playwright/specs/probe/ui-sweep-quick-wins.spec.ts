// The UI sweep's quick wins, driven in the real built app (encore sweeps, ui.md UI-05/06/07). Measured, not
// matched on source text: a refactor that keeps the strings and changes the behaviour fails here.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong, transportTap } from '../../world/actors';
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

/** The strip's two text boxes, as laid out. */
async function stripBoxes(page: Page) {
	return page.evaluate(() => {
		const box = (s: string) => {
			const el = document.querySelector(`.dock .strip ${s}`) as HTMLElement;
			return {
				w: el.getBoundingClientRect().width,
				scrollW: el.scrollWidth,
				chW: el.scrollWidth / (el.textContent?.length || 1)
			};
		};
		return { meta: box('.meta'), who: box('.who'), song: box('.song') };
	});
}

// The fixture tracks are named by slug, so the TITLE is lengthened in the DOM; the names are real joins.
const LONG_TITLE = 'Don’t Stop Believin’ (2024 Remaster) [Official HD Video]';

test('UI-05: a short name shows whole beside a long title, and a long name leaves the title some room', async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	try {
		// The longest name a join takes (16 UTF-16 units, D-33).
		const long = await world.openPhone('Bartholomew-Alex');
		const bo = await world.openPhone('Bo');
		await readySong(world, long, 'believin');
		await readySong(world, long, 'caroline');
		await queueReady(long, 'believin');
		await queueReady(bo, 'caroline');
		// A phone that isn't singing, on /queue: the old strip is there alone since the switch (#2007), and a singer's
		// own phone is on `/turn`.
		const cy = await world.openPhone('Cy');
		await cy.goto('/queue');
		await expect(cy.locator(SEL.npStripWho)).toHaveText(/^Bartholomew/);

		for (const width of [320, 390]) {
			await cy.setViewportSize({ width, height: 844 });
			await cy.locator(SEL.npStripTitle).evaluate((el, t) => (el.textContent = t), LONG_TITLE);
			const { meta, who, song } = await stripBoxes(cy);
			expect(who.w, `${width}px: the long name is not capped`).toBeLessThanOrEqual(meta.w * 0.6 + 1);
			expect(song.w, `${width}px: the long name took the title away`).toBeGreaterThanOrEqual(3 * song.chW);
		}

		await transportTap(long, 'skip');
		await expect(cy.locator(SEL.npStripWho)).toHaveText('Bo');
		for (const width of [320, 390]) {
			await cy.setViewportSize({ width, height: 844 });
			await cy.locator(SEL.npStripTitle).evaluate((el, t) => (el.textContent = t), LONG_TITLE);
			const { who } = await stripBoxes(cy);
			// Whole: the box is as wide as its text, so nothing is clipped.
			expect(who.w, `${width}px: "Bo" was clipped`).toBeGreaterThanOrEqual(who.scrollW - 0.5);
		}
	} finally {
		await worker.stop();
	}
});

/**
 * A TV whose every play() STARTS (so the element advances) and is reported refused 1.5 s later, as a decode refusal
 * is. LOOPED, so the 8 s fixture track cannot end mid-test and move the room on by itself.
 */
async function refusedButPlayingTv(world: World): Promise<Page> {
	const tv = await world.openTv();
	await tv.evaluate(() => {
		const orig = HTMLMediaElement.prototype.play;
		HTMLMediaElement.prototype.play = function () {
			this.loop = true;
			void orig.call(this).catch(() => {});
			return new Promise((_, reject) =>
				setTimeout(() => reject(new DOMException('no supported sources', 'NotSupportedError')), 1500)
			);
		};
	});
	return tv;
}

// UI-06/07 asserted the "This song won't play" overlay. Proposal 11 retired it: a song that really won't play moves
// the room on (probe/wont-play.spec.ts covers its copy, the next song and the lobby). What stays is the false
// positive the overlay used to raise: a refused play() over an element that IS advancing is a song that is playing.
// On the new TV: T-04 stays up with no T-06 failed band, and the room's song doesn't change.
test.describe('on the new TV', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });
	test('UI-06: a play() refused while the song still advances is not a failure — nobody is skipped', async ({
		world
	}) => {
		const worker = await startFakeWorker(world);
		try {
			const theo = await world.openPhone('Theo');
			await readySong(world, theo, 'believin');
			await readySong(world, theo, 'caroline');
			const tv = await refusedButPlayingTv(world);
			const scene = tv.locator('[data-ui="enc-tv"]');
			// Another singer's turn waits behind Theo's: Theo's phone goes to `/turn` once his song starts, so it can't add.
			await queueReady(theo, 'believin');
			await queueReady(await world.openPhone('Bo'), 'caroline');
			// A phone that isn't singing, on /queue, reads the room's song off its strip.
			const cy = await world.openPhone('Cy');
			await cy.goto('/queue');
			await expect(cy.locator(SEL.npStripTitle)).toContainText(/believin/i, { timeout: 30_000 });
			await expect(scene).toHaveAttribute('data-screen', 'T-04', { timeout: 30_000 });
			await tv.waitForTimeout(12_000); // past the watchdog's 8 s
			await expect(cy.locator(SEL.npStripTitle)).toContainText(/believin/i);
			await expect(scene).toHaveAttribute('data-screen', 'T-04');
			await expect(scene).not.toHaveAttribute('data-band', 'failed');
		} finally {
			await worker.stop();
		}
	});
});

// UI-03 (the old join's colour ring) went with that join (ENC-JOIN-090); G-01 picks with C7's slots (join-name).
