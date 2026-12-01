// "Surprise song" (#1463), in a real room: a TV and two phones. Maya is singing; Theo lights the gift key on Sing and
// adds his song. Until it starts, nothing Maya's phone or the TV RECEIVES names it, on the socket or over HTTP, and
// the TV preloads none of its files; Maya, signed in as the host too, sees "Surprise song" with Theo's name; Theo sees
// his own song with the Surprise chip lit. When Maya's song ends, Theo's starts and every screen names it at once.
// See docs/FRONTEND.md § Surprise song and docs/SERVER.md § Surprise song.
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, openQueue, queueReady, readySong, transportTap } from '../../world/actors';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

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

		// THEO: the gift key, then the add. The key turns itself off once the song is in.
		await openBrowseFromHome(theo);
		const key = theo.locator('[data-testid="sing-surprise"]');
		await expect(key).toHaveAccessibleName('Surprise: hide my next song until it starts');
		await expect(key).toHaveAttribute('aria-pressed', 'false');
		await key.click();
		await expect(key).toHaveAttribute('aria-pressed', 'true');
		expect((await key.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		if (OUT) await shoot(theo, 'theo-sing');
		const addedFrom = mayaFrames.length;
		await queueReady(theo, 'believin');
		await expect(key).toHaveAttribute('aria-pressed', 'false');

		for (const p of [maya, theo]) await openQueue(p);
		const theoRow = theo.locator(SEL.queueRow, { hasText: /believin/i });
		await expect(theoRow).toBeVisible();
		const chip = theoRow.locator('[data-testid="row-surprise"]');
		await expect(chip).toHaveAttribute('aria-pressed', 'true');
		await expect(chip).toHaveAccessibleName(/^Surprise: .*believin/i);

		// MAYA, the host: the stand-in, with Theo's name, and no chip (it is not hers).
		const mayaRow = maya.locator(SEL.queueRow, { hasText: 'Surprise song' });
		await expect(mayaRow).toBeVisible();
		await expect(mayaRow.locator('.who')).toHaveText(/^\s*Theo/);
		await expect(mayaRow.locator('.t.stub .icon')).toHaveCount(1);
		await expect(mayaRow.locator('[data-testid="row-surprise"]')).toHaveCount(0);
		await expect(maya.locator(SEL.queueRow, { hasText: /believin/i })).toHaveCount(0);
		await expect(tv.locator('.upnext .un-song')).toHaveText(/Surprise song/);
		if (OUT) {
			await shoot(theo, 'theo-queue');
			await shoot(maya, 'maya-queue');
			await shootTv(tv, 'tv-upnext');
		}

		// NOTHING RECEIVED NAMES IT: every frame since the add, on Maya's (host) socket and the TV's, a reload of each,
		// `/api/library` with each one's cookies, and the empty search's recent picks.
		await maya.reload();
		await tv.reload();
		await expect(tv.locator('.upnext .un-song')).toHaveText(/Surprise song/);
		expect(named(theoFrames.join('\n'))).not.toEqual([]);
		expect(mayaFrames.length).toBeGreaterThan(addedFrom);
		expect(named(mayaFrames.slice(addedFrom).join('\n'))).toEqual([]);
		expect(named(tvFrames.join('\n'))).toEqual([]);
		for (const p of [maya, tv]) {
			expect(named(await (await p.request.get('/api/library')).text())).toEqual([]);
			expect(named(await (await p.request.get('/api/search')).text())).toEqual([]);
		}
		// And the TV warmed none of its files.
		expect(tvMedia).toEqual([]);

		// THE REVEAL: Maya's song ends, Theo's starts, and every screen names it within the same second.
		await sendPlayerCommand(maya, { cmd: 'play' });
		const revealGif = OUT ? recordTv(tv, 'tv-reveal') : null;
		await transportTap(maya, 'skip');
		const started = Date.now();
		await expect(tv.locator('.lower-third .ls-song')).toContainText(/believin/i, { timeout: 15_000 });
		const tvAt = Date.now() - started;
		// Her skip was her own card's, so the sheet is shut (#1558): the dock's now-line is the phone naming it.
		await expect(maya.locator(SEL.npStripTitle)).toContainText(/believin/i, { timeout: 15_000 });
		const phoneAt = Date.now() - started;
		expect(Math.abs(phoneAt - tvAt)).toBeLessThan(1000);
		await expect(
			theo.locator(SEL.queueRow, { hasText: /believin/i }).locator('[data-testid="row-surprise"]')
		).toHaveCount(0);
		await revealGif;
	} finally {
		await worker.stop();
	}
});

// The common case: a surprise is a song nobody has made yet. Sing asks for it to be made BEFORE the turn exists, so
// from the TAP onward (the first progress frame, not the add) nothing the host or the TV receives may name it, and
// once it is made the host's metrics page does not either.
test('an unmade surprise: from the tap, the host and the TV get no frame that names it, and nor do the metrics', async ({
	world
}) => {
	test.setTimeout(4 * 60_000);
	const worker = await startFakeWorker(world, { seconds: SECS });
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

		// THEO: the gift key, then Sing on the unmade song: the process is asked for first, then the turn.
		await openBrowseFromHome(theo);
		await theo.locator('[data-testid="sing-surprise"]').click();
		const tap = { maya: mayaFrames.length, tv: tvFrames.length };
		await theo.locator(SEL.search).fill('believin');
		await theo.locator(SEL.songRow, { hasText: 'believin' }).locator('[data-testid="song-sing"]').first().click();

		// Made, and Theo's turn in: Maya sees the stand-in, then the song turns ready under it.
		await openQueue(maya);
		await expect(maya.locator(SEL.queueRow, { hasText: 'Surprise song' })).toBeVisible({ timeout: 60_000 });
		await expect.poll(async () => named(theoFrames.join('\n')).length, { timeout: 60_000 }).toBeGreaterThan(0);
		await expect
			.poll(async () => mayaFrames.slice(tap.maya).some((f) => f.includes('"ready"')), { timeout: 60_000 })
			.toBe(true);

		expect(mayaFrames.length).toBeGreaterThan(tap.maya);
		expect(named(mayaFrames.slice(tap.maya).join('\n'))).toEqual([]);
		expect(named(tvFrames.slice(tap.tv).join('\n'))).toEqual([]);
		expect(named(await (await maya.request.get('/api/metrics')).text())).toEqual([]);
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
		const rows = page.locator(SEL.queueRow);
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
