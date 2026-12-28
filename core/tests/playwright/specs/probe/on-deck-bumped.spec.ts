// ON DECK NEVER MOVES WITHOUT A WORD (proposal 14, part 3), in a real room on the new screens: a TV and three phones.
// Maya is singing. Ana queued a song with no worker connected: it is being made and holds its place, so Theo's ready
// `believin` waits 2nd (G-22), and nothing is said (#3150). Ana's song then fails, so Theo is On deck (G-23); Ana picks
// another, ready song, and her turn takes On deck back. His phone says "Ana goes first, then you" on whatever tab it is
// on, once; his -1 set On deck is still there at his turn, and his phone buzzes You're up then (buzz.svelte.ts).
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, queueReady, readySong, transportTap } from '../../world/actors';
import { UP_BUZZ } from '$lib/client/turn/buzz';
import { UP_AFTER_SEC } from '$lib/client/now/now-turn';
import { en } from '$lib/copy/en';
import type { Page } from '@playwright/test';

const SECS = 90;
const DECK = '[data-turn-screen="deck"]';
const TOAST = '[data-sonner-toast]';
const BUMP = 'goes first';
const MINUS_ONE = /[−-]1\b/;
test.use({
	demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }]
});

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

/** A YouTube hit, as p21 sings one: none is in the made library, so the song is made after it is queued. */
async function singUnmade(phone: Page, query: string, names: RegExp): Promise<void> {
	await openBrowseFromHome(phone);
	await phone.locator(SEL.search).fill(query);
	await phone
		.locator(SEL.songRow)
		.filter({ hasText: names })
		.filter({ has: phone.locator(SEL.singAction) })
		.first()
		.locator(SEL.singAction)
		.press('Enter');
}

/** Every distinct toast text that says the line, counted in the page: sonner updates a toast in place by id. */
const countBumps = (p: Page) =>
	p.evaluate((bump) => {
		const w = window as unknown as { __bumps: string[] };
		w.__bumps = [];
		let last = '';
		new MutationObserver(() => {
			const t = [...document.querySelectorAll('[data-sonner-toast]')].map((e) => e.textContent ?? '').join('|');
			if (t.includes(bump) && t !== last) w.__bumps.push(t);
			last = t;
		}).observe(document.body, { subtree: true, childList: true, characterData: true });
	}, BUMP);
const bumps = (p: Page) => p.evaluate(() => (window as unknown as { __bumps: string[] }).__bumps);

