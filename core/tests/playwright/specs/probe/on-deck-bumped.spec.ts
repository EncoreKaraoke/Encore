// ON DECK NEVER MOVES WITHOUT A WORD (proposal 14, part 3), in a real room on the new screens: a TV and three phones.
// Maya is singing. Ana queued `prayer` first, but no worker is connected, so it is still being made and Theo's ready
// `believin` is On deck (G-23 on `/turn`). Theo sets -1. Then a worker connects and finishes Ana's song: it was ahead
// of him, so it goes first. His phone says "Ana goes first, then you" on whatever tab it is on, once; his -1 is still
// there when On deck comes back to him, and his phone still buzzes You're up when his turn starts (buzz.svelte.ts).
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong, transportTap } from '../../world/actors';
import { UP_BUZZ } from '$lib/client/turn/buzz';
import type { Page } from '@playwright/test';

const SECS = 60;
const DECK = '[data-turn-screen="deck"]';
const TOAST = '[data-sonner-toast]';
const MINUS_ONE = /[−-]1\b/;
test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }] });

/** Every vibrate pattern the page asks for, kept in sessionStorage so it survives Theo's navigations. The stub is an
 *  init script: buzz.svelte.ts binds `navigator.vibrate` when it loads. */
async function recordBuzzes(page: Page): Promise<() => Promise<string[]>> {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'vibrate', {
			configurable: true,
			value: (p: number | number[]) => {
				const log = JSON.parse(sessionStorage.getItem('__buzz') ?? '[]') as string[];
				sessionStorage.setItem('__buzz', JSON.stringify([...log, JSON.stringify(p)]));
				return true;
			}
		});
	});
	return () => page.evaluate(() => JSON.parse(sessionStorage.getItem('__buzz') ?? '[]') as string[]);
}

test('a song ahead finishing being made takes On deck, and Theo is told once, on any tab, with his key and buzz kept', async ({
	world
}, testInfo) => {
	test.setTimeout(7 * 60_000);
	const shoot = (step: string, pages: Record<string, Page>) =>
		Promise.all(Object.entries(pages).map(([n, p]) => p.screenshot({ path: testInfo.outputPath(`${step}-${n}.png`) })));
	let worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		const buzzes = await recordBuzzes(theo);
		for (const q of ['caroline', 'believin']) await readySong(world, maya, q);
		const tv = await world.openTv();
		await queueReady(maya, 'caroline');
		await expect(tv.locator(SEL.stateNext)).toBeHidden({ timeout: 30_000 });
		// No worker from here, so Ana's song stays in the making, ahead of Theo's in the rotation.
		await worker.stop();
		await queueReady(ana, 'prayer');
		await queueReady(theo, 'believin');

		// The new line counts Ana's song in the making: she holds 1st, Theo is 2nd (G-22). The old TV's Up next, which
		// skips a song in the making, is Theo's, and so is the next song the room can start.
		await theo.goto('/turn');
		await expect(theo.locator('[data-turn-screen="waiting"]')).toContainText('2nd', { timeout: 10_000 });
		await expect(tv.locator('.upnext')).toContainText('Theo');
		// Theo goes to Songs on the smallest phone: the line must reach him there, clear of the Now bar (IN-04).
		await theo.setViewportSize({ width: 320, height: 568 });
		await theo.goto('/');
		await expect(theo.locator(TOAST)).toHaveCount(0);
		await shoot('before', { tv, maya, theo, ana });
		// Count every time the line is SAID: sonner updates a toast in place by id, so a count of nodes cannot.
		await theo.evaluate(() => {
			const w = window as unknown as { __bumps: string[] };
			w.__bumps = [];
			let last = '';
			new MutationObserver(() => {
				const t = [...document.querySelectorAll('[data-sonner-toast]')].map((e) => e.textContent ?? '').join('|');
				if (t.includes('goes first') && t !== last) w.__bumps.push(t);
				last = t;
			}).observe(document.body, { subtree: true, childList: true, characterData: true });
		});

		worker = await startFakeWorker(world, { seconds: SECS });
		// Ana's song is made, and it was ahead: the room moves On deck to her (fair).
		await expect(tv.locator('.upnext')).toContainText('Ana', { timeout: 90_000 });
		const toast = theo.locator(TOAST, { hasText: 'goes first' });
		await expect(toast).toHaveText(/Ana goes first, then you/);
		await shoot('bumped', { tv, maya, theo, ana });
		// The overlap meter: the toast's box against the Now bar's, in px of shared area.
		const overlap = await theo.evaluate(() => {
			const t = [...document.querySelectorAll('[data-sonner-toast]')].find((e) =>
				e.textContent?.includes('goes first')
			);
			const a = t?.getBoundingClientRect() ?? null;
			const b = document.querySelector('[data-region="nowbar"]')?.getBoundingClientRect() ?? null;
			const area =
				!a || !b
					? 0
					: Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
						Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
			return { toast: a?.toJSON(), nowbar: area };
		});
		testInfo.annotations.push({ type: 'overlap', description: JSON.stringify(overlap) });
		expect(overlap.toast, 'the toast is on screen').toBeTruthy();
		expect(overlap.nowbar).toBe(0);
		// Nobody else is told anything.
		for (const p of [maya, ana]) await expect(p.locator(TOAST, { hasText: 'goes first' })).toHaveCount(0);
		// Once: the next room updates do not say it again.
		await theo.waitForTimeout(5_000);
		expect(await theo.evaluate(() => (window as unknown as { __bumps: string[] }).__bumps.length)).toBe(1);

		// Ana's turn: Theo is On deck (G-23) and sets -1 there.
		await transportTap(maya, 'skip');
		await theo.setViewportSize({ width: 390, height: 844 });
		await theo.goto('/turn');
		const deck = theo.locator(DECK);
		await expect(deck).toBeVisible({ timeout: 20_000 });
		const key = deck.getByRole('group', { name: 'Key' });
		await key.getByRole('button', { name: 'Key down' }).click();
		await expect(key).toContainText(MINUS_ONE);
		await expect(theo.locator(TOAST, { hasText: 'goes first' })).toHaveCount(0, { timeout: 10_000 });
		await shoot('after', { tv, maya, theo, ana });
		// Ana's song ends and Theo's starts: his phone buzzes You're up once, and his -1 came with him.
		const up = JSON.stringify(UP_BUZZ);
		await expect
			.poll(async () => (await buzzes()).filter((p) => p === up).length, { timeout: (SECS + 30) * 1000 })
			.toBe(1);
		// You're up passes in seconds, so read the key where his turn lands: Singing's Key and guide (G-26).
		await expect(theo.locator('[data-turn-screen="singing"]')).toBeVisible({ timeout: 30_000 });
		await theo.getByRole('button', { name: 'Key and guide' }).click();
		await expect(theo.getByRole('dialog').getByRole('group', { name: 'Key' })).toContainText(MINUS_ONE);
		testInfo.annotations.push({ type: 'buzzes', description: JSON.stringify(await buzzes()) });
	} finally {
		await worker.stop().catch(() => {});
	}
});
