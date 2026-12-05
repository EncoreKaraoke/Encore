// Ready for tonight on the old page, over D-13's checks (ENC-API-050; shim: legacy-adapter until H-04 switches).
//   * Nothing running: the TV and the karaoke maker rows are red, with what to do.
//   * A karaoke maker that can't download from YouTube: its row turns red, the admin reads the worker's own words.
//   * A TV whose sound is locked: the test sound shows the tap hint on the TV now, before guests; the row asks "Did
//     you hear it?", and Yes turns it green.
//   * A lyrics check that never answers is the admin's detail, never a red row.
//   * A Party page: a guest opens it from the room scope; a visitor who never joined is sent to join, and refused
//     every route.
// Frames at 390 and 320 go to the test's output folder for the PR.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { requireActivationForPlayback } from '../../world/autoplay';
import type { Browser, Page, TestInfo } from '@playwright/test';
import type { World } from '../../world/fixtures';

// What the real worker sends when both are missing (`hardware.youtube_gap`): what is missing, never a path.
const GAP = {
	code: 'youtube-gap',
	text: 'YouTube downloads will fail without deno on PATH and --remote-components ejs:github in a yt-dlp config'
};
const LOST = {
	code: 'lyrics-unreachable',
	text: "Can't reach the lyrics service, so songs will use heard words, which are less accurate and slower.",
	detail: 'lrcmux: DNS; lrclib: DNS'
};

/** The room's TV on its own context, with its sound locked until a real tap, as a TV wall's is. */
async function lockedTv(browser: Browser, world: World): Promise<Page> {
	const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
	await ctx.addCookies([world.tvCookie]);
	const tv = await ctx.newPage();
	await requireActivationForPlayback(tv, { gateAudioContext: true, suspendAudioContext: true });
	await tv.goto(`/tv?room=${encodeURIComponent(world.code)}`);
	await tv.locator('.status.on').waitFor({ state: 'attached', timeout: 15_000 });
	return tv;
}

const row = (page: Page, id: string) => page.locator(`[data-row="${id}"]`);
const states = (page: Page) =>
	page.locator('[data-row]').evaluateAll((els) => els.map((el) => `${el.dataset.row}:${el.dataset.state}`));
type Check = { id: string; state: string; details?: string };
const checksOf = async (page: Page) =>
	((await (await page.request.get('/api/room/checks')).json()) as { data: Check[] }).data;

/** The screen as a phone shows it, at the top and scrolled to the end, at 390 and 320. */
async function frames(page: Page, testInfo: TestInfo, name: string) {
	for (const width of [390, 320]) {
		await page.setViewportSize({ width, height: width === 390 ? 844 : 568 });
		await page.evaluate(() => scrollTo(0, 0));
		await page.screenshot({ path: testInfo.outputPath(`${name}-${width}-top.png`) });
		await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
		await page.screenshot({ path: testInfo.outputPath(`${name}-${width}-end.png`) });
	}
	await page.setViewportSize({ width: 390, height: 844 });
	await page.evaluate(() => scrollTo(0, 0));
}

