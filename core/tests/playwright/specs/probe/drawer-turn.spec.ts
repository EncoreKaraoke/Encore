// YOUR TURN ON THE QUEUE DRAWER (#1670). Theo sings; Ana is next, on Sing. Closed, a 28 px lip in Ana's colour sits on
// the now-line; at the handoff it becomes the 104 px You're up card, over the page: the dock's box and every row
// stay put. Open, now playing stays on top while Ana is next, and her card wraps the top once her song plays.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong, transportTap } from '../../world/actors';
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

const LIP = '[data-dock-turn="next"]';
const CARD = '[data-dock-turn="up"]';

async function watchShifts(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const w = window as unknown as { __shifts: number[] };
		w.__shifts = [];
		new PerformanceObserver((l) => {
			for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
				if (!e.hadRecentInput) w.__shifts.push(e.value);
		}).observe({ type: 'layout-shift', buffered: true });
	});
}
const shifts = (page: Page) => page.evaluate(() => (window as unknown as { __shifts: number[] }).__shifts.slice());

/** Where the dock's box and the page's rows are: none of it may move when the turn card comes and goes. */
const layout = (page: Page) =>
	page.evaluate((dock) => {
		const d = document.querySelector<HTMLElement>(dock)!.getBoundingClientRect();
		const rows = [...document.querySelectorAll<HTMLElement>('main li, main [role="listitem"], main .row')]
			.slice(0, 6)
			.map((r) => Math.round(r.getBoundingClientRect().top));
		return { dockTop: Math.round(d.top), dockH: Math.round(d.height), rows };
	}, SEL.dock);

async function anaIsNext(world: World, reduce: boolean) {
	const theo = await world.openPhone('Theo');
	const ana = await world.openPhone('Ana');
	await readySong(world, theo, 'believin');
	await readySong(world, theo, 'prayer');
	await queueReady(theo, 'believin');
	await expect(theo.locator(SEL.npStripTitle)).toBeAttached();
	await queueReady(ana, 'prayer');
	if (reduce) await ana.emulateMedia({ reducedMotion: 'reduce' });
	await watchShifts(ana);
	await ana.goto('/');
	await expect(ana.locator(LIP)).toBeVisible();
	return { theo, ana };
}

for (const reduce of [false, true]) {
	test(`closed drawer${reduce ? ' under Reduce Motion' : ''}: the lip becomes the card over the page, and nothing moves`, async ({
		world
	}) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world, { seconds: 120 });
		try {
			const { theo, ana } = await anaIsNext(world, reduce);
			const lip = ana.locator(LIP);
			await expect(lip).toContainText(/You.re next/);
			await expect(lip).toContainText(/prayer/i);
			const lipBox = (await lip.locator('.dt-lift').boundingBox())!;
			expect(Math.round(lipBox.height), 'the lip is 28 px').toBe(28);
			const strip = (await ana.locator(SEL.npStrip).boundingBox())!;
			expect(Math.round(lipBox.y + lipBox.height), 'the lip sits on the now-line').toBe(Math.round(strip.y));
			// The now-line under the lip still takes its own tap: the lip passes it through.
			await expect(ana.locator(SEL.npStrip).locator('a.meta')).toBeVisible();

			const before = await layout(ana);
			const shiftsBefore = (await shifts(ana)).length;
			await transportTap(theo, 'skip');
			const card = ana.locator(CARD);
			await expect(card).toBeVisible();
			await expect(card).toContainText(/You.re up/);
			await expect(card).toContainText(/prayer/i);
			const face = card.locator('.dt-face');
			const motion = await face.evaluate((el) => ({
				transition: getComputedStyle(el).transitionDuration,
				animations: el.getAnimations({ subtree: true }).length
			}));
			if (reduce) {
				// Instant: no transition and no animation, so the first frame is the whole card.
				expect(parseFloat(motion.transition), 'a transition under Reduce Motion').toBe(0);
				expect(motion.animations, 'an animation under Reduce Motion').toBe(0);
			} else {
				expect(parseFloat(motion.transition), 'the handoff takes 400 ms').toBeCloseTo(0.4, 2);
			}
			// The card, 104 px, from the now-line's bottom edge up.
			const cardBox = (await face.boundingBox())!;
			expect(Math.round(cardBox.height)).toBe(104);
			expect(Math.round(cardBox.y + cardBox.height)).toBe(Math.round(strip.y + strip.height));
			await expect.poll(() => face.evaluate((el) => getComputedStyle(el).clipPath)).toMatch(/^inset\(0px round/);
			await ana.waitForTimeout(600);
			const after = await layout(ana);
			expect(after, 'the dock box or a row moved at the handoff').toEqual(before);
			expect((await shifts(ana)).slice(shiftsBefore), 'layout shifts at the handoff').toEqual([]);

			// The card's own keys drive your song.
			await card.getByRole('button', { name: 'Pause' }).click();
			await expect(card.getByRole('button', { name: 'Play' })).toBeVisible();
		} finally {
			await worker.stop();
		}
	});
}

test('open drawer: now playing on top while you are next; on your song your card wraps the top; Esc and focus as before', async ({
	world
}) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const { theo, ana } = await anaIsNext(world, false);
		// The lip opens the Queue too.
		await ana.locator(LIP).locator('.dt-lift').click();
		const sheet = ana.locator('#queue-sheet');
		await expect(sheet).toBeVisible();
		await expect(ana.locator(LIP)).toHaveCount(0);
		const head = sheet.locator('.head');
		const deck = sheet.locator('.deck');
		await expect(head).toContainText(/believin/i);
		await expect(deck).toContainText(/You.re next/);
		// Measured once the sheet has risen: mid-rise, two reads a few ms apart see it in two places.
		await sheet.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
		const clock = (await head.locator('.clock').boundingBox())!;
		const db = (await deck.boundingBox())!;
		expect(db.y, 'your You’re next card sits below now playing').toBeGreaterThanOrEqual(clock.y + clock.height);

		await transportTap(theo, 'skip');
		await expect(deck).toContainText(/You.re up/);
		await expect(head).toHaveCount(0);
		await expect(sheet).toHaveClass(/\bwrap\b/);
		await expect.poll(async () => Math.round((await deck.boundingBox())!.width)).toBe(390);

		// Focus stays in the sheet; Esc closes it and hands focus back to the now-line; the card comes back.
		await ana.keyboard.press('Tab');
		expect(await ana.evaluate(() => !!document.activeElement?.closest('#queue-sheet'))).toBe(true);
		await ana.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await expect(ana.locator('.dock .meta')).toBeFocused();
		await expect(ana.locator(CARD)).toBeVisible();
	} finally {
		await worker.stop();
	}
});
