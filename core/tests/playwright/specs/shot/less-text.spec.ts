// LESS TEXT, FAMILIAR CONTROLS (#1468, slice 1): Sing, Queue with its On deck card and overlays, and the song page, at
// 390x844 and 320x568. Theo sings; Maya is On deck with a later song; Ana is after her, and Ana's song won't play on the
// TV. `SHOT_OUT=<dir>` writes the frames there.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, queueReady, readySong, transportTap } from '../../world/actors';
import { hostOnSongPage } from '../../world/song-page';
import type { Page, TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SIZES = [
	{ width: 390, height: 844 },
	{ width: 320, height: 568 }
];

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	const out = process.env.SHOT_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	await page.evaluate(() => document.fonts.ready.then(() => true));
	const path = join(out, `${name}.png`);
	await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
	await testInfo.attach(`${name}.png`, { path, contentType: 'image/png' });
}

/** Every layout shift with no input before it, from the first frame. */
async function watchShifts(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const w = window as unknown as { __shifts: number[] };
		w.__shifts = [];
		new PerformanceObserver((l) => {
			for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
				if (!e.hadRecentInput) w.__shifts.push(e.value);
		}).observe({ type: 'layout-shift', buffered: true });
	});
}
const shifts = (page: Page) => page.evaluate(() => (window as unknown as { __shifts: number[] }).__shifts);

