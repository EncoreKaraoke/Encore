// "Surprise song" (#1463), in a real room: a TV and two phones. Maya is singing; Theo adds his song, then makes it a
// surprise from his pick's ⋯ in The line (G-21, a conductor ruling at G-05's switch). From that tap until it starts,
// nothing Maya's phone or the TV RECEIVES names it, on the socket or over HTTP, and the TV preloads none of its files;
// Maya, signed in as the host too, sees "Surprise song" with Theo's name; Theo's ⋯ offers to take it back. When Maya's
// song ends, Theo's starts and every screen names it at once. Since the ⋯ is on a turn, the song is the room's to see
// between the Add and the tap (the old Sing tab's gift key was set before the Add).
// See docs/FRONTEND.md § Surprise song and docs/SERVER.md § Surprise song.
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openLine, queueReady, readySong, transportTap } from '../../world/actors';

/** A row of the drawer's line (G-20). */
const LINE_ROW = '[data-region="line"] [data-line-row]';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';
import { en } from '$lib/copy/en';

/** The ⋯ on this phone's one pick, in The line's Mine view (G-21): the pill opens the line, then Mine. */
async function mineMenu(page: Page): Promise<void> {
	await page.goto('/');
	await page.locator('[data-region="nowbar"] .open').click();
	const line = page.locator('[data-region="line"]');
	await line.getByRole('button', { name: en.line.mine(1) }).click();
	await line.locator('[data-line-row] button.more').first().click();
}

/** Theo's ⋯ → Surprise song, and back out of the line. */
async function makeSurprise(page: Page): Promise<void> {
	await mineMenu(page);
	await page.getByRole('menuitem', { name: en.line.menuSurprise }).click();
	await page.goBack();
}

const OUT = process.env.SURPRISE_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

const SECS = 60;
test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }] });

/** Every frame a page's app socket receives, kept as text so a search covers every field of every frame. */
async function recordFrames(page: Page): Promise<string[]> {
	const frames: string[] = [];
	await page.routeWebSocket(/\/ws/, (ws) => {
		const server = ws.connectToServer();
		server.onMessage((m) => {
			frames.push(String(m));
			ws.send(m);
		});
		ws.onMessage((m) => server.send(m));
	});
	return frames;
}

test('a surprise stays hidden from the room and the TV until it starts, then every screen names it', async ({
	world
}) => {
	test.setTimeout(4 * 60_000);
	const worker = await startFakeWorker(world, { seconds: SECS });
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		await readySong(world, maya, 'caroline');
		const secretId = await readySong(world, maya, 'believin');
		const secret = await world.awaitDemoTrack('believin');
		// Anything that names the song: its words, its id and its files (which all carry the id).
		const traces = [secret.id, ...secret.title.split(/\W+/).filter((w) => w.length > 4)];
		const named = (text: string) => traces.filter((t) => text.toLowerCase().includes(t.toLowerCase()));

		const mayaFrames = await recordFrames(maya);
		await maya.reload();
		// The control: the singer's own socket DOES name it, so a scan that finds nothing elsewhere is a real result.
		const theoFrames = await recordFrames(theo);
		await theo.reload();
		const tv = await world.openTv();
		const tvFrames = await recordFrames(tv);
		await tv.reload();
		const tvMedia: string[] = [];
		tv.on('request', (r) => {
			if (r.url().includes(secretId)) tvMedia.push(r.url());
		});

		await queueReady(maya, 'caroline');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).toBeTruthy();
		await sendPlayerCommand(maya, { cmd: 'pause' });
		await world.becomeHost(maya);
		await maya.reload();

		// THEO: the add, then his pick's ⋯ → Surprise song.
		await queueReady(theo, 'believin');
		// MAYA, the host, on the line (G-20): the stand-in arrives with the tap; every frame after it is what she gets.
		await openLine(maya);
		const mayaRow = maya.locator(LINE_ROW, { hasText: 'Surprise song' });
		await makeSurprise(theo);
		await expect(mayaRow).toBeVisible();
		const addedFrom = mayaFrames.length;
		const tvFrom = tvFrames.length;
		if (OUT) await shoot(theo, 'theo-menu');
		// Theo's ⋯ now offers to take it back.
		await mineMenu(theo);
		await expect(theo.getByRole('menuitem', { name: en.line.menuSurpriseOff })).toBeVisible();
		await theo.keyboard.press('Escape');

		// The stand-in, with Theo's name.
		await expect(mayaRow.locator('.who')).toContainText('Theo');
		await expect(maya.locator(LINE_ROW, { hasText: /believin/i })).toHaveCount(0);
		// #6054: the paused T-04 is one header in its Paused state, with no Next up pill; it never names Theo's hidden song.
		await expect(tv.locator(`${SEL.tvStage} [data-tv-header]`)).toHaveAttribute('data-state', 'paused');
		await expect(tv.locator(SEL.tvStage)).not.toContainText(/believin/i);
		if (OUT) {
			await shoot(theo, 'theo-queue');
			await shoot(maya, 'maya-queue');
			await shootTv(tv, 'tv-upnext');
		}

		// NOTHING RECEIVED NAMES IT: every frame since the tap, on Maya's (host) socket and the TV's, a reload of each,
		// `/api/library` with each one's cookies, and the empty search's recent picks.
		const tvMediaFrom = tvMedia.length;
		// Maya's fresh load is Discover, so the reveal below is read on the Now bar with the drawer shut.
		await maya.goto('/');
		await tv.reload();
		await expect(tv.locator(`${SEL.tvStage} [data-tv-header]`)).toHaveAttribute('data-state', 'paused');
		await expect(tv.locator(SEL.tvStage)).not.toContainText(/believin/i);
		expect(named(theoFrames.join('\n'))).not.toEqual([]);
		expect(mayaFrames.length).toBeGreaterThan(addedFrom);
		expect(named(mayaFrames.slice(addedFrom).join('\n'))).toEqual([]);
		expect(named(tvFrames.slice(tvFrom).join('\n'))).toEqual([]);
		for (const p of [maya, tv]) {
			expect(named(await (await p.request.get('/api/library')).text())).toEqual([]);
			expect(named(await (await p.request.get('/api/search')).text())).toEqual([]);
		}
		// And the reloaded TV warms none of its files.
		expect(tvMedia.slice(tvMediaFrom)).toEqual([]);

		// THE REVEAL: Maya's song ends, Theo's starts, and every screen names it within the same second.
		await sendPlayerCommand(maya, { cmd: 'play' });
		const revealGif = OUT ? recordTv(tv, 'tv-reveal') : null;
		await transportTap(maya, 'skip');
		const started = Date.now();
		await expect(tv.locator(SEL.tvNowSong)).toContainText(/believin/i, { timeout: 15_000 });
		const tvAt = Date.now() - started;
		// Her phone names it on the Now bar's line (G-18).
		await expect(maya.locator(SEL.npStripTitle)).toContainText(/believin/i, { timeout: 15_000 });
		const phoneAt = Date.now() - started;
		expect(Math.abs(phoneAt - tvAt)).toBeLessThan(1000);
		await revealGif;
	} finally {
		await worker.stop();
	}
});

