// ENC-DISC-111 (G-11; D-04, D-36, AR-08, AR-23, AR-32): Surprise me on a real build, previewed (DL-BLD-58), over
// Discover in a real room with four made songs.
// shortcut: no fixtures run in this build, so the `?at=` and `seed=` cases (AT-01, AT-02, AT-04, AT-06's named songs)
// land with the fixture-backed probes and parity; the pick rules are D-36's (its API tests) and the offline pick's
// (surprise.test.ts).
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toastSaying } from '../../world/toast';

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
/** The page's socket hands over its open and messages `ms` late, so a cold load opens the sheet while connecting. */
async function holdSocket(page: Page, ms: number) {
	await page.addInitScript((ms) => {
		const late = (fn: (ev: Event) => void) => (ev: Event) => void setTimeout(() => fn(ev), ms);
		for (const k of ['onopen', 'onmessage'] as const) {
			const d = Object.getOwnPropertyDescriptor(WebSocket.prototype, k)!;
			Object.defineProperty(WebSocket.prototype, k, {
				...d,
				set(this: WebSocket, fn: ((ev: Event) => void) | null) {
					d.set!.call(this, fn && late(fn));
				}
			});
		}
		const add = WebSocket.prototype.addEventListener;
		WebSocket.prototype.addEventListener = function (this: WebSocket, type: string, fn: never, o?: never) {
			return add.call(this, type, type === 'open' || type === 'message' ? late(fn) : fn, o);
		} as typeof add;
	}, ms);
}
const surpriseMe = (page: Page) => page.getByRole('button', { name: 'No idea? Surprise me' });
const pickTitle = (page: Page) => page.locator(`${SHEET} [data-region="surprise-card"] b`).innerText();
async function openSurprise(page: Page) {
	await page.goto('/');
	await expect(surpriseMe(page)).toBeVisible({ timeout: 15_000 });
	await surpriseMe(page).click();
	await expect(page.locator(`${SHEET} [data-region="surprise-card"]`)).toBeVisible({ timeout: 10_000 });
}

test.describe('previewed', () => {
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
			await expect(page).toHaveURL(/:\d+\/$/);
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
		await expect(page).toHaveURL(/:\d+\/$/);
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
		await page.locator(SHEET).getByRole('button', { name: 'Close', exact: true }).click();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/:\d+\/$/);
		await worker.stop();
	});

	test('a cold load of /surprise on a slow socket waits for it, then asks the server for the pick', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world, 'Eve');
		await holdSocket(page, 1_500);
		// The first pick is the server's (D-36), asked once the phone is online, not an offline pick from a cold shelf.
		const asked = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/room/surprise', { timeout: 15_000 });
		await page.goto('/surprise');
		await asked;
		await expect(page.locator(`${SHEET} [data-region="surprise-card"]`)).toBeVisible({ timeout: 15_000 });
		await expect(page.locator(SHEET)).not.toContainText('Not enough songs for a surprise yet.');
		await worker.stop();
	});

	test('G-11-AT-07: with fewer than 3 songs that qualify, Discover hides Surprise me and /surprise says so', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world, 'Di', ['caroline', 'prayer']);
		await page.goto('/');
		await expect(page.locator('[data-region="discover-head"] h1')).toBeVisible({ timeout: 15_000 });
		// The lists are in once Ready tonight shows; Surprise me waits for them, so it never flashes.
		await expect(page.locator('[data-shelf="ready-tonight"]')).toBeVisible({ timeout: 15_000 });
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
		await expect(toastSaying(page, 'Saved on this phone')).toBeVisible();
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
		await page.goto('/');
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

// The fixture room (G-11's parity moment): its Discover shelf is not in the page, so an offline pick finds too few.
test.describe('the fixture room', () => {
	test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });
	test('a "too few" picked while reconnecting is asked again once the phone is back online', async ({ world }) => {
		test.setTimeout(180_000);
		const page = await world.openPhone('Sam');
		await holdSocket(page, 3_000);
		await page.goto('/surprise?at=arrive&state=joined');
		// The sheet is in (waiting on the socket), then the socket drops before it opens: reconnecting, the sheet picks
		// offline and finds too few.
		await expect(page.locator(SHEET)).toBeVisible({ timeout: 15_000 });
		await page.context().setOffline(true);
		await expect(page.locator(SHEET)).toContainText('Not enough songs for a surprise yet.', { timeout: 15_000 });
		const asked = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/room/surprise', { timeout: 20_000 });
		await page.context().setOffline(false);
		await asked;
		await expect(page.locator(`${SHEET} [data-region="surprise-card"]`)).toBeVisible({ timeout: 15_000 });
	});
});