test('a failed song ahead picked again takes On deck, and Theo is told once, on any tab, with his key and buzz kept', async ({
	world
}, testInfo) => {
	test.setTimeout(8 * 60_000);
	const shoot = (step: string, pages: Record<string, Page>) =>
		Promise.all(Object.entries(pages).map(([n, p]) => p.screenshot({ path: testInfo.outputPath(`${step}-${n}.png`) })));
	let worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const ana = await world.openPhone('Ana');
		const buzzes = await recordBuzzes(theo);
		// Three made songs, so Discover shows the Ready shelf that Pick another swaps from (G-21).
		await readySong(world, maya, 'caroline');
		await readySong(world, maya, 'believin');
		const prayer = await readySong(world, maya, 'prayer');
		const tv = await world.openTv();
		await queueReady(maya, 'caroline');
		// Maya's song is on the new TV's stage (T-04), past its intro.
		await expect(tv.locator('main.scene[data-screen="T-04"]')).toBeVisible({ timeout: 30_000 });
		await worker.stop();

		// No worker: Ana's song is being made and holds 1st; Theo is 2nd, and the line says nothing to him (#3150).
		await singUnmade(ana, 'bohemian rhapsody', /bohemian/i);
		await queueReady(theo, 'believin');
		await theo.goto('/turn');
		await expect(theo.locator('[data-turn-screen="waiting"]')).toContainText('2nd', { timeout: 10_000 });
		// Theo goes to Songs on the smallest phone: the line must reach him there, clear of the Now bar (IN-04).
		await theo.setViewportSize({ width: 320, height: 568 });
		await theo.goto('/');
		await countBumps(theo);

		// A worker that fails it: Ana's turn waits for a new pick (D-11), so Theo is On deck. Still not a word.
		worker = await startFakeWorker(world, {
			fail: 'stems',
			slowMs: 150,
			capabilities: ['fetch:ytdlp', 'stems', 'align']
		});
		await ana.goto('/line');
		const fix = ana.locator('[data-region="row-fix"]');
		await expect(fix).toBeVisible({ timeout: 60_000 });
		await shoot('before', { tv, maya, theo, ana });
		expect(await bumps(theo), 'nothing is said while On deck comes to Theo').toEqual([]);

		// Ana picks a made song for the same turn: it is ahead of Theo's and ready, so it takes On deck back (fair).
		await fix.getByRole('button', { name: en.line.minePick }).click();
		await ana.waitForURL((u) => u.pathname === '/');
		await expect(ana.locator('[data-region="swap-plate"]')).toContainText(/bohemian/i);
		await ana
			.getByRole('button', { name: new RegExp(`^Add ${prayer}`) })
			.first()
			.click();
		const toast = theo.locator(TOAST, { hasText: BUMP });
		await expect(toast).toHaveText(/Ana goes first, then you/, { timeout: 20_000 });
		await shoot('bumped', { tv, maya, theo, ana });
		// The overlap meter: the toast's box against the Now bar's, in px of shared area.
		const overlap = await theo.evaluate((bump) => {
			const t = [...document.querySelectorAll('[data-sonner-toast]')].find((e) => e.textContent?.includes(bump));
			const a = t?.getBoundingClientRect() ?? null;
			const b = document.querySelector('[data-region="nowbar"]')?.getBoundingClientRect() ?? null;
			const area =
				!a || !b
					? 0
					: Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
						Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
			return { toast: a?.toJSON(), nowbar: area };
		}, BUMP);
		testInfo.annotations.push({ type: 'overlap', description: JSON.stringify(overlap) });
		expect(overlap.toast, 'the toast is on screen').toBeTruthy();
		expect(overlap.nowbar).toBe(0);
		// Nobody else is told anything: Ana moved the line herself.
		for (const p of [maya, ana]) await expect(p.locator(TOAST, { hasText: BUMP })).toHaveCount(0);
		// Once: the next room updates do not say it again.
		await theo.waitForTimeout(5_000);
		expect((await bumps(theo)).length).toBe(1);

		// Ana's turn: Theo is On deck (G-23) and sets -1 there.
		await transportTap(maya, 'skip');
		await theo.setViewportSize({ width: 390, height: 844 });
		await theo.goto('/turn');
		const deck = theo.locator(DECK);
		await expect(deck).toBeVisible({ timeout: 20_000 });
		const key = deck.getByRole('group', { name: 'Key' });
		await key.getByRole('button', { name: 'Key down' }).click();
		await expect(key).toContainText(MINUS_ONE);
		await expect(theo.locator(TOAST, { hasText: BUMP })).toHaveCount(0, { timeout: 10_000 });
		await shoot('after', { tv, maya, theo, ana });
		// Ana's song nears its end and Theo's turn is told up after it: his phone buzzes You're up once, UP_AFTER_SEC
		// before Ana's song ends (#5906), and his -1 came with him.
		const up = JSON.stringify(UP_BUZZ);
		await expect
			.poll(async () => (await buzzes()).filter((p) => p === up).length, { timeout: (SECS + 30) * 1000 })
			.toBe(1);
		// Read the key where his turn lands: Singing's Key and guide (G-26). That is the rest of Ana's song after the
		// buzz, then his intro, so UP_AFTER_SEC more than the 30 s it had.
		await expect(theo.locator('[data-turn-screen="singing"]')).toBeVisible({ timeout: (UP_AFTER_SEC + 30) * 1000 });
		await theo.getByRole('button', { name: 'Key and guide' }).click();
		await expect(theo.getByRole('dialog').getByRole('group', { name: 'Key' })).toContainText(MINUS_ONE);
		testInfo.annotations.push({ type: 'buzzes', description: JSON.stringify(await buzzes()) });
	} finally {
		await worker.stop().catch(() => {});
	}
});
