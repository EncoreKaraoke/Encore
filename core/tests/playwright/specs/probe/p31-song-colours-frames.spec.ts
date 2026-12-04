/*
 * P31 — SONG COLOURS COST THE LYRICS NO FRAMES (proposal 31, docs/FRONTEND.md#the-visualizer-stage).
 *
 * On the 1920×1080 TV, a playing song with the reel moving line to line, in eight back-to-back pairs of 2.5 s windows,
 * one Black and one Song colours, the order flipping each pair. A frame is dropped when the page's own rAF misses a
 * 60 Hz slot. The median of what Song colours adds within a pair may be at most 15% of Black's median window (or 4.5
 * frames, 3% of the 150). A runner's load burst lands on both halves of a pair alike, so it can't decide this (#1747);
 * a backdrop that costs the reel frames costs them in every pair. While it moves, the reel drops its mask.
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

const WINDOW_MS = 2_500;
const PAIRS = 8;
const MARGIN_SHARE = 0.15;
const MARGIN_FRAMES = 4.5;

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
	expect(
		(await phone.request.post('/api/admin/library/lyrics-edit', { data: { mediaId: track.id, rev, lines } })).ok()
	).toBe(true);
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
	let current: 'off' | 'song' | null = null;
	let readRecord = false;
	for (let p = 0; p < PAIRS; p++) {
		for (const style of p % 2 ? (['song', 'off'] as const) : (['off', 'song'] as const)) {
			if (style !== current) {
				// The old TV draws D-44's `beat` as Black and `viz` as Song colours (legacyBackdrop).
				const tvBehind = style === 'song' ? 'viz' : 'beat';
				await phone.request.put('/api/room/settings', { data: { patch: { tvBehind } } });
				await expect(tv.locator('.stage-bg canvas')).toHaveCount(style === 'song' ? 1 : 0);
				if (style === 'song' && !readRecord) {
					expect((await visual).status(), 'the TV reads the song record').toBe(200);
					readRecord = true;
				}
				expect((await maskOf(tv)) === 'none', `${style}: the reel drops its mask only while the stage moves`).toBe(
					style === 'song'
				);
				await tv.waitForTimeout(500);
				current = style;
			}
			runs[style].push(await droppedFrames(tv));
		}
	}
	const median = (xs: number[]) => {
		const s = [...xs].sort((a, b) => a - b);
		return (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2;
	};
	const added = runs.song.map((s, i) => s - runs.off[i]!);
	// Black's windows in this same box set the margin: a loaded CI runner drops a share of frames either way.
	const bar = Math.max(MARGIN_FRAMES, median(runs.off) * MARGIN_SHARE);
	console.log(
		`P31 dropped frames per 2.5 s at 1920x1080, in pairs: Black ${runs.off.join(', ')}; Song colours ${runs.song.join(', ')}; added ${added.join(', ')}; bar ${bar.toFixed(1)}`
	);
	expect(median(added), 'the median Song colours adds within a pair').toBeLessThanOrEqual(bar);
});
