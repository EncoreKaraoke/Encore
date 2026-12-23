// ENC-LINE-120 (G-20; D-04, D-38, AR-22, AR-23, AR-24, QA-12): The line in the drawer on a real build, previewed
// (DL-BLD-58), in a real room: Zed sings, then Yan (On deck), Sam and Xi wait, Sam with a second song for the next
// round. Only Yan may move Yan's On deck row or put a row in front of it (proposal 14), so Sam's moves are below it.
// shortcut: no fixtures run in this build, so the `?at=` and `?state=` cases (AT-01, AT-02, AT-04, AT-05, AT-09, AT-10)
// land with the fixture-backed probes; the swipe's thresholds (AT-08, AT-13) are C6's (c6.spec.ts) and the wide panel
// (AT-12) is phase 5. The first-open peek (AT-14, and AT-13's "no peek") runs on a touch context below.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';

const LINE = '[data-region="line"]';
type Cmd = { opId: string; op: { op: string; turnId?: string; toIndex?: number; undo?: unknown } };

/** Zed on stage, Yan 1st, Sam 2nd with a later-round song too, Xi 3rd; Sam's phone records every `cmd` it sends. */
async function room(world: World) {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, sam, q);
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
	return { worker, sam, cmds };
}

const rows = (page: Page) => page.locator(`${LINE} [data-line-row]`);
const mineBtn = (page: Page) => page.locator(LINE).getByRole('button', { name: en.line.mine(2) });
const ops = (cmds: Cmd[], op: string) => cmds.filter((c) => c.op.op === op);
const more = (page: Page, i: number) => rows(page).nth(i).locator('button[aria-haspopup="menu"]');

/** Opens row i's ⋯ once the drawer has stopped sliding (it slides in on open and again on Back), so the tap can't miss. */
async function openMore(page: Page, i: number) {
	let last = '';
	await expect
		.poll(
			async () => {
				const box = JSON.stringify(await page.locator(LINE).boundingBox());
				const still = box === last;
				last = box;
				return still;
			},
			{ intervals: [100] }
		)
		.toBe(true);
	await more(page, i).click();
	await expect(more(page, i)).toHaveAttribute('aria-expanded', 'true');
}

/** From Discover, the pill's handle opens the drawer at The line (Sam is in it). */
async function openLine(page: Page) {
	await page.goto('/');
	await page.locator('[data-region="nowbar"] .handle').click();
	await expect(page).toHaveURL(/\/line$/);
	await expect(page.locator(LINE)).toBeVisible();
}

