// ENC-DISC-111 (G-11; D-04, D-36, AR-08, AR-23, AR-32): Surprise me on a real build, previewed (DL-BLD-58), over
// Discover in a real room with four made songs.
// shortcut: no fixtures run in this build, so the `?at=` and `seed=` cases (AT-01, AT-02, AT-04, AT-06's named songs)
// land with the fixture-backed probes and parity; the pick rules are D-36's (its API tests) and the offline pick's
// (surprise.test.ts). Discover is at /discover until its switch PR (#2010).
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const SHEET = '[data-region="surprise"]';

async function room(world: World, name: string, songs = ['caroline', 'prayer', 'bohemian', 'believin']) {
	const worker = await startFakeWorker(world);
	const page = await world.openPhone(name);
	for (const q of songs) await readySong(world, page, q);
	const cmds: { op: { op: string } }[] = [];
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
	return { worker, page, cmds };
}
const surpriseMe = (page: Page) => page.getByRole('button', { name: 'No idea? Surprise me' });
const pickTitle = (page: Page) => page.locator(`${SHEET} [data-region="surprise-card"] b`).innerText();
async function openSurprise(page: Page) {
	await page.goto('/discover');
	await expect(surpriseMe(page)).toBeVisible({ timeout: 15_000 });
	await surpriseMe(page).click();
	await expect(page.locator(`${SHEET} [data-region="surprise-card"]`)).toBeVisible({ timeout: 10_000 });
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	// The party not started, so the added song waits in the line. Started, Sam alone would be up at once, and
	// You're up opens /turn over the sheet (G-24 §1.1, #2787).
	test.describe('the party not started', () => {
		test.use({ startParty: false });
		test('G-11-AT-05, AT-08: focus on the title; Another keeps focus and changes the pick; Add once, then Added; Escape back to Surprise me', async ({
			world
		}) => {
			test.setTimeout(180_000);
			const { worker, page, cmds } = await room(world, 'Sam');
			await openSurprise(page);
			await expect(page).toHaveURL(/\/surprise$/);
			await expect(page.getByRole('heading', { name: 'How about this?' })).toBeFocused();
			const another = page.locator(SHEET).getByRole('button', { name: 'Another' });
			const first = await pickTitle(page);
			await another.click();
			await expect.poll(() => pickTitle(page)).not.toBe(first);
			await expect(another).toBeFocused();
			await expect(page.locator(`${SHEET} [data-region="surprise-card"]`)).toHaveAttribute('aria-live', 'polite');

			await page.locator(SHEET).getByRole('button', { name: 'Add' }).click();
			await expect.poll(() => cmds.filter((c) => c.op.op === 'line.add').length).toBe(1);
			await expect(page.locator(SHEET).getByRole('button', { name: 'Added · see the line' })).toBeVisible({
				timeout: 10_000
			});
			await expect(page.locator(SHEET).getByRole('button', { name: 'Another' })).toBeVisible();
			await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();

			await page.keyboard.press('Escape');
			await expect(page.locator(SHEET)).toHaveCount(0);
			await expect(page).toHaveURL(/\/discover$/);
			await expect(surpriseMe(page)).toBeFocused();
			await worker.stop();
		});
	});

	test('G-11-AT-03, AT-09: Another three times adds no entry, one Back closes it; nothing animates under reduced motion', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world, 'Bo');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await openSurprise(page);
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		const before = await page.evaluate(() => history.length);
		for (let i = 0; i < 3; i++) await page.locator(SHEET).getByRole('button', { name: 'Another' }).click();
		expect(await page.evaluate(() => history.length)).toBe(before);
		await page.goBack();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/\/discover$/);
		await worker.stop();
	});

	test('AR-32: a cold load of /surprise opens the sheet over Discover; closing it lands on Discover', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world, 'Cy');
		await page.goto('/surprise');
		await expect(page.locator(`${SHEET} [data-region="surprise-card"]`)).toBeVisible({ timeout: 15_000 });
		await expect(page.locator('[data-region="discover"]')).toBeVisible();
		await page.locator(SHEET).getByRole('button', { name: 'Close' }).click();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/\/discover$/);
		await worker.stop();
	});

	test('G-11-AT-07: with fewer than 3 songs that qualify, Discover hides Surprise me and /surprise says so', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world, 'Di', ['caroline', 'prayer']);
		await page.goto('/discover');
		await expect(page.locator('[data-region="discover-head"] h2')).toBeVisible({ timeout: 15_000 });
		// The lists are in once the first-timer hint shows; Surprise me waits for them, so it never flashes.
		await expect(page.locator('[data-region="discover-hint"]')).toBeVisible({ timeout: 15_000 });
		await expect(surpriseMe(page)).toHaveCount(0);
		await page.goto('/surprise');
		await expect(page.locator(SHEET)).toContainText('Not enough songs for a surprise yet.', { timeout: 15_000 });
		await expect(page.locator(SHEET).getByRole('button', { name: 'Add' })).toHaveCount(0);
		await worker.stop();
	});

	test('exactly 3 songs: Another has no other to offer, so the card showing stays (never the empty line)', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world, 'Fay', ['caroline', 'prayer', 'bohemian']);
		await openSurprise(page);
		const first = await pickTitle(page);
		await page.locator(SHEET).getByRole('button', { name: 'Another' }).click();
		await page.waitForTimeout(1_000);
		expect(await pickTitle(page)).toBe(first);
		await expect(page.locator(SHEET)).not.toContainText('Not enough songs for a surprise yet.');
		await expect(page.locator(SHEET).getByRole('button', { name: 'Add' })).toBeVisible();
		await worker.stop();
	});

	test('G-11-AT-10 (offline): Another still changes the pick; Add is kept on the phone', async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, page, cmds } = await room(world, 'Ed');
		await openSurprise(page);
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="conn-banner"]')).toContainText('Reconnecting…', { timeout: 6_000 });
		const first = await pickTitle(page);
		await page.locator(SHEET).getByRole('button', { name: 'Another' }).click();
		await expect.poll(() => pickTitle(page)).not.toBe(first);
		await page.locator(SHEET).getByRole('button', { name: 'Add' }).click();
		await expect(page.getByText("Saved on this phone. Changes wait until you're back.")).toBeVisible();
		expect(cmds.filter((c) => c.op.op === 'line.add')).toHaveLength(0);
		await page.context().setOffline(false);
		await expect.poll(() => cmds.filter((c) => c.op.op === 'line.add').length, { timeout: 15_000 }).toBe(1);
		await worker.stop();
	});

	// The PR's frames: SURPRISE_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the sheet at 390 and 320, and Discover with Surprise me', async ({ world }) => {
		const dir = process.env.SURPRISE_SHOTS;
		test.skip(!dir, 'SURPRISE_SHOTS not set');
		test.setTimeout(180_000);
		const { worker, page } = await room(world, 'Sam');
		await page.goto('/discover');
		await expect(surpriseMe(page)).toBeVisible({ timeout: 15_000 });
		await page.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
		await page.screenshot({ path: `${dir}/discover-390.png` });
		await surpriseMe(page).click();
		await expect(page.locator(`${SHEET} [data-region="surprise-card"]`)).toBeVisible({ timeout: 10_000 });
		await page.waitForTimeout(500);
		await page.screenshot({ path: `${dir}/surprise-390.png` });
		await page.setViewportSize({ width: 320, height: 640 });
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/surprise-320.png` });
		await page.keyboard.press('Escape');
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/discover-320.png` });
		await worker.stop();
	});
});
