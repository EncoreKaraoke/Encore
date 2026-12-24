// The UI sweep's quick wins, driven in the real built app (encore sweeps, ui.md UI-05/06/07). Measured, not
// matched on source text: a refactor that keeps the strings and changes the behaviour fails here.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong, transportTap } from '../../world/actors';
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

/**
 * A Now bar part (G-18, C-NOW-01: one line, then cut) rewritten in the DOM with `text`, and whether its first `n`
 * characters show inside the part's own box, which clips to its first line.
 */
async function shows(page: Page, q: string, text: string, n: number) {
	return page.evaluate(
		({ q, text, n }) => {
			const el = document.querySelector(q) as HTMLElement;
			el.textContent = text;
			const box = el.getBoundingClientRect();
			const r = document.createRange();
			r.setStart(el.firstChild!, 0);
			r.setEnd(el.firstChild!, n);
			return [...r.getClientRects()].every((c) => c.right <= box.right + 0.5 && c.bottom <= box.bottom + 0.5);
		},
		{ q, text, n }
	);
}

// The fixture tracks are named by slug, so the TITLE is lengthened in the DOM; the names are real joins.
const LONG_TITLE = 'Don’t Stop Believin’ (2024 Remaster) [Official HD Video]';

// UI-05 on the Now bar. NG-037: the title has line 1 to itself and the singer leads line 2, so neither takes the
// other's room any more.
test('UI-05: a long title keeps its start on line 1, and a short name shows whole on line 2', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		// The longest name a join takes (16 UTF-16 units, D-33).
		const long = await world.openPhone('Bartholomew-Alex');
		const bo = await world.openPhone('Bo');
		await readySong(world, long, 'believin');
		await readySong(world, long, 'caroline');
		await queueReady(long, 'believin');
		await queueReady(bo, 'caroline');
		// A phone that isn't singing, home on Discover: the Now bar names the song (a singer's own phone is on `/turn`).
		const cy = await world.openPhone('Cy');
		await expect(cy.locator(SEL.npStripWho)).toHaveText(/^Bartholomew-Alex\s· /);

		for (const width of [320, 390]) {
			await cy.setViewportSize({ width, height: 844 });
			expect(await shows(cy, SEL.npStripTitle, LONG_TITLE, 3), `${width}px: the title's start is cut`).toBe(true);
		}
		// `shows` replaced the line's text node, which the page no longer updates: a fresh one for the next singer.
		await cy.reload();

		await transportTap(long, 'skip');
		await expect(cy.locator(SEL.npStripWho)).toHaveText(/^Bo\s· /);
		for (const width of [320, 390]) {
			await cy.setViewportSize({ width, height: 844 });
			expect(await shows(cy, SEL.npStripWho, 'Bo · ', 2), `${width}px: "Bo" was clipped`).toBe(true);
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
	test('UI-06: a play() refused while the song still advances is not a failure — nobody is skipped', async ({
		world
	}) => {
		const worker = await startFakeWorker(world);
		try {
			const theo = await world.openPhone('Theo');
			await readySong(world, theo, 'believin');
			await readySong(world, theo, 'caroline');
			const tv = await refusedButPlayingTv(world);
			const scene = tv.locator('main.scene');
			// Another singer's turn waits behind Theo's: Theo's phone goes to `/turn` once his song starts, so it can't add.
			await queueReady(theo, 'believin');
			await queueReady(await world.openPhone('Bo'), 'caroline');
			// A phone that isn't singing, on Discover, reads the room's song off its Now bar (G-18).
			const cy = await world.openPhone('Cy');
			await cy.goto('/');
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