// The common case: a surprise is a song nobody has made yet. From the ⋯ tap onward, while it is made, nothing the host
// or the TV receives may name it, and once it is made the host's metrics page does not either.
test('an unmade surprise: from the tap, the host and the TV get no frame that names it, and nor do the metrics', async ({
	world
}) => {
	test.setTimeout(4 * 60_000);
	// A slow align (2 × 5 s), so the song is still being made when Theo taps: at 120 ms a step it was ready ~1 s before
	// the tap on a loaded runner, and no frame after the tap said "ready".
	const worker = await startFakeWorker(world, { seconds: SECS, slowMsFor: { align: 5_000 } });
	try {
		const maya = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		await readySong(world, maya, 'caroline');
		const secret = await world.awaitDemoTrack('believin');
		const traces = [secret.id, ...secret.title.split(/\W+/).filter((w) => w.length > 4)];
		const named = (text: string) => traces.filter((t) => text.toLowerCase().includes(t.toLowerCase()));

		await world.becomeHost(maya);
		const mayaFrames = await recordFrames(maya);
		await maya.reload();
		const theoFrames = await recordFrames(theo);
		await theo.reload();
		const tv = await world.openTv();
		const tvFrames = await recordFrames(tv);
		await tv.reload();
		await queueReady(maya, 'caroline');
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId).toBeTruthy();
		await sendPlayerCommand(maya, { cmd: 'pause' });

		// THEO: the Add on the unmade song (it queues and starts making it), then his pick's ⋯ → Surprise song.
		await queueReady(theo, 'believin');
		await openLine(maya);
		await makeSurprise(theo);
		// Maya sees the stand-in; every frame after it is what the tap owes; the song turns ready under it.
		await expect(maya.locator(LINE_ROW, { hasText: 'Surprise song' })).toBeVisible({ timeout: 60_000 });
		const tap = { maya: mayaFrames.length, tv: tvFrames.length };
		await expect.poll(async () => named(theoFrames.join('\n')).length, { timeout: 60_000 }).toBeGreaterThan(0);
		await expect
			.poll(async () => mayaFrames.slice(tap.maya).some((f) => f.includes('"ready"')), { timeout: 60_000 })
			.toBe(true);

		expect(mayaFrames.length).toBeGreaterThan(tap.maya);
		expect(named(mayaFrames.slice(tap.maya).join('\n'))).toEqual([]);
		expect(named(tvFrames.slice(tap.tv).join('\n'))).toEqual([]);
		const metrics = await world.hostGet('/api/admin/metrics');
		expect(metrics.status).toBe(200);
		expect(named(await metrics.text())).toEqual([]);
		expect(named(await (await maya.request.get('/api/library')).text())).toEqual([]);
	} finally {
		await worker.stop();
	}
});

async function shoot(page: Page, name: string): Promise<void> {
	for (const vp of [
		{ width: 390, height: 844 },
		{ width: 320, height: 568 }
	]) {
		await page.setViewportSize(vp);
		await page.waitForTimeout(400);
		const rows = page.locator(LINE_ROW);
		if (await rows.count()) await rows.last().scrollIntoViewIfNeeded();
		await page.screenshot({ path: `${OUT}/${name}-${vp.width}.png` });
	}
	await page.setViewportSize({ width: 390, height: 844 });
}

async function shootTv(tv: Page, name: string): Promise<void> {
	for (const vp of [
		{ width: 1920, height: 1080 },
		{ width: 1280, height: 720 }
	]) {
		await tv.setViewportSize(vp);
		await tv.waitForTimeout(500);
		await tv.screenshot({ path: `${OUT}/${name}-${vp.width}.png` });
	}
}

/** Two seconds of the TV around the reveal, as numbered frames for a GIF (the PR's evidence, not an assertion). */
async function recordTv(tv: Page, name: string): Promise<void> {
	await tv.setViewportSize({ width: 1280, height: 720 });
	for (let i = 0; i < 30; i++) {
		await tv.screenshot({ path: `${OUT}/${name}-${String(i).padStart(2, '0')}.png` });
		await tv.waitForTimeout(100);
	}
}
