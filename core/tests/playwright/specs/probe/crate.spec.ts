// ENC-DISC-108 (G-08; D-02, D-04, D-09, AR-23): the crate page on a real build, previewed (DL-BLD-58), in a real room
// with three made songs in Alex's crate.
// shortcut: no fixtures run in this build, so the `?at=` cases (AT-01, AT-02, AT-04, AT-05) land with the
// fixture-backed probes and parity; AT-09's prep row is unit-tested (see-all.test.ts) because the fake worker makes
// every song ready.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { holdStage } from '../../world/playback';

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
	await expect(page.locator('[data-region="browse-list"] [data-song-row]')).toHaveCount(3, {
		timeout: 15_000
	});
	return { worker, alex, page, id };
}
const by = (page: Page) => page.locator('[data-region="crate-by"]');

test.describe('previewed', () => {
	test('G-08-AT-06, AT-10, ENC-NGRM-002: the kicker, the title, its meta and Edit crate; Tab goes Back, Edit crate, Search, chips, rows', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page, id } = await crate(world, 'Sam');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Belters');
		const head = page.locator('[data-region="crate-head"]');
		await expect(head).toContainText('Crate · from Alex');
		await expect(head.locator('[data-region="list-meta"]')).toHaveText('3 songs\u00a0· 3 ready');
		await expect(by(page).getByRole('link', { name: 'Edit crate' })).toHaveAttribute('href', `/room/crates/${id}`);
		await expect(page.getByRole('radio', { name: 'All 3' })).toHaveAttribute('aria-checked', 'true');

		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await page.keyboard.press('Tab');
		await expect(page.getByRole('button', { name: 'Back to Discover' })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.getByRole('link', { name: 'Edit crate' })).toBeFocused();
		await page.keyboard.press('Tab');
		// The head's Search, not the tab bar's Search tab (ENC-NGSH-001).
		await expect(page.getByRole('link', { name: 'Search' }).and(page.locator('[data-slot="button"]'))).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.locator('[data-region="browse-filters"] :focus')).toHaveCount(1);
		await page.keyboard.press('Tab');
		await expect(page.locator('[data-song-row]').first().locator('.open')).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.locator('[data-song-row]').first().getByRole('button', { name: /^Add / })).toBeFocused();
		// AT-RM-04: each flat row has its ⋯.
		await page.keyboard.press('Tab');
		const more = page
			.locator('[data-song-row]')
			.first()
			.getByRole('button', { name: /^More for / });
		await expect(more).toBeFocused();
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
			.locator('[data-song-row]')
			.filter({ hasNotText: /bohemian/i })
			.first();
		// A flat row's Add is the keyboard's (a tap swipes or taps +): focus it and press.
		await row.getByRole('button', { name: /^Add / }).press('Enter');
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
		await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Alex locked this' })).toBeVisible();
		await expect(page.getByRole('dialog', { name: 'Crates is locked' })).toHaveCount(0);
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
		await expect(page.getByRole('heading', { name: 'Nothing here', exact: true })).toBeVisible();
		await expect(page.getByText('Belters')).toHaveCount(0);
		await expect(page.locator('[data-song-card], [data-song-row]')).toHaveCount(0);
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
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Belters');
		await page.getByRole('button', { name: 'Back to Discover' }).click();
		await expect(page).toHaveURL(/:\d+\/$/);
		await expect(seeAll).toBeFocused({ timeout: 10_000 });
		await worker.stop();
	});

	test('G-08-AT-08: a crate that does not exist is S-03 with a 404', async ({ world }) => {
		const page = await world.openPhone('Di');
		expect((await page.request.get('/crates/nope')).status()).toBe(404);
		await page.goto('/crates/nope');
		await expect(page.getByRole('heading', { name: 'Nothing here', exact: true })).toBeVisible();
	});

	test('G-08-AT-11, AT-12: nothing animates under reduced motion; offline, Edit crate waits and Add is kept', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, alex, page } = await crate(world, 'Ed');
		// Alex's song held on stage: with the stage empty, Ed's kept Add goes on at once when it lands, and his phone
		// leaves this page for his turn before Edit crate is back (main's Probes on 916b8ef).
		await queueReady(alex, 'bohemian');
		await holdStage(alex);
		// From the page's start: the first flat row's peek (NG-059) is motion, so it is the reduced setting's to skip.
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.evaluate(() => sessionStorage.clear());
		await page.reload();
		await expect(page.locator('[data-song-row]')).toHaveCount(3, { timeout: 15_000 });
		await page.waitForTimeout(1_500);
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await page.context().setOffline(true);
		await expect(by(page).getByRole('button', { name: 'Edit crate' })).toBeDisabled({ timeout: 6_000 });
		await expect(by(page)).toContainText('Reconnecting…');
		await page.locator('[data-song-row]').first().getByRole('button', { name: /^Add / }).press('Enter');
		// The toast itself: the live region repeats its text (#4704).
		await expect(page.locator('[data-sonner-toast]', { hasText: 'Saved on this phone' })).toBeVisible();
		await page.context().setOffline(false);
		await expect(by(page).getByRole('link', { name: 'Edit crate' })).toBeVisible({ timeout: 15_000 });
		await worker.stop();
	});

	test('#4908: back after a minute, a refetch that fails or finds the crate gone leaves the rows on screen', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page, id } = await crate(world, 'Cy');
		const rows = page.locator('[data-region="browse-list"] [data-song-row]');
		let asked = 0;
		/** The page comes back a minute later; the crate's GET answers with `answer`. */
		const comeBack = async (answer: 'abort' | 404) => {
			await page.route(`**/api/room/crates/${id}`, (r) => {
				asked++;
				return answer === 'abort' ? r.abort() : r.fulfill({ status: 404, json: { ok: false, code: 'not_found' } });
			});
			// Each return is a minute past the last ask: the clock moves on 61 s.
			await page.evaluate(() => {
				const now = Date.now.bind(Date);
				Date.now = () => now() + 61_000;
				document.dispatchEvent(new Event('visibilitychange'));
			});
			await expect.poll(() => asked).toBeGreaterThan(0);
			await page.unroute(`**/api/room/crates/${id}`);
			asked = 0;
		};
		await comeBack('abort');
		await expect(rows).toHaveCount(3);
		await expect(page.getByRole('alert')).toHaveCount(0);
		// Under 3 ready while it was open: still the page the guest is on, not S-03 (§1, D-09).
		await comeBack(404);
		await expect(rows).toHaveCount(3);
		await expect(page.getByRole('heading', { name: 'Nothing here', exact: true })).toHaveCount(0);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Belters');
		await worker.stop();
	});

	test('#4911: a cold open with the socket still connecting draws Edit crate as its link, not Reconnecting…', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page, id } = await crate(world, 'Di');
		// The socket opens but no room comes: the phone stays `connecting`.
		await page.routeWebSocket(/\/ws\?role=phone/, () => {});
		await page.goto(`/crates/${id}`);
		await expect(by(page).getByRole('link', { name: 'Edit crate' })).toBeVisible({ timeout: 2_000 });
		await expect(by(page)).not.toContainText('Reconnecting…');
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
