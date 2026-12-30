// ENC-SONG-110 (G-10; D-04, D-25, D-36, AR-32): the song sheet over Discover on a real build, previewed (DL-BLD-58), in
// a real room with three made songs.
// shortcut: no fixtures run in this build, so the `?at=` cases (AT-01, AT-02, AT-06, AT-07's named songs, AT-08's last
// call, AT-14 wide) land with the fixture-backed probes and parity; the place line and primary rules are unit-tested
// (song-sheet.test.ts). The Report sheet is part 2.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const SHELF = '[data-shelf="ready-tonight"]';
const SHEET = '[data-region="song-sheet"]';
/** The foot's place line is a DotLine (#4219): its dots are CSS, so the items are read one by one. */
const WHEN = `${SHEET} [data-region="sheet-foot"] .when .it`;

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
	await page.goto('/');
	await expect(page.locator(SHELF)).toBeVisible({ timeout: 15_000 });
	return { worker, page, cmds };
}
/** R5-18: Report waits in the head's ⋯ menu. */
const more = (page: Page) => page.locator(SHEET).getByRole('button', { name: /^More for / });
async function openReport(page: Page) {
	await more(page).click();
	await page.locator(SHEET).getByRole('menuitem', { name: 'Report lyrics' }).click();
}
const firstOpen = (page: Page) => page.locator(`${SHELF} [data-song-card="tile"] .open`).first();
/** A shelf card other than the one Zed sings (`zedSings`). */
const otherOpen = (page: Page) =>
	page
		.locator(`${SHELF} [data-song-card="tile"]`)
		.filter({ hasNotText: /bohemian/i })
		.first()
		.locator('.open');
/** Zed sings first: an Add into an empty room starts your own song, You're up with no toast (#3265), so the phone
 *  under test adds behind Zed and its Add joins the line. */
async function zedSings(world: World): Promise<void> {
	await queueReady(await world.openPhone('Zed'), 'bohemian');
}

