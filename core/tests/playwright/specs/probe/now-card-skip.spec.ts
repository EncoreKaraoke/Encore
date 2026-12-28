// Feature 04 on the new screens (#2966's regression): the drawer card's Skip takes one song per tap. Maya is singing,
// Theo is next, Ana after him. A double tap on Ana's card must skip Maya alone: the second tap, made after her card
// has redrawn to Theo's song, still names Maya's (the settle window, `$lib/transport-target`), so the server refuses
// it as stale. And a skip that is refused as stale but lands on your own new turn says nothing (IN-02).
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong, UP_BANNER } from '../../world/actors';
import { serverPlayback } from './audio-probe-support';
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { staleNotice } from '$lib/phrasing/stale-phrasing';

/** The old dock's line for a skip that named the song before (#3125's review): what to do, not "Nothing changed". */
const TAP_AGAIN = staleNotice('skip', { ownTurn: false, idle: false })!;

/** Records every toast that ever shows on `page`, so one that comes and goes is caught too. */
const recordToasts = (page: Page) =>
	page.evaluate(() => {
		const w = window as unknown as { toasts: string[] };
		w.toasts = [];
		new MutationObserver(() => {
			for (const n of document.querySelectorAll('[data-sonner-toast]')) w.toasts.push(n.textContent ?? '');
		}).observe(document.body, { subtree: true, childList: true });
	});
const toastsOn = (page: Page) => page.evaluate(() => (window as unknown as { toasts: string[] }).toasts);

const onStage = (world: World) => serverPlayback(world.baseURL).then(({ state }) => state.currentEntryId);
const card = (page: Page) => page.locator('[data-now-card]');
const skip = (page: Page) => card(page).getByRole('button', { name: en.host.control.skip.label, exact: true });

/** Maya on stage with caroline, Theo's believin next, Ana's prayer after. */
async function room(world: World): Promise<{ maya: Page; theo: Page; ana: Page }> {
	const maya = await world.openPhone('Maya');
	const theo = await world.openPhone('Theo');
	const ana = await world.openPhone('Ana');
	for (const q of ['caroline', 'believin', 'prayer']) await readySong(world, maya, q);
	await world.openTv();
	await queueReady(maya, 'caroline');
	await queueReady(theo, 'believin');
	await queueReady(ana, 'prayer');
	await expect.poll(() => onStage(world), { timeout: 30_000 }).not.toBeNull();
	return { maya, theo, ana };
}

test("a double tap on the card's Skip takes Maya's song only; Theo's turn survives the second tap", async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	try {
		const { theo, ana } = await room(world);
		const mayas = await onStage(world);
		await ana.goto('/now');
		await expect(card(ana)).toContainText(/caroline/i, { timeout: 15_000 });
		await recordToasts(ana);

		await skip(ana).click();
		const t0 = Date.now();
		// The second tap comes AFTER the card shows Theo's song: the case a tap-time turn id got wrong.
		await expect(card(ana)).toContainText(/believin/i, { timeout: 2_000 });
		const wait = 60 - (Date.now() - t0);
		if (wait > 0) await ana.waitForTimeout(wait);
		await skip(ana).click();
		expect(Date.now() - t0, 'a human double tap, not seconds apart').toBeLessThan(1_000);

		// Past both round trips, Theo is still on stage: his phone was told his turn (the You're up banner), and Ana's
		// own song (the one a second skip would start) never came, so her phone shows no banner and stays on the card.
		await expect.poll(() => onStage(world)).not.toBe(mayas);
		await ana.waitForTimeout(1_000);
		await expect(theo.locator(UP_BANNER)).toBeVisible({ timeout: 2_000 });
		await expect(ana.locator(UP_BANNER)).toHaveCount(0);
		expect(new URL(ana.url()).pathname).toBe('/now');
		// AT-SH-05: the banner goes by itself within 5 s, and the phone stays where it was.
		await expect(theo.locator(UP_BANNER)).toBeHidden({ timeout: 6_000 });
		expect(new URL(theo.url()).pathname).not.toBe('/turn');
		await expect(card(ana)).toContainText(/believin/i);
		// Her dropped second tap says so in the old dock's words, which tell her to tap again for Theo's song.
		const told = await toastsOn(ana);
		expect(told.some((s) => s.includes(TAP_AGAIN))).toBe(true);
		expect(told.filter((s) => s.includes(en.errors.stale))).toEqual([]);
	} finally {
		await worker.stop();
	}
});

test('a stale skip that lands on your own turn says nothing (IN-02)', async ({ world }) => {
	const worker = await startFakeWorker(world);
	try {
		const { theo, ana } = await room(world);
		const mayas = await onStage(world);
		// Theo's socket is held, so his card still shows Maya's song and his tap names it whatever the timing.
		let hold = false;
		const held: (string | Buffer)[] = [];
		let toTheo: ((m: string | Buffer) => void) | null = null;
		await theo.routeWebSocket(/\/ws/, (ws) => {
			const server = ws.connectToServer();
			toTheo = (m) => ws.send(m);
			server.onMessage((m) => (hold ? held.push(m) : ws.send(m)));
			ws.onMessage((m) => server.send(m));
		});
		await theo.goto('/now');
		await expect(card(theo)).toContainText(/caroline/i, { timeout: 15_000 });
		await recordToasts(theo);

		hold = true;
		await ana.goto('/now');
		await expect(card(ana)).toContainText(/caroline/i, { timeout: 15_000 });
		await skip(ana).click();
		await expect.poll(() => onStage(world)).not.toBe(mayas);
		const theos = await onStage(world);
		await skip(theo).click();
		await theo.waitForTimeout(300);
		hold = false;
		for (const m of held.splice(0)) toTheo!(m);

		await theo.waitForTimeout(1_500);
		const toasts = await toastsOn(theo);
		expect(toasts.filter((s) => s.includes(en.errors.stale) || s.includes(TAP_AGAIN))).toEqual([]);
		// His own dropped tap took nothing: his turn is on stage.
		expect(await onStage(world)).toBe(theos);
	} finally {
		await worker.stop();
	}
});
