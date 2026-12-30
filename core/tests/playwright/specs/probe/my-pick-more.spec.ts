// ENC-LINE-121 (G-21; D-04, D-38, AR-22): My pick: more, the ⋯ menu on your own songs in The line's Mine view, on a
// real build, previewed (DL-BLD-58), in a real room: Zed sings, Yan is On deck, Sam and Xi wait, and Sam has a second
// song for the next round.
// shortcut: no fixtures run in this build, so the `?at=` cases (AT-01, AT-02, AT-04) land with the fixture-backed probes;
// "nobody behind you" (AT-08's second half) is line.test.ts's; Save to playlist and Back (AT-03) are line.spec.ts's,
// and the failed row (AT-12) is flow-04-queue.spec.ts's.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast, toastSaying } from '../../world/toast';
import { en } from '$lib/copy/en';

const LINE = '[data-region="line"]';
type Cmd = { op: { op: string; turnId?: string; songId?: string } };

async function room(world: World) {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	const titles: Record<string, string> = {};
	for (const q of ['caroline', 'prayer', 'bohemian']) titles[q] = await readySong(world, sam, q);
	await queueReady(await world.openPhone('Zed'), 'caroline');
	await queueReady(await world.openPhone('Yan'), 'bohemian');
	await queueReady(sam, 'prayer');
	await queueReady(await world.openPhone('Xi'), 'caroline');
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
const ops = (cmds: Cmd[], op: string) => cmds.filter((c) => c.op.op === op);
const items = (page: Page) => page.locator('[role="menu"] [role="menuitem"]');

/** From Discover, the pill opens The line on a phone (Now's); the canvas shows it as its Line pane. Then Mine
 *  ("Mine · 2" on Now, "Mine 2" in the wide form). */
async function openMine(page: Page) {
	await page.goto('/');
	if ((page.viewportSize()?.width ?? 0) < 600) await page.locator('[data-region="nowbar"] .open').click();
	await expect(page.locator(LINE)).toBeVisible();
	await page
		.locator(LINE)
		.getByRole('button', { name: /^Mine(?: · | \(?)2\)?$/ })
		.click();
	await expect(rows(page)).toHaveCount(2);
}

test.describe('previewed', () => {
	test('G-21-AT-05, AT-10: the menu on your next song, then on a later one; keyboard in and out', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await openMine(sam);
		const more = rows(sam).nth(0).locator('button.more');
		await more.focus();
		await sam.keyboard.press('Enter');
		await expect(items(sam)).toHaveText([
			en.line.menuMoveUp,
			en.line.menuMoveDown,
			en.line.menuSwap,
			en.song.saveTo,
			en.line.menuSurprise,
			en.line.menuForRoom,
			en.line.menuLater,
			en.line.menuRemove
		]);
		await expect(items(sam).nth(0)).toBeDisabled();
		// Focus lands on the first enabled item, and the arrows skip the disabled one.
		await expect(items(sam).nth(1)).toBeFocused();
		await sam.keyboard.press('ArrowDown');
		await expect(items(sam).nth(2)).toBeFocused();
		await sam.keyboard.press('Escape');
		await expect(items(sam)).toHaveCount(0);
		await expect(more).toBeFocused();
		// A later song: no Let others go first; it is the last, so Move down is off.
		await rows(sam).nth(1).locator('button.more').click();
		await expect(items(sam)).toHaveText([
			en.line.menuMoveUp,
			en.line.menuMoveDown,
			en.line.menuSwap,
			en.song.saveTo,
			en.line.menuSurprise,
			en.line.menuForRoom,
			en.line.menuRemove
		]);
		await expect(items(sam).nth(1)).toBeDisabled();
		await worker.stop();
	});

	test('G-21-AT-06: Move down says the new next with Undo; Undo says "Order put back" and your song is first again', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds, titles } = await room(world);
		await openMine(sam);
		await expect(rows(sam).nth(0)).toContainText(titles.prayer!);
		await rows(sam).nth(0).locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuMoveDown }).click();
		await expect.poll(() => ops(cmds, 'line.move-mine').length).toBe(1);
		const moved = toastSaying(sam, en.toast.mineMoved(titles.prayer!, titles.caroline!));
		await expect(moved).toBeVisible({ timeout: 10_000 });
		await expect(rows(sam).nth(0)).toContainText(titles.caroline!);
		await moved.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => ops(cmds, 'line.undo').length).toBe(1);
		await expect(sam.locator('[data-region="toast-live"]')).toHaveText(en.line.sr.orderBack, { timeout: 10_000 });
		await expect(rows(sam).nth(0)).toContainText(titles.prayer!);
		await worker.stop();
	});

	test('G-21-AT-07: Remove says "Removed {title}" with Undo; Undo puts the song back in the same place', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds, titles } = await room(world);
		await openMine(sam);
		await expect(rows(sam).nth(0).locator('.pl')).toHaveText('2');
		await rows(sam).nth(0).locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuRemove }).click();
		await expect.poll(() => ops(cmds, 'line.remove').length).toBe(1);
		const removed = toastSaying(sam, en.toast.mineRemoved(titles.prayer!));
		await expect(removed).toBeVisible({ timeout: 10_000 });
		await expect(rows(sam)).toHaveCount(1);
		await removed.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => ops(cmds, 'line.undo').length).toBe(1);
		await expect(rows(sam)).toHaveCount(2, { timeout: 10_000 });
		await expect(rows(sam).nth(0)).toContainText(titles.prayer!);
		await expect(rows(sam).nth(0).locator('.pl')).toHaveText('2');
		await worker.stop();
	});

	test('G-21-AT-11: under reduced motion, opening the menu runs no animation over 1 ms', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await openMine(sam);
		await rows(sam).nth(0).locator('button.more').click();
		await expect(items(sam).first()).toBeVisible();
		const ms = await sam.evaluate(() =>
			document
				.getAnimations()
				.map((a) => a.effect?.getTiming())
				.filter((x) => x && x.iterations !== Infinity)
				.map((x) => Number(x!.duration) + Number(x!.delay ?? 0))
		);
		expect(ms.filter((m) => m > 1)).toEqual([]);
		await worker.stop();
	});

	test('G-21-AT-08: Let others go first sends one op and says your new place', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds } = await room(world);
		await openMine(sam);
		await expect(rows(sam).nth(0).locator('.pl')).toHaveText('2');
		await rows(sam).nth(0).locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuLater }).click();
		await expect.poll(() => ops(cmds, 'line.let-others-first').length).toBe(1);
		// Behind Xi now: 3rd.
		await expect(toast(sam).getByText(en.toast.mineLater(3))).toBeVisible({ timeout: 10_000 });
		await expect(rows(sam).nth(0).locator('.pl')).toHaveText('3');
		await worker.stop();
	});

	test('G-21-AT-08: with only your own songs behind you, Let others go first says so and sends nothing', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const worker = await startFakeWorker(world);
		const sam = await world.openPhone('Sam');
		for (const q of ['caroline', 'prayer']) await readySong(world, sam, q);
		await queueReady(await world.openPhone('Zed'), 'caroline');
		await queueReady(sam, 'prayer');
		await queueReady(sam, 'caroline');
		const sent: string[] = [];
		sam.on('websocket', (ws) => ws.on('framesent', (f) => void sent.push(String(f.payload))));
		await sam.setViewportSize({ width: 390, height: 844 });
		await openMine(sam);
		await rows(sam).nth(0).locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuLater }).click();
		await expect(toast(sam).getByText(en.toast.mineLaterNobody)).toBeVisible();
		expect(sent.filter((s) => s.includes('line.let-others-first'))).toHaveLength(0);
		await worker.stop();
	});

	test('G-21 wide: Swap through a card on Discover keeps The line in view', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds } = await room(world);
		await sam.setViewportSize({ width: 1280, height: 800 });
		await openMine(sam);
		await rows(sam).nth(0).locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuSwap }).click();
		await expect(sam.locator('[data-region="swap-plate"]')).toBeVisible();
		await sam
			.getByRole('button', { name: /^Add bohemian-rhapsody/ })
			.first()
			.click();
		await expect.poll(() => ops(cmds, 'line.swap').length).toBe(1);
		await expect(toast(sam).getByText(/^Swapped in /)).toBeVisible({ timeout: 10_000 });
		await expect(sam.locator(LINE)).toBeVisible();
		await worker.stop();
	});

	test('G-21-AT-09: Swap goes to Discover with the plate; a song sheet says whose place it takes and Swap it in swaps', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds } = await room(world);
		await openMine(sam);
		const title = (await rows(sam).nth(0).locator('b').innerText()).trim();
		await rows(sam).nth(0).locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuSwap }).click();
		await expect(sam).toHaveURL(/:\d+\/$/);
		// ENC-NGRM-003: on the phone the swap line says it, and no toast repeats it.
		await expect(toast(sam).getByText(en.toast.mineSwapPick)).toHaveCount(0);
		const plate = sam.locator('[data-region="swap-plate"]');
		await expect(plate).toContainText(title);
		// A ready song that isn't one of Sam's: its sheet takes the pick's place.
		await sam.locator('[data-shelf="ready-tonight"] [data-song-card="tile"] .open', { hasText: /bohemian/i }).click();
		const sheet = sam.locator('[data-region="song-sheet"]');
		await expect(sheet).toContainText(en.song.when.replaces(title));
		// G-10 §5 (#4960): swap mode drops Sing together only; Save to playlist stays.
		await expect(
			sheet.getByRole('button', { name: new RegExp(`^(${en.song.saveTo}|${en.song.savedAria})$`) })
		).toBeVisible();
		await expect(sheet.getByRole('button', { name: en.song.singTogether })).toHaveCount(0);
		await sheet.getByRole('button', { name: en.song.swapIn }).click();
		await expect.poll(() => ops(cmds, 'line.swap').length).toBe(1);
		await expect(sam.locator(LINE)).toBeVisible();
		// Back on Now, whose line it is on a phone (ENC-NGBE-090).
		await expect(sam).toHaveURL(/\/now$/);
		await expect(toast(sam).getByText(/^Swapped in /)).toBeVisible({ timeout: 10_000 });
		// Undo puts the old song back in its place, in this page, with no reload (the one-prune batch, #2625).
		await sam.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => ops(cmds, 'line.undo').length).toBe(1);
		await sam
			.locator(LINE)
			.getByRole('button', { name: en.line.mineN(2) })
			.click();
		await expect(rows(sam)).toHaveCount(2, { timeout: 10_000 });
		await expect(rows(sam).nth(0)).toContainText(title);
		await worker.stop();
	});

	test('G-21: Cancel on the plate ends swap mode; the sheet is back to Add', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await openMine(sam);
		await rows(sam).nth(0).locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuSwap }).click();
		const plate = sam.locator('[data-region="swap-plate"]');
		await expect(plate).toBeVisible();
		await plate.getByRole('button', { name: en.state.cancel }).click();
		await expect(plate).toHaveCount(0);
		await sam.locator('[data-shelf="ready-tonight"] [data-song-card="tile"] .open', { hasText: /bohemian/i }).click();
		const sheet = sam.locator('[data-region="song-sheet"]');
		await expect(sheet.getByRole('button', { name: en.song.addLabel })).toBeVisible();
		await expect(sheet.getByRole('button', { name: en.song.swapIn })).toHaveCount(0);
		await worker.stop();
	});

	test('G-21-AT-05 (offline): Move, Swap and Let others go first are off, with no second note; Remove works', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await openMine(sam);
		await sam.waitForLoadState('networkidle');
		await sam.context().setOffline(true);
		await expect(sam.locator(`${LINE} button.grip`)).toHaveCount(0, { timeout: 8_000 });
		await rows(sam).nth(0).locator('button.more').click();
		const menu = sam.locator('[role="menu"]');
		// S-01's banner already says "Reconnecting…", so the menu doesn't say it again.
		await expect(menu).not.toContainText('Reconnecting…');
		for (const name of [en.line.menuMoveUp, en.line.menuMoveDown, en.line.menuSwap, en.line.menuLater])
			await expect(menu.getByRole('menuitem', { name }), name).toBeDisabled();
		// Your own removal and your playlist edits queue (R3), so these two stay on.
		await expect(menu.getByRole('menuitem', { name: en.line.menuRemove })).toBeEnabled();
		await expect(menu.getByRole('menuitem', { name: en.song.saveTo })).toBeEnabled();
		await sam.context().setOffline(false);
		await worker.stop();
	});

	// The PR's frames: MINE_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the menu at 390 and 320, offline, the swap plate and the sheet in swap mode', async ({ world }) => {
		const dir = process.env.MINE_SHOTS;
		test.skip(!dir, 'MINE_SHOTS not set');
		test.setTimeout(300_000);
		const { worker, sam } = await room(world);
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await openMine(sam);
			await rows(sam).nth(0).locator('button.more').click();
			await sam.waitForTimeout(500);
			await sam.screenshot({ path: `${dir}/menu-${width}.png` });
			await sam.keyboard.press('Escape');
		}
		await sam.setViewportSize({ width: 390, height: 844 });
		await sam.waitForLoadState('networkidle');
		await sam.context().setOffline(true);
		await expect(sam.locator(`${LINE} button.grip`)).toHaveCount(0, { timeout: 8_000 });
		await rows(sam).nth(0).locator('button.more').click();
		await sam.waitForTimeout(500);
		await sam.screenshot({ path: `${dir}/menu-offline-390.png` });
		await sam.keyboard.press('Escape');
		await sam.context().setOffline(false);
		await expect(sam.locator(`${LINE} button.grip`).first()).toBeVisible({ timeout: 15_000 });
		await rows(sam).nth(0).locator('button.more').click();
		await sam.getByRole('menuitem', { name: en.line.menuSwap }).click();
		await expect(sam.locator('[data-region="swap-plate"]')).toBeVisible();
		await sam.waitForTimeout(600);
		await sam.screenshot({ path: `${dir}/swap-plate-390.png` });
		await sam.locator('[data-shelf="ready-tonight"] [data-song-card="tile"] .open', { hasText: /bohemian/i }).click();
		await expect(sam.locator('[data-region="song-sheet"]').getByRole('button', { name: en.song.swapIn })).toBeVisible();
		await sam.waitForTimeout(600);
		await sam.screenshot({ path: `${dir}/swap-sheet-390.png` });
		await worker.stop();
	});
});