test.describe('previewed', () => {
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
		await expect(page.locator(WHEN)).toHaveText(["You'd be 1st", /^about \d+ min$/]);
		await page.goBack();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/:\d+\/$/);
		await expect(opener).toBeFocused();
		await page.goForward();
		await expect(page.locator(SHEET)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/:\d+\/$/);
		await worker.stop();
	});

	test('AR-32: a cold /song/… opens the sheet over Discover on its own entry; closing lands on /; an unknown song is a 404', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Cal');
		const opener = firstOpen(page);
		const title = (await opener.locator('b').innerText()).trim();
		await opener.click();
		await expect(page).toHaveURL(/\/song\/[^/]+$/);
		const url = page.url();
		// Loaded cold, as a pasted link or a reload: Discover beneath, the sheet over it, the URL the one asked for.
		await page.goto(url);
		await expect(page.locator(SHEET)).toBeVisible({ timeout: 15_000 });
		await expect(page.getByRole('heading', { name: title })).toBeVisible();
		await expect(page.locator('[data-region="discover"]')).toBeAttached();
		expect(page.url()).toBe(url);
		const before = await page.evaluate(() => history.length);
		await page.keyboard.press('Escape');
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/:\d+\/$/);
		expect(await page.evaluate(() => history.length), 'closing a cold sheet replaces its entry').toBe(before);
		expect((await page.request.get('/song/no-such-song')).status()).toBe(404);
		await worker.stop();
	});

	test('01 §2.5: the old phone pages G-05 replaced are gone, with no redirect: /stats and /library are 404s', async ({
		world
	}) => {
		const page = await world.openPhone('Dot');
		for (const path of ['/stats', '/library']) {
			const res = await page.request.get(path, { maxRedirects: 0 });
			expect(res.status(), path).toBe(404);
		}
	});

	test('G-10-AT-10, AT-04: Add sends one line.add, closes the sheet, toasts with Undo; Back does not reopen it', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page, cmds } = await discover(world, 'Bo');
		await zedSings(world);
		await otherOpen(page).click();
		await expect(page.locator(SHEET)).toBeVisible({ timeout: 10_000 });
		await page.locator(`${SHEET} [data-region="sheet-foot"]`).getByRole('button', { name: 'Add' }).click();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/:\d+\/$/);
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
		await zedSings(world);
		await otherOpen(page).click();
		await expect(page.locator(SHEET)).toBeVisible({ timeout: 10_000 });
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await page.locator(`${SHEET} [data-region="sheet-foot"]`).getByRole('button', { name: 'Add' }).click();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await otherOpen(page).click();
		const foot = page.locator(`${SHEET} [data-region="sheet-foot"]`);
		await expect(foot.getByRole('button', { name: 'See it in the line' })).toBeVisible({ timeout: 10_000 });
		await expect(page.locator(WHEN)).toHaveText(['Your next turn', /^\d+(st|nd|rd|th)$/, /^about \d+ min$/]);
		await foot.getByRole('button', { name: 'See it in the line' }).click();
		// ENC-NGBE-090: the phone has no drawer, so the line is Now's, under the song on stage.
		await expect(page).toHaveURL(/\/now$/);
		await expect(page.locator('[data-region="now-page"] [data-region="line"]')).toBeVisible();
		// As the drawer opened at the line did: Now scrolls your row into view, under the turn card that leads it.
		const mine = page.locator('[data-region="now-page"] [data-line-row][data-mine]');
		await expect(mine).toBeInViewport({ ratio: 1 });
		expect(await page.evaluate(() => window.scrollY), 'Now scrolled to your row').toBeGreaterThan(0);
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
		await expect(page).toHaveURL(/:\d+\/$/);
		await expect(page.locator(SHEET)).toHaveCount(0);
		await worker.stop();
	});

	test('G-10-AT-09, AT-05: Report waits for a reason, sends wrong-song with the note once, says sent; Done lands on Discover and Back reopens nothing', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Ed');
		const posts: string[] = [];
		page.on('request', (r) => {
			if (r.method() === 'POST' && r.url().includes('/lyrics-report')) posts.push(r.postData() ?? '');
		});
		await firstOpen(page).click();
		await openReport(page);
		const report = page.locator('[data-region="report-sheet"]');
		await expect(report).toBeVisible();
		await expect(page).toHaveURL(/\/song\/[^/]+\/report$/);
		await expect(page.locator(SHEET)).toHaveCount(0);
		const send = report.getByRole('button', { name: 'Send to the admin' });
		await expect(send).toBeDisabled();
		await expect(report.getByText("Pick what's wrong first.")).toBeVisible();
		// One tab stop; the arrows move and pick.
		const group = report.getByRole('radiogroup', { name: "What's wrong" });
		await group.getByRole('radio', { name: 'The words are wrong' }).click();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await expect(group.getByRole('radio', { name: 'Wrong song or version' })).toHaveAttribute('aria-checked', 'true');
		await expect(group.getByRole('radio', { name: 'Wrong song or version' })).toBeFocused();
		await report.getByLabel(/Note for the admin/).fill('  line 2 says hole  ');
		await send.click();
		await expect(page.getByRole('heading', { name: 'Sent to the admin' })).toBeVisible();
		expect(posts.map((p) => JSON.parse(p))).toEqual([{ kind: 'wrong-song', note: 'line 2 says hole' }]);
		await report.getByRole('button', { name: 'Done' }).click();
		await expect(page).toHaveURL(/:\d+\/$/);
		await page.goBack();
		await expect(page.locator('[data-region="report-sheet"]')).toHaveCount(0);
		await expect(page.locator(SHEET)).toHaveCount(0);

		// A second report of the same song is the server's 409, which reads as sent.
		await page.goto('/');
		await expect(page.locator(SHELF)).toBeVisible({ timeout: 15_000 });
		await firstOpen(page).click();
		await openReport(page);
		await page.locator('[data-region="report-sheet"]').getByRole('radio', { name: 'Something else' }).click();
		await page.locator('[data-region="report-sheet"]').getByRole('button', { name: 'Send to the admin' }).click();
		await expect(page.getByRole('heading', { name: 'Sent to the admin' })).toBeVisible();
		await worker.stop();
	});

	test('G-10-AT-13 (offline): Report fails at once to its plate, the note kept, and offers Try again', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Fi');
		await firstOpen(page).click();
		await openReport(page);
		const report = page.locator('[data-region="report-sheet"]');
		await report.getByRole('radio', { name: 'The words come early or late' }).click();
		await report.getByLabel(/Note for the admin/).fill('chorus is late');
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="conn-banner"]')).toContainText('Reconnecting…', { timeout: 6_000 });
		await report.getByRole('button', { name: 'Send to the admin' }).click();
		await expect(report.getByRole('alert')).toContainText("Couldn't send");
		await expect(report.getByLabel(/Note for the admin/)).toHaveValue('chorus is late');
		await expect(report.getByRole('button', { name: 'Try again' })).toBeVisible();
		await page.context().setOffline(false);
		await worker.stop();
	});

	test('S-04 (#2666): at 320 × 640 the sheet rises at its loaded height; its top edge never moves', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Gus');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/');
		await expect(page.locator(SHELF)).toBeVisible({ timeout: 15_000 });
		// Every top edge the sheet shows, frame by frame, from the tap until its detail has long been in.
		const tops = page.evaluate(
			(sel) =>
				new Promise<number[]>((resolve) => {
					const seen: number[] = [];
					const end = performance.now() + 1_500;
					const tick = () => {
						const el = document.querySelector(sel);
						const y = el && Math.round(el.getBoundingClientRect().top);
						if (y !== null && seen.at(-1) !== y) seen.push(y);
						if (performance.now() < end) requestAnimationFrame(tick);
						else resolve(seen);
					};
					requestAnimationFrame(tick);
				}),
			SHEET
		);
		// The art's top-left: at 320 the rail's corner ＋ (a 44 px target, ENC-NGRM-001) covers the tile's middle.
		await firstOpen(page).click({ position: { x: 8, y: 8 } });
		await expect(more(page)).toBeVisible();
		expect(await tops).toHaveLength(1);
		await page.keyboard.press('Escape');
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
		await openReport(page);
		await page.locator('[data-region="report-sheet"]').getByRole('radio', { name: 'Wrong song or version' }).click();
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/report-320.png` });
		await page.setViewportSize({ width: 390, height: 844 });
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/report-390.png` });
		await worker.stop();
	});
});
