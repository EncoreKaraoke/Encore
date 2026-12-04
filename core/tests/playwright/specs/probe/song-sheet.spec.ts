// ENC-SONG-110 (G-10; D-04, D-25, D-36, AR-32): the song sheet over Discover on a real build, previewed (DL-BLD-58), in
// a real room with three made songs.
// shortcut: no fixtures run in this build, so the `?at=` cases (AT-01, AT-02, AT-06, AT-07's named songs, AT-08's last
// call, AT-14 wide) land with the fixture-backed probes and parity; the place line and primary rules are unit-tested
// (song-sheet.test.ts). A cold `/song/…` is the old phone's page until G-05's switch PR, and the Report sheet is part 2.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const SHELF = '[data-shelf="ready-tonight"]';
const SHEET = '[data-region="song-sheet"]';

async function discover(world: World, name: string) {
	const worker = await startFakeWorker(world);
	const page = await world.openPhone(name);
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, page, q);
	const cmds: { op: { op: string; songId?: string } }[] = [];
	page.on('websocket', (ws) => {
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
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/discover');
	await expect(page.locator(SHELF)).toBeVisible({ timeout: 15_000 });
	return { worker, page, cmds };
}
const firstOpen = (page: Page) => page.locator(`${SHELF} [data-song-card="tile"] .open`).first();

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('G-10-AT-03, AT-11: a card opens the sheet at /song/…, the title focused; Back closes it, focus back on the card; Escape too', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Sam');
		const opener = firstOpen(page);
		const title = (await opener.locator('b').innerText()).trim();
		await opener.click();
		await expect(page.locator(SHEET)).toBeVisible({ timeout: 10_000 });
		await expect(page).toHaveURL(/\/song\/[^/]+$/);
		await expect(page.getByRole('heading', { name: title })).toBeFocused();
		await expect(page.locator(`${SHEET} [data-region="sheet-foot"]`)).toContainText("You'd be 1st · about");
		await page.goBack();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/\/discover$/);
		await expect(opener).toBeFocused();
		await page.goForward();
		await expect(page.locator(SHEET)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/\/discover$/);
		await worker.stop();
	});

	test('G-10-AT-10, AT-04: Add sends one line.add, closes the sheet, toasts with Undo; Back does not reopen it', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page, cmds } = await discover(world, 'Bo');
		await firstOpen(page).click();
		await expect(page.locator(SHEET)).toBeVisible({ timeout: 10_000 });
		await page.locator(`${SHEET} [data-region="sheet-foot"]`).getByRole('button', { name: 'Add' }).click();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/\/discover$/);
		await expect.poll(() => cmds.filter((c) => c.op.op === 'line.add').length).toBe(1);
		await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible({ timeout: 10_000 });
		await page.goBack();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await worker.stop();
	});

	test('G-10-AT-07: your own pick says so and sees it in the line; AT-12: nothing animates under reduced motion', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Cy');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		// Someone sings first, so Cy's Add waits in the line as a pick.
		const zed = await world.openPhone('Zed');
		await zed.goto('/discover');
		await expect(zed.locator(SHELF)).toBeVisible({ timeout: 15_000 });
		await zed.locator(`${SHELF} [data-song-card="tile"]`).nth(1).getByRole('button', { name: /^Add / }).click();
		await expect(zed.getByRole('button', { name: 'Undo' })).toBeVisible({ timeout: 10_000 });
		await firstOpen(page).click();
		await expect(page.locator(SHEET)).toBeVisible({ timeout: 10_000 });
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await page.locator(`${SHEET} [data-region="sheet-foot"]`).getByRole('button', { name: 'Add' }).click();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await firstOpen(page).click();
		const foot = page.locator(`${SHEET} [data-region="sheet-foot"]`);
		await expect(foot.getByRole('button', { name: 'See it in the line' })).toBeVisible({ timeout: 10_000 });
		await expect(foot).toContainText(/Your next turn · \d+(st|nd|rd|th) · about \d+ min/);
		await foot.getByRole('button', { name: 'See it in the line' }).click();
		await expect(page).toHaveURL(/\/line$/);
		await expect(page.locator(SHEET)).toHaveCount(0);
		await worker.stop();
	});

	test('G-10 §1: the Surprise me card opens the song sheet in its place', async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Di');
		await page.getByRole('button', { name: 'No idea? Surprise me' }).click();
		const card = page.locator('[data-region="surprise-card"] .open');
		await expect(card).toBeVisible({ timeout: 10_000 });
		await card.click();
		await expect(page.locator(SHEET)).toBeVisible({ timeout: 10_000 });
		await expect(page.locator('[data-region="surprise"]')).toHaveCount(0);
		// The song sheet took the surprise's entry: one Back is Discover.
		await page.goBack();
		await expect(page).toHaveURL(/\/discover$/);
		await expect(page.locator(SHEET)).toHaveCount(0);
		await worker.stop();
	});

	// The PR's frames: SONG_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the sheet at 390 and 320', async ({ world }) => {
		const dir = process.env.SONG_SHOTS;
		test.skip(!dir, 'SONG_SHOTS not set');
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Sam');
		await page.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
		await firstOpen(page).click();
		await expect(page.locator(SHEET)).toBeVisible({ timeout: 10_000 });
		await page.waitForTimeout(600);
		await page.screenshot({ path: `${dir}/song-390.png` });
		await page.setViewportSize({ width: 320, height: 640 });
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/song-320.png` });
		await worker.stop();
	});
});
