// ENC-DISC-105 (G-05; D-04, D-10, AR-22, AR-23): Discover on a real build, previewed (DL-BLD-58), in a real room with
// three made songs, so the server sends the Ready tonight shelf.
// shortcut: no fixtures run in this build, so the
// `?at=` and `?state=` cases (AT-01, AT-02, AT-05, AT-06, AT-08, AT-10, AT-17) land with the fixture-backed
// probes and phase 5 (AT-18, wide, is flow/discover-wide.spec.ts); AT-07's hold is unit-tested (fixture-route.test.ts) and its skeletons are S-04's (s04.spec.ts);
// AT-03 waits on the new Join (G-01) and AT-04 on the song sheet (G-10).
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toast, toastSaying } from '../../world/toast';

const SHELF = '[data-shelf="ready-tonight"]';

/** Sam joined, three songs made, Discover open; every `cmd` his socket sends is recorded. `busy`: Zed and Yan queue
 *  first, so the room is singing and Sam's Add waits in the line (an idle room would start it at once). */
async function discover(world: World, name = 'Sam', busy = false) {
	const worker = await startFakeWorker(world);
	const page = await world.openPhone(name);
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, page, q);
	if (busy)
		for (const [who, q] of [
			['Zed', 'caroline'],
			['Yan', 'bohemian']
		] as const)
			await queueReady(await world.openPhone(who), q);
	const cmds: { opId: string; op: { op: string; turnId?: string; songId?: string } }[] = [];
	let snapshots = 0;
	page.on('websocket', (ws) => {
		if (!ws.url().includes('role=phone')) return;
		ws.on('framereceived', (f) => void (String(f.payload).startsWith('{"t":"snapshot"') && snapshots++));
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
	// The shelf is server-drawn; the phone has joined only once its socket's snapshot is in. An offline tap before that
	// has no night to keep its Add under (#5726).
	await expect.poll(() => snapshots, { timeout: 15_000 }).toBeGreaterThan(0);
	return { worker, page, cmds };
}
const adds = <T extends { op: { op: string } }>(cmds: T[]) => cmds.filter((c) => c.op.op === 'line.add');
const firstAdd = (page: Page) => page.locator(SHELF).getByRole('button', { name: /^Add / }).first();

/** Sam makes a crate of the three songs; returns its id. */
async function makeCrate(world: World, page: Page, name: string): Promise<string> {
	const songIds = await Promise.all(
		['caroline', 'prayer', 'bohemian'].map(async (q) => (await world.awaitDemoTrack(q)).id)
	);
	const made = await page.request.post('/api/room/crates', { data: { name } });
	expect(made.ok(), `POST /api/room/crates -> ${made.status()}`).toBe(true);
	const { id } = ((await made.json()) as { data: { id: string } }).data;
	const items = await page.request.put(`/api/room/crates/${id}/items`, { data: { op: 'add-many', songIds } });
	expect(items.ok(), `PUT items -> ${items.status()}`).toBe(true);
	return id;
}

/** Sam makes "Bangers" and features it, then Discover reloads: the lead shelf is that crate. */
async function featuredCrate(world: World, page: Page): Promise<string> {
	const id = await makeCrate(world, page, 'Bangers');
	const featured = await page.request.put('/api/room/featured-crate', { data: { crateId: id } });
	expect(featured.ok(), `PUT /api/room/featured-crate -> ${featured.status()}`).toBe(true);
	await page.reload();
	await expect(page.locator('[data-shelf="featured-crate"]')).toBeVisible({ timeout: 15_000 });
	return id;
}

test.describe('previewed', () => {
	test('G-05-AT-11, AT-09, AT-12, AT-13: heading and status; the first-timer hint; Add once with Undo; Added again is a duplicate', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page, cmds } = await discover(world, 'Sam', true);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('What’ll you sing, Sam?');
		await expect(page.locator('[data-region="discover-head"] .live')).toHaveText(/^\d+ here$/);
		await expect(page.locator(SHELF).getByRole('heading', { name: 'Ready tonight' })).toBeVisible();
		// AT-09: no playlists and no last night: no rails, and no hint either (#5195).
		await expect(page.locator('[data-region="discover-hint"]')).toHaveCount(0);
		await expect(page.getByRole('heading', { name: 'Your playlists' })).toHaveCount(0);

		// AT-12: one tap, one line.add; the tick; after the ack the toast with Undo, which removes that turn.
		const title = 'livin-on-a-prayer';
		const addBtn = () => page.locator(SHELF).getByRole('button', { name: new RegExp(`^Add ${title}`) });
		// Its name is the visible "Added" with C2's label: "Added, livin-on-a-prayer is in your songs". The demo songs
		// have no artist, so no ", artist" after the title since #4574's `byArtist`.
		const mine = page.locator(SHELF).getByRole('button', { name: new RegExp(`${title}(, .+)? is in your songs$`) });
		await addBtn().click();
		await expect.poll(() => adds(cmds).length).toBe(1);
		const sent = adds(cmds)[0]!;
		await expect(page.locator(SHELF).getByRole('button', { name: new RegExp(`^Added ${title}`) })).toBeVisible();
		await expect(
			toast(page).getByText(new RegExp(`^Added ${title}\\. You're \\d+(st|nd|rd|th), about \\d+ min\\.$`))
		).toBeVisible({
			timeout: 10_000
		});
		await expect(mine).toBeVisible({ timeout: 5_000 });
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect
			.poll(() => cmds.filter((c) => c.op.op === 'line.remove').map((c) => c.op.turnId))
			.toEqual([sent.op.turnId]);
		await expect(addBtn()).toBeVisible({ timeout: 10_000 });

		// AT-13: added again, then tapping its pill says it's already yours and sends nothing.
		await addBtn().click();
		await expect.poll(() => adds(cmds).length).toBe(2);
		await expect(mine).toBeVisible({ timeout: 10_000 });
		await mine.click();
		await expect(toastSaying(page, 'Already in your songs')).toBeVisible();
		await page.waitForTimeout(300);
		expect(adds(cmds)).toHaveLength(2);
		await worker.stop();
	});

	test('G-05-AT-14, AT-15: Tab goes door, You, Surprise me, then the shelf; no animation runs under reduced motion', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Ana');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await page.keyboard.press('Tab');
		await expect(page.locator('[data-region="discover-pin"] .door :focus')).toHaveCount(1);
		await page.keyboard.press('Tab');
		await expect(page.getByRole('link', { name: /^You: Ana\./ })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.getByRole('button', { name: 'No idea? Surprise me' })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.locator(`${SHELF} :focus`)).toHaveCount(1);
		await page.waitForTimeout(100);
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await worker.stop();
	});

	test('G-05-AT-16 (offline): Add is kept on the phone, and on reconnect exactly one line.add goes with its opId', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page, cmds } = await discover(world, 'Bo');
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="conn-banner"]')).toContainText('Reconnecting…', { timeout: 6_000 });
		await firstAdd(page).click();
		await expect(toastSaying(page, 'Saved on this phone')).toBeVisible();
		expect(adds(cmds)).toHaveLength(0);
		await page.context().setOffline(false);
		await expect.poll(() => adds(cmds).length, { timeout: 15_000 }).toBe(1);
		await page.waitForTimeout(1_000);
		expect(adds(cmds)).toHaveLength(1);
		await worker.stop();
	});

	test('G-05 §4, §7: the lead crate says who picked it, and the other crates follow at the crates marker', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Sam');
		await makeCrate(world, page, 'Duets');
		const leadId = await featuredCrate(world, page);
		const lead = page.locator('[data-shelf="featured-crate"]');
		await expect(lead.getByRole('heading', { name: 'Bangers' })).toBeVisible();
		await expect(lead).toContainText('Picked by Sam');
		// The lead crate isn't a tile too (the default on a pending design answer).
		const tiles = page.locator('[data-region="crate-tiles"]');
		await expect(tiles.getByRole('link', { name: /Duets/ })).toBeVisible();
		await expect(tiles.getByRole('link', { name: /Bangers/ })).toHaveCount(0);
		// G-08-AT-03's way in: the lead shelf's See all opens that crate's page.
		await expect(lead.getByRole('link', { name: 'See all' })).toHaveAttribute('href', `/crates/${leadId}`);
		// The server's order, featured-crate then crates (#2480), with no song shelf between them in this room.
		const order = await page
			.locator('[data-shelf], [data-region="crate-tiles"]')
			.evaluateAll((els) => els.map((e) => e.getAttribute('data-shelf') ?? e.getAttribute('data-region')));
		expect(order).toEqual(['featured-crate', 'crate-tiles']);
		const dir = process.env.DISCOVER_SHOTS;
		if (dir) {
			await page.screenshot({ path: `${dir}/discover-crate-390.png`, fullPage: true });
			await page.setViewportSize({ width: 320, height: 640 });
			await page.waitForTimeout(300);
			// The viewport, not the full page: a full-page shot draws the fixed dock where the 640 px viewport ended.
			await page.screenshot({ path: `${dir}/discover-crate-320.png` });
		}
		await worker.stop();
	});

	test('G-05 §11 (D-09): featuring a crate while Discover is open refetches the lists in place', async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Sam');
		const id = await makeCrate(world, page, 'Bangers');
		// Notes any moment from here on with no shelf at all: the refetch must not blank the page.
		await page.evaluate(() => {
			const w = window as unknown as { blank: boolean };
			w.blank = false;
			new MutationObserver(() => {
				if (!document.querySelector('[data-region="discover"] [data-shelf]')) w.blank = true;
			}).observe(document.body, { subtree: true, childList: true });
		});
		const featured = await page.request.put('/api/room/featured-crate', { data: { crateId: id } });
		expect(featured.ok(), `PUT /api/room/featured-crate -> ${featured.status()}`).toBe(true);
		// No reload: the room.patch { featuredCrateId } refetches, and the lead shelf takes its place.
		await expect(page.locator('[data-shelf="featured-crate"]').getByRole('heading', { name: 'Bangers' })).toBeVisible({
			timeout: 10_000
		});
		expect(await page.evaluate(() => (window as unknown as { blank: boolean }).blank)).toBe(false);
		await worker.stop();
	});

	test('G-05 §3: at 320, and at 130 % text, the heading, status, chip and Surprise me fold', async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Sam');
		const head = page.locator('[data-region="discover-head"]');
		const chipName = page.locator('[data-region="discover-pin"] .you .name');
		const folded = async () => {
			await expect(head.locator('.nm')).toBeHidden();
			await expect(head.locator('.status')).toBeHidden();
			await expect(chipName).toBeHidden();
			await expect(page.getByRole('link', { name: /^You: Sam\./ })).toBeVisible();
			await expect(page.getByRole('button', { name: 'No idea? Surprise me' })).toBeVisible();
			await expect(head.locator('.surp-word')).toBeHidden();
		};
		await expect(chipName).toBeVisible();
		await page.setViewportSize({ width: 320, height: 640 });
		await folded();
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(chipName).toBeVisible();
		await page.evaluate(() => document.documentElement.setAttribute('data-text', '130'));
		await folded();
		// 130 % sets the heading at phone.label.
		const size = await head.locator('h1').evaluate((h) => {
			const probe = document.createElement('span');
			probe.style.fontSize = 'var(--enc-font-size-phone-label)';
			h.parentElement!.append(probe);
			const want = getComputedStyle(probe).fontSize;
			probe.remove();
			return { got: getComputedStyle(h).fontSize, want };
		});
		expect(size.got).toBe(size.want);
		const dir = process.env.DISCOVER_SHOTS;
		if (dir) {
			await page.screenshot({ path: `${dir}/discover-390-t130.png` });
			await page.setViewportSize({ width: 320, height: 640 });
			await page.waitForTimeout(300);
			await page.screenshot({ path: `${dir}/discover-320-t130.png` });
		}
		await worker.stop();
	});

	// The PR's frames and GIF: DISCOVER_SHOTS=<dir> writes them; any other run skips this.
	test('frames and motion: Discover at 390 and 320, and a GIF of an Add', async ({ world, browser }) => {
		const dir = process.env.DISCOVER_SHOTS;
		test.skip(!dir, 'DISCOVER_SHOTS not set');
		test.setTimeout(180_000);
		const { worker, page } = await discover(world, 'Sam');
		await page.screenshot({ path: `${dir}/discover-390.png` });
		await page.setViewportSize({ width: 320, height: 640 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/discover-320.png` });
		const ctx = await browser.newContext({
			baseURL: world.baseURL,
			viewport: { width: 390, height: 844 },
			recordVideo: { dir: dir!, size: { width: 390, height: 844 } }
		});
		const rec = await ctx.newPage();
		await world.joinAs(rec, 'Jo');
		await rec.goto('/');
		await expect(rec.locator(SHELF)).toBeVisible({ timeout: 15_000 });
		await rec.waitForTimeout(800);
		await firstAdd(rec).click();
		await rec.waitForTimeout(2_600);
		const video = rec.video()!;
		await ctx.close();
		await video.saveAs(`${dir}/discover.webm`);
		await worker.stop();
	});
});
