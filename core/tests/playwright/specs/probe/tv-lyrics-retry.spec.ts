// #3837: the TV's lyrics read at a song's start survives a blip and a core restart. The first read is dropped (the
// network is gone) and the second answers 503 (core starting); T-04 keeps its region empty, never says "No lyrics",
// and draws the words once a read gets through. LYRICS_RETRY_SHOTS=<dir> keeps the TV's frames.
import type { Page } from '@playwright/test';
import { join } from 'node:path';
import { test, expect } from '../../world/fixtures';
import { queueReady } from '../../world/actors';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { tapStage } from './audio-probe-support';
import { t } from '$lib/copy/en-tv';

const SHOTS = process.env.LYRICS_RETRY_SHOTS;
const shot = async (tv: Page, name: string) =>
	void (SHOTS && (await tv.screenshot({ path: join(SHOTS, `${name}.png`) })));
const NONE = t.tv.t04.noLyrics;

test('a dropped lyrics read, then a 503, is tried again: the words come up and "No lyrics" never shows', async ({
	world
}) => {
	test.setTimeout(150_000);
	const worker = await startFakeWorker(world, { seconds: 40 });
	try {
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		const track = await world.awaitDemoTrack('caroline');
		expect((await host.request.post('/api/process', { data: { mediaId: track.id } })).ok()).toBe(true);
		await expect
			.poll(async () => (await (await host.request.get(`/api/audit/${track.id}`)).json()).media?.lyricsRef ?? null, {
				timeout: 60_000
			})
			.not.toBeNull();
		await queueReady(host, track.title);

		const tv = await world.openTv();
		// Each read of the turn's lyrics (D-47): the first is dropped, the second is core restarting, the rest go through.
		const reads: number[] = [];
		await tv.route(/\/api\/tv\/turns\/[^/]+\/lyrics/, async (route) => {
			reads.push(Date.now());
			if (reads.length === 1) return route.abort('internetdisconnected');
			if (reads.length === 2) return route.fulfill({ status: 503, json: { ok: false, error: 'starting' } });
			return route.continue();
		});
		await tv.reload();
		await tv.locator(SEL.tvScene).waitFor({ state: 'attached' });
		// Every 25 ms, whether T-04 says "No lyrics": it never may, since the song has words.
		await tv.evaluate((none) => {
			const w = window as unknown as { saidNone: boolean };
			w.saidNone = false;
			setInterval(() => (w.saidNone ||= !!document.body.innerText.includes(none)), 25);
		}, NONE);
		await tapStage(tv);
		await expect.poll(() => reads.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
		await shot(tv, 'T-04-lyrics-retrying-w1920');

		await tv.locator(`${SEL.tvLyricRow}[data-role="cur"]`).waitFor({ timeout: 30_000 });
		await shot(tv, 'T-04-lyrics-after-retry-w1920');
		expect(reads.length, 'one dropped read, one 503, then the read that got through').toBe(3);
		// The backoff: about 1 s, then about 2 s (LYRICS_RETRY_MS).
		expect(reads[1]! - reads[0]!).toBeGreaterThanOrEqual(900);
		expect(reads[2]! - reads[1]!).toBeGreaterThanOrEqual(1_900);
		expect(await tv.evaluate(() => (window as unknown as { saidNone: boolean }).saidNone), '"No lyrics" showed').toBe(
			false
		);
	} finally {
		await worker.stop();
	}
});
