// ENC-DISC-106 (G-06; D-36, AR-30, C-SONG-03): Search on a real build, previewed (DL-BLD-58), in a real room with
// three made songs (their titles are the demo files' names: "sweet-caroline", "livin-on-a-prayer", "bohemian-rhapsody").
// shortcut: no fixtures run in this build, so the `?at=` and `?state=` cases (AT-01, AT-02, AT-05, AT-06, AT-07, AT-08)
// land with the fixture-backed probes and phase 5; AT-04 waits on the song sheet (G-10). AT-12's keyboard hide is
// now-bar.spec.ts's and app-nav.spec.ts's, on this page.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';

const READY = '[data-group="ready"]';
const ONLINE = '[data-group="online"]';
/** A phone's result row: ENC-NGSR-002's flat row. */
const ROW = '[data-song-row]';
const field = (page: Page) => page.getByRole('searchbox', { name: en.search.placeholder });
// ENC-NGRM-001: the Room tab has no search door; the Search tab is the way in.
const door = (page: Page) => page.locator('[data-region="nav"]').getByRole('link', { name: en.nav.search });

/** Sam joined with three songs made, on Discover; `open` goes by the Search tab and taps the field (a tab lands focus on
 *  the page's heading, ENC-NGSH-001; the field's own focus on arrival is a cold load's, G-06 §6). */
async function room(world: World, name = 'Sam') {
	const worker = await startFakeWorker(world);
	const page = await world.openPhone(name);
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, page, q);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await expect(door(page)).toBeVisible({ timeout: 15_000 });
	const open = async () => {
		await door(page).click();
		await expect(page).toHaveURL(/\/search$/);
		await field(page).click();
		await expect(field(page)).toBeFocused();
	};
	return { worker, page, open };
}

/** Types `q` a key at a time, each key past the field's 150 ms settle, as a person types. */
const typeSlowly = (page: Page, q: string) => field(page).pressSequentially(q, { delay: 250 });

