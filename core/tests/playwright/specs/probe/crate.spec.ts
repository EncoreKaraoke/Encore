// ENC-DISC-108 (G-08; D-02, D-04, D-09, AR-23): the crate page on a real build, previewed (DL-BLD-58), in a real room
// with three made songs in Alex's crate.
// shortcut: no fixtures run in this build, so the `?at=` cases (AT-01, AT-02, AT-04, AT-05) land with the
// fixture-backed probes and parity; AT-09's prep row is unit-tested (see-all.test.ts) because the fake worker makes
// every song ready.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const SONGS = ['caroline', 'prayer', 'bohemian'];

/** Alex makes "Belters" with three made songs; `name` opens it. */
async function crate(world: World, name = 'Alex') {
	const worker = await startFakeWorker(world);
	const alex = await world.openPhone('Alex');
	for (const q of SONGS) await readySong(world, alex, q);
	const made = (await alex.request.post('/api/room/crates', { data: { name: 'Belters' } }).then((r) => r.json())) as {
		data: { id: string };
	};
	const id = made.data.id;
	const songIds = await Promise.all(SONGS.map(async (q) => (await world.awaitDemoTrack(q)).id));
	expect((await alex.request.put(`/api/room/crates/${id}/items`, { data: { op: 'add-many', songIds } })).ok()).toBe(
		true
	);
	const page = name === 'Alex' ? alex : await world.openPhone(name);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/crates/${id}`);
	await expect(page.locator('[data-region="browse-list"] [data-song-card="row"]')).toHaveCount(3, {
		timeout: 15_000
	});
	return { worker, alex, page, id };
}
const by = (page: Page) => page.locator('[data-region="crate-by"]');

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('G-08-AT-06, AT-10: the title, the by line and Edit crate; Tab goes Back, Search, Edit crate, chips, rows', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page, id } = await crate(world, 'Sam');
		await expect(page.getByRole('heading', { level: 2 })).toHaveText('Belters');
		await expect(by(page)).toContainText('Alex');
		await expect(by(page)).toContainText('made this crate for tonight');
		await expect(by(page).getByRole('link', { name: 'Edit crate' })).toHaveAttribute('href', `/room/crates/${id}`);
		await expect(page.getByRole('radio', { name: 'All 3' })).toHaveAttribute('aria-checked', 'true');

		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await page.keyboard.press('Tab');
		await expect(page.getByRole('button', { name: 'Back to Discover' })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.getByRole('link', { name: 'Search' })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.getByRole('link', { name: 'Edit crate' })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.locator('[data-region="browse-filters"] :focus')).toHaveCount(1);
		await page.keyboard.press('Tab');
		await expect(page.locator('[data-song-card="row"]').first().locator('.open')).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.locator('[data-song-card="row"]').first().getByRole('button', { name: /^Add / })).toBeFocused();
		await worker.stop();
	});

	test('Ready now keeps the URL in place (?f=ready, no new entry); an Add is one line.add with Undo', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, alex, page } = await crate(world, 'Bo');
		// Alex sings first: an Add that starts your own song (an empty room) is You're up with no toast (#3265), so
		// Bo's joins the line behind Alex and gets its Undo.
		await queueReady(alex, 'bohemian');
		const before = await page.evaluate(() => history.length);
		await page.getByRole('radio', { name: 'Ready now 3' }).click();
		await expect(page).toHaveURL(/\?f=ready$/);
		expect(await page.evaluate(() => history.length)).toBe(before);
		const row = page
			.locator('[data-song-card="row"]')
			.filter({ hasNotText: /bohemian/i })
			.first();
		await row.getByRole('button', { name: /^Add / }).click();
		await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible({ timeout: 10_000 });
		await worker.stop();
	});

	test('G-08-AT-07: with crates locked, Edit crate keeps its place with a lock and names the host', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, alex, page } = await crate(world, 'Cy');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['crates'], all: false } })).ok()).toBe(
			true
		);
		const locked = by(page).getByRole('button', { name: 'Edit crate: locked by Alex. Ask Alex' });
		await expect(locked).toBeVisible({ timeout: 10_000 });
		await expect(locked.locator('svg')).toHaveCount(1);
		await expect(by(page).getByRole('link', { name: 'Edit crate' })).toHaveCount(0);
		await locked.click();
		await expect(page.getByText('Alex locked it. Your own songs still work.')).toBeVisible();
		await worker.stop();
	});

	test('G-08-AT-08: a crate hidden from guests is their S-03 with a 404, and nothing of it shows', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, alex, page, id } = await crate(world, 'Fay');
		// With crates locked, only the host may still see a hidden crate (D-09).
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['crates'], all: false } })).ok()).toBe(
			true
		);
		expect((await alex.request.patch(`/api/room/crates/${id}`, { data: { hidden: true } })).ok()).toBe(true);
		const res = await page.request.get(`/crates/${id}`);
		expect(res.status()).toBe(404);
		// Nothing of it in the 404's own body either (its HTML and data): not the name, not a song.
		const html = await res.text();
		expect(html).not.toContain('Belters');
		expect(html).not.toContain('sweet-caroline');
		await page.goto(`/crates/${id}`);
		await expect(page.getByRole('heading', { name: "That doesn't exist" })).toBeVisible();
		await expect(page.getByText('Belters')).toHaveCount(0);
		await expect(page.locator('[data-song-card]')).toHaveCount(0);
		await worker.stop();
	});

	test('G-08-AT-03: Discover → the lead crate’s See all → Back: Discover, focus on that See all', async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, alex, page, id } = await crate(world, 'Gus');
		expect((await alex.request.put('/api/room/featured-crate', { data: { crateId: id } })).ok()).toBe(true);
		await page.goto('/');
		const seeAll = page.locator('[data-shelf="featured-crate"]').getByRole('link', { name: 'See all' });
		await expect(seeAll).toBeVisible({ timeout: 15_000 });
		await seeAll.click();
		await expect(page).toHaveURL(new RegExp(`/crates/${id}$`));
		await expect(page.getByRole('heading', { level: 2 })).toHaveText('Belters');
		await page.getByRole('button', { name: 'Back to Discover' }).click();
		await expect(page).toHaveURL(/:\d+\/$/);
		await expect(seeAll).toBeFocused({ timeout: 10_000 });
		await worker.stop();
	});

	test('G-08-AT-08: a crate that does not exist is S-03 with a 404', async ({ world }) => {
		const page = await world.openPhone('Di');
		expect((await page.request.get('/crates/nope')).status()).toBe(404);
		await page.goto('/crates/nope');
		await expect(page.getByRole('heading', { name: "That doesn't exist" })).toBeVisible();
	});

	test('G-08-AT-11, AT-12: nothing animates under reduced motion; offline, Edit crate waits and Add is kept', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await crate(world, 'Ed');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.waitForTimeout(100);
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await page.context().setOffline(true);
		await expect(by(page).getByRole('button', { name: 'Edit crate' })).toBeDisabled({ timeout: 6_000 });
		await expect(by(page)).toContainText('Reconnecting…');
		await page.locator('[data-song-card="row"]').first().getByRole('button', { name: /^Add / }).click();
		await expect(page.getByText("Saved on this phone. Changes wait until you're back.")).toBeVisible();
		await page.context().setOffline(false);
		await expect(by(page).getByRole('link', { name: 'Edit crate' })).toBeVisible({ timeout: 15_000 });
		await worker.stop();
	});

	// The PR's frames: CRATE_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the crate at 390 and 320', async ({ world }) => {
		const dir = process.env.CRATE_SHOTS;
		test.skip(!dir, 'CRATE_SHOTS not set');
		test.setTimeout(180_000);
		const { worker, page } = await crate(world, 'Sam');
		// The sign face loads on first use; the frame waits for it rather than catching its fallback.
		await page.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/crate-390.png` });
		await page.setViewportSize({ width: 320, height: 640 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/crate-320.png` });
		await worker.stop();
	});
});