test('the host checks the room: each red row says what to do, and fixing it turns it green', async ({
	browser,
	world
}, testInfo) => {
	test.setTimeout(120_000);
	const host = await world.openPhone('Host');
	await world.becomeHost(host);

	// The door is the first row of Settings, for the host.
	await host.goto('/settings');
	await host.getByRole('link', { name: 'Ready for tonight' }).click();
	await expect(host).toHaveURL(/\/settings\/ready$/);

	// Nothing running yet. The phone's six checks, never `screens`.
	await expect.poll(() => states(host)).toContain('tv:red');
	const ids = (await states(host)).map((s) => s.split(':')[0]);
	expect(ids).toEqual(['tv', 'sound', 'join', 'make', 'space', 'test']);
	expect(await states(host)).toEqual(expect.arrayContaining(['tv:red', 'sound:red', 'make:red']));
	await expect(row(host, 'tv')).toContainText("The TV isn't showing the party yet.");
	await expect(row(host, 'make')).toContainText("Can't make new songs right now.");
	await host.getByRole('button', { name: 'Show the TV link' }).click();
	await expect(row(host, 'tv')).toContainText('/tv');
	await frames(host, testInfo, 'ready-nothing-on');

	// A karaoke maker that can't download from YouTube, and the room's TV with its sound locked.
	let worker = await startFakeWorker(world, { warnings: [GAP], lyricsNote: LOST, profile: { device: 'cpu' } });
	const tv = await lockedTv(browser, world);
	try {
		await host.getByRole('button', { name: 'Check again' }).click();
		await expect
			.poll(() => states(host), { timeout: 10_000 })
			.toEqual(expect.arrayContaining(['tv:green', 'make:red']));
		// The worker's own words are the admin's, under Details.
		await row(host, 'make').getByText('Details').click();
		await expect(row(host, 'make')).toContainText('deno on PATH');

		// The test sound on a locked TV: the tap hint shows on the TV now, and the row asks whether it was heard.
		await host.getByRole('button', { name: 'Play a test sound on the TV' }).click();
		await expect(tv.getByRole('status').filter({ hasText: 'Tap anywhere to start the music' })).toBeVisible();
		await expect(row(host, 'sound')).toHaveAttribute('data-state', 'amber', { timeout: 5_000 });
		await expect(row(host, 'sound')).toContainText('Did you hear the test sound on the TV?');
		await frames(host, testInfo, 'ready-red');
		await tv.screenshot({ path: testInfo.outputPath('ready-tv-tap-hint-1920.png') });

		// One real tap on the TV plays the chime; whoever heard it says so, and the row turns green.
		await tv.mouse.click(960, 540);
		await expect(tv.getByText('Tap anywhere to start the music')).toHaveCount(0);
		await host.getByRole('button', { name: 'Yes, I heard it' }).click();
		await expect(row(host, 'sound')).toHaveAttribute('data-state', 'green', { timeout: 5_000 });
		await expect(row(host, 'sound')).toContainText('You heard the test sound.');
	} finally {
		await worker.stop();
	}

	// The karaoke maker fixed: the maker's row green too.
	worker = await startFakeWorker(world, { profile: { device: 'cpu' } });
	try {
		await host.waitForTimeout(5_100); // the recheck's own rate limit
		await host.getByRole('button', { name: 'Check again' }).click();
		await expect
			.poll(() => states(host), { timeout: 10_000 })
			.toEqual(expect.arrayContaining(['tv:green', 'sound:green', 'make:green']));
		await expect(row(host, 'make').locator('.fix')).toHaveCount(0);
		await frames(host, testInfo, 'ready-green');
	} finally {
		await worker.stop();
	}
});

test('a lyrics check that never answers is the admin’s detail on the maker, never a red row', async ({ world }) => {
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	const worker = await startFakeWorker(world, { lyricsNote: 'silent' });
	try {
		await host.goto('/settings/ready');
		await expect
			.poll(async () => (await checksOf(host)).find((c) => c.id === 'make')?.details ?? '', { timeout: 10_000 })
			.toContain("didn't answer");
		expect((await checksOf(host)).find((c) => c.id === 'make')?.state).toBe('ready');
	} finally {
		await worker.stop();
	}
});

test('a guest opens it from the party settings; a visitor who never joined is sent to join and refused', async ({
	world,
	browser
}) => {
	const guest = await world.openPhone('Bo');
	await guest.goto('/settings');
	await guest.getByRole('link', { name: /Ready for tonight/ }).click();
	await expect(guest).toHaveURL(/\/settings\/ready$/);
	const mine = await checksOf(guest);
	expect(mine.length).toBe(7);
	// A guest's copy carries no admin-only details.
	expect(mine.every((c) => !('details' in c))).toBe(true);

	const ctx = await browser.newContext({ baseURL: world.baseURL });
	const stranger = await ctx.newPage();
	await stranger.goto('/settings/ready');
	// The gate's `/?next=` lands on G-02's `/join`, which keeps it (#2947).
	await expect(stranger).toHaveURL(/\/join\?next=%2Fsettings%2Fready$/);
	expect((await stranger.request.get('/api/room/checks')).status()).toBe(401);
	expect((await stranger.request.post('/api/room/checks/make/recheck')).status()).toBe(401);
	expect((await stranger.request.post('/api/room/checks/sound/test')).status()).toBe(401);
	// Joined, they land back on the page they asked for, and Back never shows the join form (G-01-AT-03).
	await stranger.keyboard.type(world.code);
	await stranger.keyboard.press('Enter');
	await expect(stranger).toHaveURL(new RegExp(`/join/${world.code}\\?next=%2Fsettings%2Fready$`));
	await stranger.getByRole('textbox').fill('Cy');
	await stranger.getByRole('button', { name: "I'm in" }).click();
	await expect(stranger).toHaveURL(/\/settings\/ready$/);
	await expect.poll(async () => (await checksOf(stranger)).length).toBe(7);
	await ctx.close();
});
