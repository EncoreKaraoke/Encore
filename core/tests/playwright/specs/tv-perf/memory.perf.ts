// ENC-TVP-009 (04 §8, §9; DL-OWN-01, DL-OWN-03): three songs back to back on one /tv page, at both CPU rates. After
// each, the JS heap (after a full collection) is under 40 MB, song 3's is within 2 MB of song 1's, and after all three
// the page's own memory is under 200 MB. A seeded leak, an array that keeps every lyric row, must fail it.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { TV_RATES } from '../../world/tv';
import { TV_BUDGETS } from '../../world/tv-budgets';
import { memoryFailures } from '../../world/tv-perf-rules';
import { openTvRoom, type TvRoom } from '../../world/tv-room';
import { resumeStageAudio } from '../../world/audio';
import { BASE_LAUNCH_ARGS, resolveChromium } from '../../world/chromium';

/** Three fixture moments, each a different song on stage (T-04). */
const SONGS = ['theo', 'jo', 'duet'] as const;
/** How long each song plays, throttled, s. */
const SONG_S = 10;
/** The cached build when it is a full Chromium; else Playwright's own (`channel: 'chromium'`). */
const FULL_CHROMIUM = resolveChromium()?.match(/headless/) ? undefined : resolveChromium();

test.use({
	coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' },
	// Full Chromium: its headless shell has no `measureUserAgentSpecificMemory` even when crossOriginIsolated. Precise
	// `performance.memory` (Chrome rounds and caches it otherwise), and a memory measurement that answers at once rather
	// than at the next natural collection, up to 20 s on.
	launchOptions: {
		channel: 'chromium',
		executablePath: FULL_CHROMIUM,
		args: [...BASE_LAUNCH_ARGS, '--enable-precise-memory-info', '--enable-blink-features=ForceEagerMeasureMemory']
	}
});

/** The JS heap after a full collection, MB, as the page reads it. */
async function heapMb(page: Page): Promise<number> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('HeapProfiler.collectGarbage');
	await cdp.detach();
	return page.evaluate(
		() => (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1e6
	);
}

/** A heap snapshot of the page, for whoever reads a failure. */
async function heapSnapshot(page: Page): Promise<string> {
	const cdp = await page.context().newCDPSession(page);
	const chunks: string[] = [];
	cdp.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => chunks.push(chunk));
	await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
	await cdp.detach();
	return chunks.join('');
}

/** Plays the three songs at `rate`× CPU and returns the gate's failures. */
async function threeSongs(tv: TvRoom, rate: number, at: string): Promise<string[]> {
	const { page } = tv;
	const stage = page.locator('[data-ui="enc-tv"][data-screen="T-04"] .ly[data-role="cur"]');
	expect(await page.evaluate(() => crossOriginIsolated), 'the perf page is crossOriginIsolated').toBe(true);
	const heaps: number[] = [];
	// Throttled for the whole night: a collection and a measurement are slower, never larger.
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setCPUThrottlingRate', { rate });
	for (const [i, song] of SONGS.entries()) {
		if (i) await tv.load(song);
		await expect(stage, `${song}'s song is on stage`).toBeVisible();
		await resumeStageAudio(page);
		await page.waitForTimeout(SONG_S * 1000);
		heaps.push(await heapMb(page));
	}
	const pageMb = await page.evaluate(async () => {
		const p = performance as unknown as { measureUserAgentSpecificMemory(): Promise<{ bytes: number }> };
		return (await p.measureUserAgentSpecificMemory()).bytes / 1e6;
	});
	console.log(`memory ${at}: heap ${heaps.map((h) => h.toFixed(1)).join(', ')} MB; page ${pageMb.toFixed(1)} MB`);
	return memoryFailures(heaps, pageMb, TV_BUDGETS.memory, at);
}

for (const rate of TV_RATES)
	test(`three songs at ${rate}× CPU: heap under 40 MB and flat, page under 200 MB`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(150_000);
		const tv = await openTvRoom(browser, world.baseURL, {
			at: SONGS[0],
			motion: 'no-preference',
			isolated: true
		});
		try {
			const failures = await threeSongs(tv, rate, `${rate}× CPU`);
			if (failures.length)
				await testInfo.attach(`heap-${rate}x.heapsnapshot`, {
					body: await heapSnapshot(tv.page),
					contentType: 'application/json'
				});
			expect(failures).toEqual([]);
		} finally {
			await tv.close();
		}
	});

// The gate bites: the same night with every lyric row kept in an array fails the flat rule.
test('a seeded leak (every lyric row kept) fails the memory gate', async ({ world, browser }) => {
	test.setTimeout(150_000);
	const tv = await openTvRoom(browser, world.baseURL, {
		at: SONGS[0],
		motion: 'no-preference',
		isolated: true,
		// Each row's markup, copied into a string V8 owns: a kept DOM clone grows Blink's heap, and `outerHTML` itself is
		// Blink's string lent to V8, neither in the JS heap this rule reads.
		init: () => {
			const kept: string[] = [];
			(window as unknown as { __leak: string[] }).__leak = kept;
			const keep = () => {
				for (const row of document.querySelectorAll('.ly')) kept.push(JSON.parse(JSON.stringify(row.outerHTML)));
				requestAnimationFrame(keep);
			};
			requestAnimationFrame(keep);
		}
	});
	try {
		const failures = (await threeSongs(tv, TV_RATES[0], 'seeded leak')).join('\n');
		const kept = await tv.page.evaluate(() => {
			const k = (window as unknown as { __leak?: string[] }).__leak ?? [];
			return `${k.length} rows, ${k.reduce((n, s) => n + s.length, 0)} chars`;
		});
		console.log(`seeded leak (${kept}): ${failures}`);
		expect(failures).toMatch(/heap not flat: song 3 is \d+\.\d MB over song 1/);
	} finally {
		await tv.close();
	}
});