test.describe('previewed', () => {
	test('G-20-AT-07, AT-06: the grip by keyboard says each step, sends one line.move on drop, and Undo puts it back', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds } = await room(world);
		await openLine(sam);
		// Yan, Sam, Xi, then Sam's next-round song under Round 2 (#5675).
		await expect(rows(sam)).toHaveCount(4);
		// Yan's On deck row is Yan's to move: no grip for Sam.
		await expect(rows(sam).nth(0).locator('button.grip')).toHaveCount(0);
		const song = 'livin-on-a-prayer';
		await expect(rows(sam).nth(1)).toContainText(song);
		const grip = rows(sam).nth(1).locator('button.grip');
		await grip.focus();
		// The line's one live region (DL-BLD-192): the grips' steps go there, not to a region per row.
		const live = sam.locator('[data-region="line-live"]');
		await sam.keyboard.press('ArrowDown');
		await expect(live).toHaveText(en.line.sr.pressSpace(song));
		await sam.keyboard.press('Space');
		await expect(live).toHaveText(en.line.sr.pickedUp(song, 2, 4));
		await sam.keyboard.press('ArrowDown');
		// Past Xi it is still above Round 2, so no "Round k." is said.
		await expect(live).toHaveText(en.line.sr.at(song, 3, 4));
		await sam.keyboard.press('Space');
		await expect.poll(() => ops(cmds, 'line.move').length).toBe(1);
		expect(ops(cmds, 'line.move')[0]!.op).toMatchObject({ toIndex: 2 });
		await expect(rows(sam).nth(2)).toContainText(song);
		await expect(toast(sam).getByText(en.toast.lineMoved)).toBeVisible({ timeout: 10_000 });
		// The toast's Undo takes the tap over the open drawer, which stays open.
		await sam.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => ops(cmds, 'line.undo').length).toBe(1);
		await expect(rows(sam).nth(1)).toContainText(song, { timeout: 10_000 });
		await expect(sam.locator(LINE)).toBeVisible();
		await worker.stop();
	});

	test('G-20-AT-03: Mine lists your songs with when each goes; switching views adds no entry, so Back closes the drawer', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await openLine(sam);
		const entries = await sam.evaluate(() => history.length);
		await mineBtn(sam).click();
		await expect(mineBtn(sam)).toHaveAttribute('aria-pressed', 'true');
		await expect(rows(sam)).toHaveCount(2);
		// Only the next song is numbered; the later one says its round.
		await expect(rows(sam).nth(0).locator('.pl')).toHaveText('2');
		await expect(rows(sam).nth(1).locator('.later .it')).toHaveText(['Next round', /^about \d+ min$/]);
		expect(await sam.evaluate(() => history.length)).toBe(entries);
		await sam.goBack();
		await expect(sam).toHaveURL(/:\d+\/$/);
		await expect(sam.locator(LINE)).toHaveCount(0);
		await worker.stop();
	});

	test('G-21-AT-03: Mine’s ⋯ › Save to playlist opens G-15 over the line; Back closes it with the drawer at Mine, and Back again closes the drawer', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await openLine(sam);
		await mineBtn(sam).click();
		await expect(rows(sam)).toHaveCount(2);
		await openMore(sam, 0);
		await sam.getByRole('menuitem', { name: en.song.saveTo }).click();
		await expect(sam.getByRole('dialog', { name: en.song.saveTo })).toBeVisible();
		await sam.goBack();
		await expect(sam.getByRole('dialog', { name: en.song.saveTo })).toHaveCount(0);
		await expect(sam).toHaveURL(/\/line$/);
		await expect(mineBtn(sam)).toHaveAttribute('aria-pressed', 'true');
		await expect(rows(sam)).toHaveCount(2);
		await sam.goBack();
		await expect(sam).toHaveURL(/:\d+\/$/);
		await expect(sam.locator(LINE)).toHaveCount(0);
		await worker.stop();
	});

	test('G-21 §6, G-20 §6: Mine’s ⋯ › Save to playlist opens G-15 over the line, Back reopens it; after a Remove focus is on the next ⋯', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await openLine(sam);
		await mineBtn(sam).click();
		await expect(rows(sam)).toHaveCount(2);
		await openMore(sam, 0);
		await sam.getByRole('menuitem', { name: en.song.saveTo }).click();
		await expect(sam).toHaveURL(/\/save\//);
		await expect(sam.getByRole('dialog', { name: en.song.saveTo })).toBeVisible();
		await sam.goBack();
		await expect(sam).toHaveURL(/\/line$/);
		await expect(sam.locator(LINE)).toBeVisible();
		// Remove the first of Sam's songs from its ⋯: focus goes to the ⋯ of the row that takes its place.
		if ((await mineBtn(sam).getAttribute('aria-pressed')) !== 'true') await mineBtn(sam).click();
		await expect(rows(sam)).toHaveCount(2);
		await openMore(sam, 0);
		await sam.getByRole('menuitem', { name: en.line.menuRemove }).click();
		await expect(rows(sam)).toHaveCount(1);
		await expect(more(sam, 0)).toBeFocused();
		await worker.stop();
	});

	test('G-20-AT-14, AT-13: on a touch screen the first open peeks your row once, a second open none; never with reduced motion', async ({
		world,
		browser
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		const storageState = await sam.context().storageState();
		/** Counts each time one of your rows slides out by the peek's 44 px. */
		const watchPeeks = () => {
			const w = window as unknown as { __peeks: number };
			w.__peeks = 0;
			new MutationObserver((list) => {
				for (const m of list) if ((m.target as HTMLElement).style?.transform === 'translateX(-44px)') w.__peeks++;
			}).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
		};
		const peeks = (p: Page) => p.evaluate(() => (window as unknown as { __peeks: number }).__peeks);
		for (const reduced of [false, true]) {
			const ctx = await browser.newContext({
				baseURL: world.baseURL,
				storageState,
				hasTouch: true,
				isMobile: true,
				viewport: { width: 390, height: 844 },
				reducedMotion: reduced ? 'reduce' : 'no-preference'
			});
			const page = await ctx.newPage();
			await page.addInitScript(watchPeeks);
			await openLine(page);
			await page.waitForTimeout(1_800);
			expect(await peeks(page)).toBe(reduced ? 0 : 1);
			if (!reduced) {
				// Once per device: the same phone opening The line again peeks no more.
				await openLine(page);
				await page.waitForTimeout(1_800);
				expect(await peeks(page)).toBe(0);
			}
			await ctx.close();
		}
		await worker.stop();
	});

	test('G-20-AT-11 (offline): no grips; only your own song comes out, kept on the phone and sent once on reconnect', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, cmds } = await room(world);
		// 700 px tall: the song card is compact (C-DRW-05). S-01's banner says "Reconnecting…"; the line adds no note (#5348).
		await sam.setViewportSize({ width: 390, height: 700 });
		await openLine(sam);
		await expect(rows(sam).nth(2).locator('button.grip')).toBeVisible();
		await sam.waitForLoadState('networkidle');
		await sam.context().setOffline(true);
		await expect(sam.locator('[data-region="conn-banner"]')).toContainText('Reconnecting…', { timeout: 8_000 });
		await expect(sam.locator(`${LINE} button.grip`)).toHaveCount(0);
		await expect(sam.locator(`${LINE} [data-note]`)).toHaveCount(0);
		// Yan's row: nothing to do offline, so no ⋯.
		await expect(rows(sam).nth(0).locator('button.more')).toHaveCount(0);
		await openMore(sam, 1);
		await sam.getByRole('menuitem', { name: en.line.menuRemoveFromLine }).click();
		await expect(toast(sam).getByText(en.line.offlineMine)).toBeVisible();
		await expect(rows(sam)).toHaveCount(3);
		expect(ops(cmds, 'line.remove')).toHaveLength(0);
		await sam.context().setOffline(false);
		await expect.poll(() => ops(cmds, 'line.remove').length, { timeout: 15_000 }).toBe(1);
		await sam.waitForTimeout(1_000);
		expect(ops(cmds, 'line.remove')).toHaveLength(1);
		await worker.stop();
	});

	// The PR's frames and GIF: LINE_SHOTS=<dir> writes them; any other run skips this.
	test('frames and motion: Everyone and Mine at 390 and 320, offline, and a GIF of a keyboard move with Undo', async ({
		world,
		browser
	}) => {
		const dir = process.env.LINE_SHOTS;
		test.skip(!dir, 'LINE_SHOTS not set');
		test.setTimeout(300_000);
		const { worker, sam } = await room(world);
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 700 });
			await openLine(sam);
			await sam.waitForTimeout(600);
			await sam.screenshot({ path: `${dir}/everyone-${width}.png` });
			await mineBtn(sam).click();
			await sam.waitForTimeout(300);
			await sam.screenshot({ path: `${dir}/mine-${width}.png` });
			await sam.locator(LINE).getByRole('button', { name: en.line.everyone }).click();
		}
		await sam.setViewportSize({ width: 390, height: 700 });
		await openLine(sam);
		await sam.waitForLoadState('networkidle');
		await sam.context().setOffline(true);
		await expect(sam.locator(`${LINE} [data-note="offline"]`)).toBeVisible({ timeout: 8_000 });
		await sam.waitForTimeout(300);
		await sam.screenshot({ path: `${dir}/offline-390.png` });
		await sam.context().setOffline(false);
		await expect(sam.locator('[data-region="conn-banner"]')).toHaveCount(0, { timeout: 15_000 });

		const joining = await browser.newContext({ baseURL: world.baseURL });
		const jo = await joining.newPage();
		await world.joinAs(jo, 'Jo');
		await queueReady(jo, 'bohemian');
		const storageState = await joining.storageState();
		await joining.close();
		const ctx = await browser.newContext({
			baseURL: world.baseURL,
			storageState,
			viewport: { width: 390, height: 700 },
			recordVideo: { dir: dir!, size: { width: 390, height: 700 } }
		});
		const rec = await ctx.newPage();
		await openLine(rec);
		await rec.waitForTimeout(900);
		// Jo's own row, last: up one, past Xi (Yan's On deck row stays first).
		await rows(rec).nth(3).locator('button.grip').focus();
		for (const key of ['Space', 'ArrowUp', 'Space']) {
			await rec.keyboard.press(key);
			await rec.waitForTimeout(500);
		}
		await expect(toast(rec).getByText(en.toast.lineMoved)).toBeVisible({ timeout: 10_000 });
		await rec.waitForTimeout(900);
		await rec.getByRole('button', { name: 'Undo' }).click();
		await rec.waitForTimeout(1_600);
		const video = rec.video()!;
		await ctx.close();
		await video.saveAs(`${dir}/line.webm`);
		await worker.stop();
	});
});
