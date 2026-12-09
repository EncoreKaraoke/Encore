// ENC-TVP-009, T-04-AT-12 (TVS-42; 04 §8, §9; DL-OWN-01, DL-OWN-03): three songs back to back on one /tv page with 30
// cheers a second throughout, at both CPU rates. After each, the JS heap (after a full collection) is under 40 MB, song
// 3's is within 2 MB of song 1's, and after all three the page's own memory is under 200 MB. Song 3 is song 1's moment
// again, so its lyric rows, running animations, listeners and DOM nodes are held to song 1's. A seeded leak, an array
// that keeps every lyric row, must fail it. Budgets are recorded, not failed, until the UI is done (#2148): the numbers
// go in the `tv-perf metrics` annotation each night (`tv:perf:record`, #4229), and an over-budget one fails only with
// ENCORE_BUDGETS=1. A page that can't be measured is a real bug, and fails.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { BUDGETS_ON } from '../../world/budgets';
import { TV_METRICS, TV_RATES } from '../../world/tv';
import { TV_BUDGETS } from '../../world/tv-budgets';
import { growthFailures, memoryFailures } from '../../world/tv-perf-rules';
import { openTvRoom, type TvRoom } from '../../world/tv-room';
import { resumeStageAudio } from '../../world/audio';
import { BASE_LAUNCH_ARGS, resolveChromium } from '../../world/chromium';

/** Three fixture songs on stage (T-04), the last song 1's moment again so its counts compare like for like. */
const SONGS = ['theo', 'jo', 'theo'] as const;
/** TVS-40: the fixture door's newest 8 bursts every second. */
const CHEERS = { reactions: '30' };
/** What song 3 may hold over song 1: a cheer chip in flight is a few nodes; nothing else may grow. */
const ALLOW = { rows: 0, animations: 0, listeners: 0, nodes: 20 };
/** How long each song plays, throttled, s. */
const SONG_S = 10;
/** The cached build when it is a full Chromium; else Playwright's own (`channel: 'chromium'`). */
const FULL_CHROMIUM = resolveChromium()?.match(/headless/) ? undefined : resolveChromium();

test.use({
	coreEnv: { ENCORE_FIXTURES: '1' },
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

/** After a collection: the stack's lyric rows, running animations, and the renderer's live nodes and listeners. */
async function counts(page: Page): Promise<Record<keyof typeof ALLOW, number>> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('HeapProfiler.collectGarbage');
	const { nodes, jsEventListeners } = (await cdp.send('Memory.getDOMCounters')) as {
		nodes: number;
		jsEventListeners: number;
	};
	await cdp.detach();
	const own = await page.evaluate(() => ({
		rows: document.querySelectorAll('p.ly').length,
		animations: document.getAnimations().filter((a) => a.playState === 'running').length
	}));
	return { ...own, listeners: jsEventListeners, nodes };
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

/** Plays the three songs at `rate`× CPU: the gate's failures, and the numbers they come from. */
async function threeSongs(tv: TvRoom, rate: number, at: string) {
	const { page } = tv;
	const stage = page.locator('main.scene[data-screen="T-04"] .ly[data-role="cur"]');
	expect(await page.evaluate(() => crossOriginIsolated), 'the perf page is crossOriginIsolated').toBe(true);
	const heaps: number[] = [];
	const seen: Awaited<ReturnType<typeof counts>>[] = [];
	// Throttled for the whole night: a collection and a measurement are slower, never larger.
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setCPUThrottlingRate', { rate });
	for (const [i, song] of SONGS.entries()) {
		if (i) await tv.load(song, undefined, CHEERS);
		await expect(stage, `${song}'s song is on stage`).toBeVisible();
		await resumeStageAudio(page);
		await page.waitForTimeout(SONG_S * 1000);
		heaps.push(await heapMb(page));
		seen.push(await counts(page));
	}
	const pageMb = await page.evaluate(async () => {
		const p = performance as unknown as { measureUserAgentSpecificMemory(): Promise<{ bytes: number }> };
		return (await p.measureUserAgentSpecificMemory()).bytes / 1e6;
	});
	console.log(
		`memory ${at}: heap ${heaps.map((h) => h.toFixed(1)).join(', ')} MB; page ${pageMb.toFixed(1)} MB; song 1 ${JSON.stringify(seen[0])}, song 3 ${JSON.stringify(seen.at(-1))}`
	);
	// A stale selector would read 0 → 0 and pass: song 1 must show the stack's rows and its running wipe.
	expect(seen[0]!.rows, 'lyric rows seen after song 1').toBeGreaterThan(0);
	expect(seen[0]!.animations, 'running animations seen after song 1').toBeGreaterThan(0);
	const failures = [
		...memoryFailures(heaps, pageMb, TV_BUDGETS.memory, at),
		...growthFailures(seen[0]!, seen.at(-1)!, ALLOW, at)
	];
	return { failures, heaps, pageMb, first: seen[0]!, last: seen.at(-1)! };
}

for (const rate of TV_RATES)
	test(`T-04-AT-12, three songs with cheers at ${rate}× CPU: heap under 40 MB and flat, page under 200 MB, nothing grows`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(150_000);
		const tv = await openTvRoom(browser, world.baseURL, {
			at: SONGS[0],
			motion: 'no-preference',
			isolated: true,
			overrides: CHEERS
		});
		try {
			const { failures, ...night } = await threeSongs(tv, rate, `${rate}× CPU`);
			testInfo.annotations.push({
				type: TV_METRICS,
				description: JSON.stringify({
					leg: 'memory',
					state: 'T-04',
					rate,
					heapMb: night.heaps.map((h) => +h.toFixed(1)),
					pageMb: +night.pageMb.toFixed(1),
					song1: night.first,
					song3: night.last,
					over: failures.length
				})
			});
			if (failures.length)
				await testInfo.attach(`heap-${rate}x.heapsnapshot`, {
					body: await heapSnapshot(tv.page),
					contentType: 'application/json'
				});
			if (BUDGETS_ON) expect(failures).toEqual([]);
			else for (const f of failures) console.log(`memory, recorded: ${f}`);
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
		const failures = (await threeSongs(tv, TV_RATES[0], 'seeded leak')).failures.join('\n');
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
