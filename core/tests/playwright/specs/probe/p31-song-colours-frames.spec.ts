/*
 * P31 — SONG COLOURS COST THE LYRICS NO FRAMES (proposal 31, docs/FRONTEND.md#the-visualizer-stage).
 *
 * On the 1920×1080 TV, 10 s of a playing song with the reel moving line to line, alternating Black and Song colours
 * three times each, so both share the box's load. A frame is dropped when the page's own rAF misses a 60 Hz slot.
 * Song colours' median may exceed Black's median by at most 15% (or 18 frames, 3% of the 600): run to run noise sits
 * well inside that, and a backdrop that costs the reel a real share of its frames does not. While it moves, the reel
 * drops its mask.
 *
 * The song's `derived/visual` record is written beside the song, as the worker writes it, with a beat every 500 ms.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import type { Page } from '@playwright/test';

const SECONDS = 90;
test.use({
	demoLibrary: [
		[...DEMO_LIBRARY, { file: 'song-colours-frames.wav', seconds: SECONDS, hz: [220, 330] }],
		{ scope: 'test' }
	]
});

const WINDOW_MS = 10_000;
const MARGIN_SHARE = 0.15;
const MARGIN_FRAMES = 18;

function writeVisual(world: World, mediaId: string): void {
	const dir = join(world.mediaDir, 'derived', 'visual');
	mkdirSync(dir, { recursive: true });
	const bins = (SECONDS * 1000) / 50;
	const energy = Array.from({ length: bins }, (_, i) => Math.round(127 + 120 * Math.sin(i / 7)));
	const onsetsMs = Array.from({ length: SECONDS * 2 }, (_, i) => i * 500);
	const palette = ['#3b2a52', '#173a3a', '#3a2a1c'];
	writeFileSync(join(dir, `${mediaId}.json`), JSON.stringify({ binMs: 50, energy, onsetsMs, palette }));
}

/** Frames the page missed over the window, counted off its own rAF timestamps at 60 Hz. */
function droppedFrames(tv: Page): Promise<number> {
	return tv.evaluate(
		(ms) =>
			new Promise<number>((done) => {
				let start = 0;
				let last = 0;
				let dropped = 0;
				const tick = (t: number) => {
					if (!start) start = t;
					else dropped += Math.max(0, Math.round((t - last) / (1000 / 60)) - 1);
					last = t;
					if (t - start < ms) requestAnimationFrame(tick);
					else done(dropped);
				};
				requestAnimationFrame(tick);
			}),
		WINDOW_MS
	);
}

const maskOf = (tv: Page) =>
	tv
		.locator('.lyrics .viewport')
		.evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage);

async function stage(world: World) {
	await startFakeWorker(world, { seconds: SECONDS });
	const phone = await world.openPhone('P31Host');
	await world.becomeHost(phone);
	const track = await world.awaitDemoTrack('song-colours-frames');
	expect((await phone.request.post('/api/process', { data: { mediaId: track.id } })).ok()).toBe(true);
	await expect
		.poll(async () => (await (await phone.request.get(`/api/audit/${track.id}`)).json()).media?.lyricsRef ?? null, {
			timeout: 60_000
		})
		.not.toBeNull();
	// A line every 0.8 s for the whole song, so the reel moves through every window.
	const rev = (await (await phone.request.get(`/api/audit/${track.id}`)).json()).media?.lyricsEditRev ?? 0;
	const lines = Array.from({ length: (SECONDS / 0.8) | 0 }, (_, i) => ({ text: `line ${i} of the song` }));
	expect((await phone.request.post('/api/lyrics-edit', { data: { mediaId: track.id, rev, lines } })).ok()).toBe(true);
	writeVisual(world, track.id);
	await queueReady(phone, track.title);
	const tv = await world.openTv();
	await tv.mouse.click(960, 540);
	await tv.locator(SEL.lyricsRowCurrent).waitFor({ timeout: 30_000 });
	return { phone, tv, mediaId: track.id };
}

test('P31 · Song colours drop no more lyric frames than Black at 1920, and the moving reel drops its mask', async ({
	world
}) => {
	test.setTimeout(240_000);
	const { phone, tv, mediaId } = await stage(world);
	const visual = tv.waitForResponse((r) => r.url().endsWith(`/media/derived/visual/${mediaId}.json`));
	const runs: Record<'off' | 'song', number[]> = { off: [], song: [] };
	for (let i = 0; i < 3; i++) {
		for (const style of ['off', 'song'] as const) {
			await phone.request.put('/api/settings/room', { data: { tvBackgroundStyle: style } });
			await expect(tv.locator('.stage-bg canvas')).toHaveCount(style === 'song' ? 1 : 0);
			if (style === 'song' && i === 0) expect((await visual).status(), 'the TV reads the song record').toBe(200);
			expect((await maskOf(tv)) === 'none', `${style}: the reel drops its mask only while the stage moves`).toBe(
				style === 'song'
			);
			await tv.waitForTimeout(500);
			runs[style].push(await droppedFrames(tv));
		}
	}
	const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[1]!;
	// Black's own runs in this same box set the bar: a loaded CI runner drops hundreds of frames either way.
	const bar = median(runs.off) + Math.max(MARGIN_FRAMES, median(runs.off) * MARGIN_SHARE);
	console.log(
		`P31 dropped frames per 10 s at 1920x1080: Black ${runs.off.join(', ')}; Song colours ${runs.song.join(', ')}; bar ${Math.round(bar)}`
	);
	expect(median(runs.song), 'Song colours median vs Black median plus the margin').toBeLessThanOrEqual(bar);
});
