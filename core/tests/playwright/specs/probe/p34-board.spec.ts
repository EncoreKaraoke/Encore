// P34 PR 5: the Up next board (T-13 on the new TV). The host sets a copy to Up next, and mid-song it shows who is
// singing, the next turns and the QR with the room code, and never the stage; the TV itself always shows everything,
// and a copy made the TV between songs switches to everything. `SHOT_DIR=<dir>` writes the frames.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { soundOn } from '../../world/tv-room';
import { readySong, queueReady } from '../../world/actors';
import { screenAct, screenRows } from '../../world/screens';
import type { Browser, Page } from '@playwright/test';
import type { World } from '../../world/fixtures';
import { t } from '$lib/copy/en-tv';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

async function openScreen(browser: Browser, world: World, real = false, w = 1920, h = 1080): Promise<Page> {
	const ctx = await browser.newContext({ viewport: { width: w, height: h }, baseURL: world.baseURL });
	if (real) await ctx.addCookies([world.tvCookie]);
	const page = await ctx.newPage();
	// Sound already pressed for (world/tv-room.ts), so T-07 never stands in for the screen under test.
	await page.addInitScript(soundOn);
	await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
	await expect(page.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	return page;
}
const STAGE = '[data-screen="T-04"]';
const BOARD = '[data-screen="T-13"] .board';
const shot = async (page: Page, name: string) => {
	if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
};
const rows = screenRows;

test('Up next: the host sets it, and the copy shows who sings, the next turns and the QR, never the words', async ({
	browser,
	world
}) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const tv = await openScreen(browser, world, true);
		const copy = await openScreen(browser, world);
		const phoneCopy = await openScreen(browser, world, false, 390, 844);
		const ana = await world.openPhone('Ana');
		const theo = await world.openPhone('Theo');
		const bo = await world.openPhone('Bo');
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		await readySong(world, ana, 'caroline');
		await readySong(world, theo, 'bohemian');
		await readySong(world, bo, 'believin');
		await queueReady(ana, 'caroline');
		await expect(copy.locator(STAGE)).toBeVisible({ timeout: 30_000 });
		// With nobody after Ana, the board says so in one line.
		const early = (await rows(host)).find((r) => !r.isTv && r.name === 'Screen 3')!;
		await screenAct(host, 'show', early.id, { shows: 'board' });
		await expect(phoneCopy.locator(`${BOARD} [data-card="up-next"]`)).toContainText(t.tv.t13.nobodyYet, {
			timeout: 5_000
		});
		await expect(phoneCopy.locator(`${BOARD} [data-line-row]`)).toHaveCount(0);
		await shot(phoneCopy, 'board-390-nobody-next');
		await queueReady(theo, 'bohemian');
		await queueReady(bo, 'believin');
		const next = phoneCopy.locator(`${BOARD} [data-line-row]`);
		await expect(next).toHaveCount(2, { timeout: 10_000 });
		await expect(next.nth(0)).toContainText('Theo');
		await expect(next.nth(1)).toContainText('Bo');

		// The host's control has three choices on each copy.
		await host.goto('/settings/screens');
		const all = await rows(host);
		const copyRow = all.find((r) => !r.isTv && r.name === 'Screen 2')!;
		const phoneRow = all.find((r) => !r.isTv && r.name === 'Screen 3')!;
		const picker = host.getByRole('radiogroup', { name: `What ${copyRow.name} shows` });
		await expect(picker.getByRole('radio')).toHaveText(['Everything', 'Words only', 'Up next']);
		await picker.getByRole('radio', { name: 'Up next' }).click();

		// The board, and none of the stage.
		const board = copy.locator(BOARD);
		await expect(board).toBeVisible();
		await expect(copy.locator(STAGE)).toHaveCount(0);
		await expect(board.locator('[data-card="now"]')).toContainText('Ana');
		await expect(board.locator('[data-card="now"] .title')).not.toBeEmpty();
		const rowsOn = board.locator('[data-line-row]');
		await expect(rowsOn).toHaveCount(2);
		await expect(rowsOn.nth(0)).toContainText('Theo');
		await expect(rowsOn.nth(1)).toContainText('Bo');
		await expect(board.locator('svg.qr')).toBeVisible();
		await expect(board.locator('[data-tv-code]')).toHaveAttribute('data-tv-code', world.code);
		await expect(picker.getByRole('radio', { name: 'Up next' })).toHaveAttribute('aria-checked', 'true');
		// The TV is untouched.
		await expect(tv.locator(STAGE)).toBeVisible();
		await expect(tv.locator(BOARD)).toHaveCount(0);
		await shot(copy, 'board-1920');
		await shot(phoneCopy, 'board-390');
		// The page's poll shows the change it did not make.
		await expect(
			host.getByRole('radiogroup', { name: `What ${phoneRow.name} shows` }).getByRole('radio', { name: 'Up next' })
		).toHaveAttribute('aria-checked', 'true', { timeout: 5_000 });
		await host.setViewportSize({ width: 390, height: 844 });
		await shot(host, 'screens-board-390');
		await host.setViewportSize({ width: 320, height: 568 });
		await shot(host, 'screens-board-320');
		// At 320 every choice is a 44 px tap whose label keeps one line inside the control (in a Spotlight, too narrow
		// for three across, they stack).
		const fit = await picker.evaluate(async (g) => {
			// The rects include transforms: wait out the Spotlight's scale-in first, or a slow box reads 44 × 0.98 (#2208).
			const settling = document.getAnimations().filter((a) => {
				const t = (a.effect as KeyframeEffect | null)?.target;
				return t && (t.contains(g) || g.contains(t)) && a.effect!.getTiming().iterations !== Infinity;
			});
			const settled = Promise.allSettled(settling.map((a) => a.finished)).then(() => true);
			const capped = new Promise<false>((r) => setTimeout(() => r(false), 15_000));
			if (!(await Promise.race([settled, capped]))) {
				const names = settling.filter((a) => a.playState === 'running').map((a) => (a as CSSAnimation).animationName);
				throw new Error(`the picker's animations still run after 15 s: ${names.join(', ')}`);
			}
			const bs = [...g.querySelectorAll('button')];
			const box = g.getBoundingClientRect();
			return {
				tops: new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top))).size,
				minH: Math.min(...bs.map((b) => b.getBoundingClientRect().height)),
				labelLines: Math.max(...bs.map((b) => b.querySelector('span')!.getClientRects().length)),
				inside: bs.every((b) => b.getBoundingClientRect().right <= box.right + 0.5)
			};
		});
		console.log(`P34BOARD 320 picker rows: ${fit.tops}`);
		expect({ labelLines: fit.labelLines, inside: fit.inside }).toEqual({ labelLines: 1, inside: true });
		expect(fit.minH).toBeGreaterThanOrEqual(44);

		// The TV refuses it.
		const tvId = all.find((r) => r.isTv)!.id;
		const onTv = await screenAct(host, 'show', tvId, { shows: 'board' });
		expect(onTv.status()).toBe(409);

		// Nobody takes the seat mid-song (the next test makes a board the TV between songs).
		expect((await screenAct(host, 'make-tv', copyRow.id)).status()).toBe(409);
	} finally {
		await worker.stop();
	}
});

test('a board made the TV shows everything', async ({ browser, world }) => {
	const tv = await openScreen(browser, world, true);
	const copy = await openScreen(browser, world);
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	const copyRow = (await rows(host)).find((r) => !r.isTv && r.canBeTv)!;
	expect((await screenAct(host, 'show', copyRow.id, { shows: 'board' })).ok()).toBe(true);
	await expect(copy.locator(BOARD)).toBeVisible({ timeout: 5_000 });

	expect((await screenAct(host, 'make-tv', copyRow.id)).ok()).toBe(true);
	await expect(copy.locator(BOARD)).toHaveCount(0, { timeout: 5_000 });
	await expect(copy.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-screen', /^T-0[12]$/);
	await expect.poll(async () => (await rows(host)).find((r) => r.id === copyRow.id)?.show).toBe('all');
	await expect.poll(async () => (await rows(host)).find((r) => r.id === copyRow.id)?.isTv).toBe(true);
	await tv.context().close();
});