test.describe('previewed', () => {
	test('G-06-AT-03: typing adds no history and Back leaves Search; Forward brings the query back', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page, open } = await room(world);
		await open();
		const entries = await page.evaluate(() => history.length);
		await typeSlowly(page, 'car');
		await expect(page).toHaveURL(/\/search\?q=car$/);
		const row = page.locator(READY).locator(ROW, { hasText: 'sweet-caroline' });
		await expect(row).toBeVisible({ timeout: 10_000 });
		await expect(page.locator(`${READY} h2`)).toHaveText(en.search.library(1));
		// AT-14's <mark> was the card's; a phone's flat row (ENC-NGSR-002, NGF-005) shows the title plain.
		expect(await page.evaluate(() => history.length), 'each settled query replaced the entry').toBe(entries);
		await page.goBack();
		await expect(page).toHaveURL(/:\d+\/$/);
		await page.goForward();
		await expect(page).toHaveURL(/\/search\?q=car$/);
		await expect(field(page)).toHaveValue('car');
		await expect(row).toBeVisible({ timeout: 10_000 });
		await worker.stop();
	});

	test('G-06-AT-11: focus starts in the field; Tab reaches Clear, the first row, its Add; Escape in an empty field goes back', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page, open } = await room(world, 'Ana');
		await open();
		await typeSlowly(page, 'car');
		const first = page.locator(READY).locator(ROW).first();
		await expect(first).toBeVisible({ timeout: 10_000 });
		await page.keyboard.press('Tab');
		await expect(page.getByRole('button', { name: en.search.clear })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(first.locator('button.open')).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(first.getByRole('button', { name: /^Add / })).toBeFocused();
		// Clear empties the field and keeps focus there; Escape in the empty field goes back to Discover.
		await page.getByRole('button', { name: en.search.clear }).click();
		await expect(field(page)).toHaveValue('');
		await expect(field(page)).toBeFocused();
		await expect(page).toHaveURL(/\/search$/);
		await page.keyboard.press('Escape');
		await expect(page).toHaveURL(/:\d+\/$/);
		await worker.stop();
	});

	test('G-06 §6, §7: Enter puts the keyboard down and keeps the results; the field takes 100; no foot line (R5-19)', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page, open } = await room(world, 'Eve');
		await open();
		await expect(field(page)).toHaveAttribute('maxlength', '100');
		await typeSlowly(page, 'car');
		const row = page.locator(READY).locator(ROW, { hasText: 'sweet-caroline' });
		await expect(row).toBeVisible({ timeout: 10_000 });
		await page.keyboard.press('Enter');
		await expect(field(page)).not.toBeFocused();
		await expect(row).toBeVisible();
		await expect(page.locator('[data-region="search-foot"]')).toHaveCount(0);
		await worker.stop();
	});

	test('G-06 §5: a cold load of /search shows your recent and tonight’s searches, though the socket comes up after the page', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world, 'Cy');
		// A query that stays past the settle and finds a song is one you searched (#2498); two people make it tonight's.
		const other = await world.openPhone('Di');
		for (const p of [page, other])
			expect((await p.request.get('/api/songs/search?q=car&part=library&log=1')).ok()).toBe(true);
		await page.goto('/search');
		const group = (title: string) => page.locator('[data-region="search-suggest"] section').filter({ hasText: title });
		await expect(group(en.search.recent).getByRole('button', { name: 'car' })).toBeVisible({ timeout: 10_000 });
		await expect(group(en.search.tonight).getByRole('button', { name: 'car' })).toBeVisible();
		await worker.stop();
	});

	test('G-06-AT-09: no match says so, with one chip per crate the guest can open', async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world, 'Bo');
		await page.goto('/search?q=zzpop');
		await expect(page.getByText(en.search.empty.title('zzpop'))).toBeVisible({ timeout: 10_000 });
		const crates = ((await (await page.request.get('/api/room/crates')).json()) as { data: { name: string }[] }).data;
		const chips = page.locator('[data-region="search-empty"] a.chip');
		await expect(chips).toHaveText(crates.map((c) => c.name));
		await expect(page.locator(READY)).toHaveCount(0);
		await worker.stop();
	});

	test('G-06-AT-10, AT-SR-05 (offline): online search pauses in one slim line, and the library rows stay', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world, 'Cy');
		await page.goto('/search?q=car');
		await expect(page.locator(READY).locator(ROW, { hasText: 'sweet-caroline' })).toBeVisible({ timeout: 10_000 });
		// ENC-NGSR-002: on a phone the hero says it, under the field, and the online group goes.
		const paused = page.locator('[data-region="search-hero"] [data-region="online-paused"]');
		await expect(paused).toHaveCount(0);
		await page.waitForLoadState('networkidle');
		await page.context().setOffline(true);
		await expect(paused).toHaveText(en.search.paused, { timeout: 8_000 });
		await expect(page.locator('[data-region="online-paused"]')).toHaveCount(1);
		await expect(page.locator(ONLINE)).toHaveCount(0);
		// #5253: not a live region; the shell's connection line says why, so a lone "Paused" is never read.
		await expect(page.locator('[data-region="search-hero"] :is([role="status"], [aria-live])')).toHaveCount(0);
		// Offline, rows don't swipe or add: no Add, and the row says offline.
		const row = page.locator(READY).locator(ROW, { hasText: 'sweet-caroline' });
		await expect(row).toHaveAttribute('data-status', 'offline');
		await expect(row.getByRole('button', { name: /^Add / })).toHaveCount(0);
		await expect(page.locator('[data-region="conn-status"]')).toHaveText(en.state.conn.chip, { timeout: 6_000 });
		await expect(page.locator(READY).locator(ROW, { hasText: 'sweet-caroline' })).toBeVisible();
		await page.context().setOffline(false);
		await expect(paused).toHaveCount(0, { timeout: 15_000 });
		await worker.stop();
	});

	test('G-06-AT-13: under reduced motion nothing runs once the online part has answered', async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world, 'Di');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/search?q=car');
		await expect(page.locator(READY).locator(ROW).first()).toBeVisible({ timeout: 10_000 });
		await expect(page.locator(`${ONLINE} [data-slot="spinner"]`)).toHaveCount(0, { timeout: 15_000 });
		await page.waitForTimeout(100);
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await worker.stop();
	});

	// The PR's frames and GIF: SEARCH_SHOTS=<dir> writes them; any other run skips this.
	test('frames and motion: Search before typing, results, no match and offline at 390 and 320, and a GIF', async ({
		world,
		browser
	}) => {
		const dir = process.env.SEARCH_SHOTS;
		test.skip(!dir, 'SEARCH_SHOTS not set');
		test.setTimeout(240_000);
		const { worker, page } = await room(world, 'Sam');
		for (const width of [390, 320]) {
			await page.setViewportSize({ width, height: 700 });
			await page.goto('/search');
			await expect(field(page)).toBeFocused();
			await page.waitForLoadState('networkidle');
			await page.screenshot({ path: `${dir}/start-${width}.png` });
			await page.goto('/search?q=car');
			await expect(page.locator(READY).locator(ROW).first()).toBeVisible({ timeout: 10_000 });
			await page.waitForLoadState('networkidle');
			await field(page).blur();
			await page.waitForTimeout(300);
			await page.screenshot({ path: `${dir}/results-${width}.png` });
			await page.goto('/search?q=zzpop');
			await expect(page.getByText(en.search.empty.title('zzpop'))).toBeVisible({ timeout: 10_000 });
			await field(page).blur();
			await page.waitForTimeout(300);
			await page.screenshot({ path: `${dir}/nomatch-${width}.png` });
			await page.goto('/search?q=car');
			await expect(page.locator(READY).locator(ROW).first()).toBeVisible({ timeout: 10_000 });
			await page.waitForLoadState('networkidle');
			await page.context().setOffline(true);
			await expect(page.locator('[data-region="online-paused"]')).toBeVisible({ timeout: 8_000 });
			await field(page).blur();
			await page.waitForTimeout(300);
			await page.screenshot({ path: `${dir}/offline-${width}.png` });
			await page.context().setOffline(false);
			await expect(page.locator('[data-region="conn-banner"]')).toHaveCount(0, { timeout: 15_000 });
		}
		// Jo joins off camera; the recording starts on Discover.
		const joining = await browser.newContext({ baseURL: world.baseURL });
		await world.joinAs(await joining.newPage(), 'Jo');
		const storageState = await joining.storageState();
		await joining.close();
		const ctx = await browser.newContext({
			baseURL: world.baseURL,
			storageState,
			viewport: { width: 390, height: 700 },
			recordVideo: { dir: dir!, size: { width: 390, height: 700 } }
		});
		const rec = await ctx.newPage();
		await rec.goto('/');
		await expect(door(rec)).toBeVisible({ timeout: 15_000 });
		await rec.waitForTimeout(800);
		await door(rec).click();
		await rec.waitForTimeout(600);
		await field(rec).pressSequentially('caro', { delay: 320 });
		await expect(rec.locator(READY).locator(ROW).first()).toBeVisible({ timeout: 10_000 });
		await rec.waitForTimeout(900);
		await rec.locator(READY).getByRole('button', { name: /^Add / }).first().press('Enter');
		await rec.waitForTimeout(2_600);
		const video = rec.video()!;
		await ctx.close();
		await video.saveAs(`${dir}/search.webm`);
		await worker.stop();
	});
});
