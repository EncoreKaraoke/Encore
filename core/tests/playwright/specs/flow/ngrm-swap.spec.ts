// ENC-NGRM-003 on a real build: Swap from your song's ⋯ puts the Room tab in swap mode as one slim line in the hero
// ("Pick a song for <title>" and Cancel), and a shelf song's ＋ then takes your song's place (AT-RM-06). A drift
// baseline of the hero at 390 and 360. The turn swap's line is failed.spec.ts's.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';

const LINE = '[data-region="line"]';
const SWAP = '[data-region="swap-plate"]';
const HERO = '[data-region="room-hero"]';
type Cmd = { op: { op: string; turnId?: string; songId?: string } };

/** Zed sings, Yan is next, then Sam's prayer; Sam's caroline waits for the next round. Believin is ready and nobody's. */
async function room(
	world: World
): Promise<{ worker: FakeWorker; sam: Page; cmds: Cmd[]; titles: Record<string, string> }> {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	const titles: Record<string, string> = {};
	for (const q of ['caroline', 'prayer', 'bohemian', 'believin']) titles[q] = await readySong(world, sam, q);
	await queueReady(await world.openPhone('Zed'), 'caroline');
	await queueReady(await world.openPhone('Yan'), 'bohemian');
	await queueReady(sam, 'prayer');
	await queueReady(sam, 'caroline');
	const cmds: Cmd[] = [];
	sam.on('websocket', (ws) => {
		if (!ws.url().includes('role=phone')) return;
		ws.on('framesent', (f) => {
			try {
				const m = JSON.parse(String(f.payload)) as { t?: string };
				if (m.t === 'cmd') cmds.push(m as never);
			} catch {
				// not JSON
			}
		});
	});
	await sam.setViewportSize({ width: 390, height: 844 });
	return { worker, sam, cmds, titles };
}

const rows = (page: Page) => page.locator(`${LINE} [data-line-row]`);
const mine = (page: Page) => page.locator(LINE).getByRole('button', { name: /^Mine(?: · | \(?)2\)?$/ });

/** The line from the Room tab's mini-player, Mine, then Swap on your next song: the Room tab in swap mode. */
async function startSwap(page: Page): Promise<string> {
	await page.goto('/');
	await page.locator('[data-region="nowbar"] .open').click();
	await mine(page).click();
	await expect(rows(page)).toHaveCount(2);
	const title = (await rows(page).nth(0).locator('b').innerText()).trim();
	await rows(page).nth(0).locator('button.more').click();
	await page.getByRole('menuitem', { name: en.line.menuSwap }).click();
	await expect(page.locator(SWAP)).toBeVisible();
	return title;
}

test('AT-RM-06: Swap puts one slim line in the hero; a shelf song’s ＋ takes your song’s place in the line', async ({
	world
}) => {
	test.setTimeout(240_000);
	const { worker, sam, cmds, titles } = await room(world);
	const title = await startSwap(sam);
	const line = sam.locator(`${HERO} ${SWAP}`);
	await expect(line).toHaveText(`${en.discover.swapLineLead}${title}${en.state.cancel}`);
	// The line says it, so no toast repeats it.
	await expect(sam.getByText(en.toast.mineSwapPick)).toHaveCount(0);
	// The old plate is the canvas's only.
	await expect(sam.locator('[data-region="discover-plates"] [data-region="swap-plate"]')).toHaveCount(0);
	await sam
		.locator('[data-shelf="ready-tonight"] [data-song-card="tile"]', { hasText: titles.believin! })
		.getByRole('button', { name: /^Add / })
		.click();
	await expect.poll(() => cmds.filter((c) => c.op.op === 'line.swap').length).toBe(1);
	await expect(sam.locator(LINE)).toBeVisible();
	await mine(sam).click();
	await expect(rows(sam).nth(0)).toContainText(titles.believin!, { timeout: 10_000 });
	await expect(rows(sam)).toHaveCount(2);
	await worker.stop();
});

test('ENC-NGRM-003: Cancel ends swap mode and the line goes', async ({ world }) => {
	test.setTimeout(240_000);
	const { worker, sam } = await room(world);
	await startSwap(sam);
	await sam.locator(SWAP).getByRole('button', { name: en.state.cancel }).click();
	await expect(sam.locator(SWAP)).toHaveCount(0);
	await worker.stop();
});

for (const [w, h] of [
	[390, 844],
	[360, 780]
] as const)
	test(`ENC-NGRM-003: the hero in swap mode at ${w} px matches its baseline with nothing past the screen`, async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await startSwap(sam);
		await sam.setViewportSize({ width: w, height: h });
		await expect(sam.locator('[data-region="discover-status"]')).toContainText('here');
		const fits = await sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
		expect(fits, 'nothing runs past the screen').toBe(true);
		await expect(sam).toHaveScreenshot(`room-swap-${w}.png`, {
			animations: 'disabled',
			// The night's word follows the clock, and the art's colour the song's id.
			mask: [
				sam.locator('[data-region="discover-status"]'),
				sam.locator('[data-region="nowbar"]'),
				sam.locator('[data-shelf] .art')
			]
		});
		await worker.stop();
	});