// 320 with 200% text (#1481): the offline words hold their box, and Ready only wraps under the field.
test('less text at 320 with 200% text: offline, and Ready only with no maker', async ({ world }, testInfo) => {
	const phone = await world.openPhone('Big');
	await phone.setViewportSize({ width: 320, height: 568 });
	const big = () => phone.evaluate(() => document.documentElement.style.setProperty('font-size', '32px'));
	await watchShifts(phone);
	await phone.route('**/api/me', (r) => r.abort('internetdisconnected'));
	await phone.goto('/');
	const live = phone.locator(`${SEL.roomPending} .msg > [role="status"]`);
	// Scaled once the grey rows are up (the app's mount rewrites the root's style); the scale's own reflow is zeroed.
	await expect(live).toHaveText('');
	await big();
	await phone.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
	await phone.evaluate(() => Object.assign(window, { __shifts: [] }));
	await expect(live.getByText("Check you're on the party Wi-Fi.")).toBeVisible({ timeout: 10_000 });
	await phone.waitForTimeout(500);
	expect(await phone.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('32px');
	expect(await shifts(phone), 'the offline words moved the rows').toEqual([]);
	await shot(phone, testInfo, 'offline-320-200');
	await phone.unroute('**/api/me');
	await phone.goto('/');
	await expect(phone.locator('.find-row [data-slot="badge"]')).toContainText('Ready only', { timeout: 20_000 });
	await big();
	await expect.poll(() => phone.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('32px');
	await expect(phone.locator(SEL.search)).toHaveAttribute('placeholder', /Search a song/);
	expect((await phone.locator('.field-slot').boundingBox())!.width).toBeGreaterThan(250);
	await shot(phone, testInfo, 'ready-only-320-200');
});

for (const size of SIZES) {
	test(`less text, the room's night at ${size.width}`, async ({ world, browser }, testInfo) => {
		test.setTimeout(300_000);
		const w = size.width;
		const worker = await startFakeWorker(world, { seconds: 120 });
		try {
			const prayer = (await world.awaitDemoTrack('prayer')).id;
			// The room's screen, with Ana's file dead on it.
			const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
			await ctx.addCookies([world.tvCookie]);
			const tv = await ctx.newPage();
			await tv.route(`**/*${prayer}*`, (r) => r.fulfill({ status: 404, body: '' }));
			await tv.goto(`/tv?room=${encodeURIComponent(world.code)}`);

			const theo = await world.openPhone('Theo');
			const maya = await world.openPhone('Maya');
			const ana = await world.openPhone('Ana');
			for (const q of ['believin', 'caroline', 'prayer', 'bohemian']) await readySong(world, theo, q);
			await queueReady(theo, 'believin');
			await expect(theo.locator(SEL.npStripTitle)).toContainText(/believin/i);
			await queueReady(maya, 'caroline');
			await queueReady(ana, 'prayer');
			await queueReady(maya, 'bohemian');

			for (const p of [maya, ana]) {
				await p.setViewportSize(size);
				await p.emulateMedia({ reducedMotion: 'reduce' });
			}
			await watchShifts(maya);

			// QUEUE: Maya's On deck card with Not yet, and her later song's Everyone's toggle.
			await maya.goto('/queue');
			await expect(maya.locator('.deck')).toBeVisible();
			// The words a control replaced are its name (#1468).
			await expect(maya.getByRole('button', { name: 'Not yet — let Ana go first' })).toHaveText('Let Ana go first');
			const later = maya.locator(SEL.queueRow, { hasText: 'bohemian' }).getByTestId('row-for-room');
			await expect(later).toHaveAccessibleName(/^Everyone: .*bohemian/i);
			await expect(later).toHaveAttribute('aria-pressed', 'false');
			await shot(maya, testInfo, `queue-on-deck-${w}`);
			expect(await shifts(maya), 'the Queue tab moved').toEqual([]);

			// SING, idle: the field, and a saved song from the now-line's heart.
			await maya.goto('/');
			await expect(maya.locator(SEL.findBox)).toBeVisible();
			await maya.locator('.dock .heart').click();
			await expect(maya.locator('.dock .heart')).toHaveAttribute('aria-pressed', 'true');
			await shot(maya, testInfo, `now-line-saved-${w}`);
			await maya.waitForTimeout(4_500);
			await maya.goto('/');
			await expect(maya.locator(SEL.songRow).first()).toBeVisible();
			await shot(maya, testInfo, `sing-idle-${w}`);
			expect(await shifts(maya), 'Sing idle moved').toEqual([]);

			// SING, results: local answers, and the wider search at their foot.
			await maya.route('**/api/search?*', (r) => {
				const u = new URL(r.request().url());
				u.searchParams.set('source', 'local');
				return r.continue({ url: u.toString() });
			});
			await openBrowseFromHome(maya);
			await maya.locator(SEL.search).fill('a');
			await expect(maya.locator(SEL.songRow).first()).toBeVisible({ timeout: 30_000 });
			await maya.waitForTimeout(800);
			await expect(maya.getByRole('button', { name: 'Everywhere: search all of YouTube' })).toHaveText('Everywhere');
			await shot(maya, testInfo, `sing-results-${w}`);
			await maya.unroute('**/api/search?*');

			// YOU'RE UP on Sing, then the card it becomes on Queue.
			await maya.goto('/');
			await transportTap(theo, 'skip');
			await expect(maya.getByTestId('youre-up-flood')).toBeVisible({ timeout: 20_000 });
			await expect(maya.getByTestId('youre-up-flood').getByRole('button', { name: 'Restart' })).toBeVisible();
			await shot(maya, testInfo, `youre-up-${w}`);
			await maya.goto('/queue');
			await expect(maya.locator('.deck.up')).toBeVisible();
			await expect(maya.locator('.deck').getByRole('link', { name: 'Song details and lyrics' })).toBeVisible();
			await shot(maya, testInfo, `queue-up-${w}`);

			// ANA'S SONG WON'T PLAY: her sheet, then Pick another on Sing.
			await ana.goto('/library');
			await transportTap(maya, 'skip');
			await expect(ana.getByTestId('song-didnt-play')).toBeVisible({ timeout: 30_000 });
			await expect(ana.getByTestId('song-didnt-play')).toHaveAccessibleName(/You keep your spot\.$/);
			await shot(ana, testInfo, `didnt-play-${w}`);
			await ana.getByTestId('didnt-play-pick').click();
			await expect(ana).toHaveURL(/replace=/);
			await expect(ana.locator(SEL.findBox)).toBeVisible();
			await expect(ana.getByRole('link', { name: /^Replacing .*prayer, you keep your spot\. Cancel$/i })).toBeVisible();
			await shot(ana, testInfo, `sing-replacing-${w}`);
		} finally {
			await worker.stop();
		}
	});

	for (const lyrics of [true, false])
		test(`less text, the song page ${lyrics ? 'with' : 'without'} lyrics at ${size.width}`, async ({
			world
		}, testInfo) => {
			const phone = await hostOnSongPage(world, lyrics, size.width);
			await phone.getByRole('heading', { name: 'Lyrics' }).waitFor();
			// The band is the range bar's label; no lyrics is a badge with why behind its (i).
			await expect(phone.locator('.axis-ends .band')).toHaveText(/\w+/);
			if (!lyrics) await expect(phone.locator('.reselect-empty summary')).toHaveAccessibleName(/^None were found/);
			await shot(phone, testInfo, `song-${lyrics ? 'lyrics' : 'none'}-${size.width}`);
			if (lyrics) {
				await phone.getByRole('heading', { name: 'Timing' }).scrollIntoViewIfNeeded();
				await expect(phone.getByRole('status').filter({ hasText: '0 ms, words as timed' })).toBeVisible();
				await shot(phone, testInfo, `song-timing-${size.width}`);
				// The (i) opens the note in place: a tap's layout change, never a shift.
				await phone.locator('.nudge summary').click();
				await shot(phone, testInfo, `song-timing-open-${size.width}`);
			}
		});
}
