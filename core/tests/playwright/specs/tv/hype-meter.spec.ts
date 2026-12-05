// ENC-TVX-105 (D-48 `hype-meter`, SHARED §13.1, DL-BLD-51): the meter on T-04's cheer lane and its one-shot flare,
// on a fixture build with `?extras=hype-meter` (the fixture TV's map, from loopback) and `reactions=30` (TVS-40: the
// door sends the song's newest 8 bursts every second, all new each time). The traces are
// tests/playwright/specs/tv-perf/extras/hype-meter.perf.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { tvBudget, TV_VIEWPORT } from '../../world/tv';
import { screenBudget } from '../../world/tv-budgets';
import { soundOn } from '../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });
const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';
const METER = `${STAGE} .lane [data-hype="meter"]`;
const FLARE = `${STAGE} .lane [data-hype="flare"]`;

/** The built chunk of the `hype-meter` render path, off the client manifest. */
function hypeChunk(): string {
	const manifest = JSON.parse(
		readFileSync(join(process.cwd(), '.svelte-kit/output/client/.vite/manifest.json'), 'utf8')
	);
	return (manifest['src/lib/tv/extras/hype-meter/HypeMeter.svelte'] as { file: string }).file;
}

async function open(browser: Browser, baseURL: string, q: string, reduceMotion = false) {
	const ctx = await browser.newContext({
		baseURL,
		viewport: TV_VIEWPORT,
		deviceScaleFactor: 2,
		reducedMotion: reduceMotion ? 'reduce' : 'no-preference'
	});
	const page = await ctx.newPage();
	await page.addInitScript(soundOn);
	const fetched: string[] = [];
	page.on('request', (r) => fetched.push(new URL(r.url()).pathname));
	await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
	await page.goto(`/tv?ui=next&${q}`);
	await expect(page.locator(STAGE)).toBeVisible();
	await resumeStageAudio(page);
	return { ctx, page, fetched };
}

/** The meter's fill, 0..1, as last written. */
const level = (page: Page) =>
	page
		.locator(`${METER} .fill`)
		.evaluate((el) => Number(/scaleY\(([\d.]+)\)/.exec((el as HTMLElement).style.transform)?.[1] ?? 0));

// Off by name (`extras=none`), not by the catalogue's default, so the case holds once the extra graduates (TV-67).
test("off: the lane has no meter and no flare, and the extra's code is never fetched", async ({ browser, world }) => {
	const { ctx, page, fetched } = await open(browser, world.baseURL, 'at=theo&reactions=30&extras=none');
	try {
		await page.waitForTimeout(3_000);
		await expect(page.locator(METER)).toHaveCount(0);
		await expect(page.locator(FLARE)).toHaveCount(0);
		expect(fetched).not.toContain(`/${hypeChunk()}`);
	} finally {
		await ctx.close();
	}
});

test('on: the meter fills with a wave, step-written at most 4 times a second, no animation and no layer of its own', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const { ctx, page, fetched } = await open(browser, world.baseURL, 'at=theo&reactions=30&extras=hype-meter');
	try {
		await expect(page.locator(METER)).toBeVisible();
		expect(fetched).toContain(`/${hypeChunk()}`);
		await expect.poll(() => level(page), { timeout: 5_000 }).toBeGreaterThan(0.5);
		const seen = await page.locator(`${METER} .fill`).evaluate(async (el) => {
			let writes = 0;
			const mo = new MutationObserver((r) => (writes += r.length));
			mo.observe(el, { attributes: true, attributeFilter: ['style'] });
			await new Promise((r) => setTimeout(r, 2_000));
			mo.disconnect();
			return { writes, animations: el.getAnimations().length, willChange: getComputedStyle(el).willChange };
		});
		// 4 a second over 2 s, and one more for a frame on the edge.
		expect(seen.writes).toBeLessThanOrEqual(9);
		expect(seen.animations).toBe(0);
		expect(seen.willChange).toBe('auto');
	} finally {
		await ctx.close();
	}
});

test('on: a full meter flares once, transform and opacity over 1.5 s, chips wait; a full meter again within 20 s fires nothing', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=30&extras=hype-meter');
	try {
		const flare = page.locator(FLARE);
		await expect(flare).toBeVisible({ timeout: 8_000 });
		await expect(flare).toHaveText('The room loves this!');
		const during = await page.evaluate(() => {
			const lane = document.querySelector('[data-screen="T-04"] .lane')!;
			const f = lane.querySelector('[data-hype="flare"]')!;
			return {
				chips: lane.querySelectorAll('.chip').length,
				laneRunning: lane.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length,
				props: [
					...new Set(
						f.getAnimations().flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k)))
					)
				].filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p)),
				ms: f.getAnimations()[0]?.effect?.getComputedTiming().duration
			};
		});
		expect(during.chips, 'the flare holds the cheer slot').toBe(0);
		// The extra's own cost (its budget: 1 layer while the flare runs, 0 animations of the meter): one animation in
		// the lane. T-04's whole row with motion on is the perf spec's (tv-perf/extras/hype-meter.perf.ts).
		expect(during.laneRunning).toBe(1);
		expect(during.props.sort()).toEqual(['opacity', 'transform']);
		expect(during.ms).toBe(1_500);
		await expect(flare).toHaveCount(0, { timeout: 3_000 });
		// The wave keeps the meter full; the cooldown keeps the flare away.
		expect(await level(page)).toBeGreaterThan(0.5);
		for (let i = 0; i < 12; i++) {
			await expect(flare).toHaveCount(0);
			await page.waitForTimeout(500);
		}
	} finally {
		await ctx.close();
	}
});

// TVS-28b: Get ready's brighten is must-show; the flare waits for it (frame.ts `mustShow`; the slot's rules, a
// brighten mid-flare ending the flare included, are tests/unit/lib/tv/flourish.test.ts).
test('on, in the last 20 s: the flare never runs with the brighten; it shows once the brighten is done', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&state=T-04/soon&reactions=30&extras=hype-meter');
	try {
		const both = await page.evaluate(
			() =>
				new Promise<{ together: number; flared: boolean }>((done) => {
					let together = 0;
					let flared = false;
					const start = performance.now();
					const look = () => {
						const s = document.querySelector('[data-screen="T-04"]')!;
						const flare = !!s.querySelector('.lane [data-hype="flare"]');
						const brighten = s
							.querySelector('.next .overlay')
							?.getAnimations()
							.some((a) => a.playState === 'running');
						flared ||= flare;
						if (flare && brighten) together++;
						if (performance.now() - start < 8_000) setTimeout(look, 50);
						else done({ together, flared });
					};
					look();
				})
		);
		expect(both.together, 'samples with the flare and the brighten both running').toBe(0);
		expect(both.flared, 'the flare still shows once the brighten is done').toBe(true);
	} finally {
		await ctx.close();
	}
});

test('on: with the wave over, the meter falls back to empty in about 4 s', async ({ browser, world }) => {
	test.setTimeout(60_000);
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=30&extras=hype-meter');
	try {
		await expect.poll(() => level(page), { timeout: 5_000 }).toBeGreaterThan(0.5);
		// The same moment again with no wave (the door's ticker stops), the extra still on.
		await page.request.post('/api/dev/fixture', { data: { at: 'theo', overrides: { extras: 'hype-meter' } } });
		await expect.poll(() => level(page), { timeout: 6_000 }).toBe(0);
	} finally {
		await ctx.close();
	}
});

test('on, reduced motion: the flare appears without moving; the meter still steps', async ({ browser, world }) => {
	test.setTimeout(60_000);
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=30&extras=hype-meter', true);
	try {
		await expect.poll(() => level(page), { timeout: 5_000 }).toBeGreaterThan(0.5);
		const flare = page.locator(FLARE);
		await expect(flare).toBeVisible({ timeout: 8_000 });
		expect(await flare.evaluate((el) => el.getAnimations().length)).toBe(0);
		await expect(flare).toHaveCount(0, { timeout: 3_000 });
	} finally {
		await ctx.close();
	}
});

test('TV-66: a slow frame turns the extra off on this screen; the lane is back to the base fallback', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=30&extras=hype-meter');
	try {
		await expect(page.locator(METER)).toBeVisible();
		// Past the guard's settle, then one 60 ms frame on the TV's main thread, as a decode or a GC would block it.
		await page.waitForTimeout(2_500);
		await page.evaluate(
			() =>
				new Promise<void>((done) =>
					requestAnimationFrame(() => {
						const t = performance.now();
						while (performance.now() - t < 60);
						done();
					})
				)
		);
		await expect(page.locator(METER)).toHaveCount(0, { timeout: 5_000 });
		await expect(page.locator(`${STAGE} .lane .foot svg`)).toHaveCount(1);
	} finally {
		await ctx.close();
	}
});

// ENC-TVX-105 with `dense-cheers` (ENC-TVX-103) also on (DL-BLD-51): 5 layers, 6 animations and 2 cheer slots, the
// flare taking one of the two. A cheer slot is a fountain group in flight or the flare.
test('on with dense-cheers: ≤ 5 layers, ≤ 6 animations and ≤ 2 cheer slots, the flare taking one', async ({
	browser,
	world
}) => {
	test.setTimeout(90_000);
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=30&extras=dense-cheers,hype-meter');
	try {
		await expect(page.locator(METER)).toBeVisible();
		await expect(page.locator(`${STAGE} .lane [data-fountain="group"]`).first()).toBeVisible({ timeout: 8_000 });
		const slots = page.evaluate(
			() =>
				new Promise<{ maxSlots: number; flared: boolean; groupsWithFlare: number }>((done) => {
					const lane = document.querySelector('[data-screen="T-04"] .lane')!;
					const out = { maxSlots: 0, flared: false, groupsWithFlare: 0 };
					const start = performance.now();
					const look = () => {
						const groups = lane.querySelectorAll('[data-fountain="group"]').length;
						const flare = lane.querySelector('[data-hype="flare"]') ? 1 : 0;
						out.maxSlots = Math.max(out.maxSlots, groups + flare);
						if (flare) {
							out.flared = true;
							out.groupsWithFlare = Math.max(out.groupsWithFlare, groups);
						}
						if (performance.now() - start < 10_000) setTimeout(look, 50);
						else done(out);
					};
					look();
				})
		);
		// The budget samples the layer tree through the same window: base T-04 plus the fountain's allowance (the
		// meter's own is 0 animations, and its layer is the one the fountain's 5 already counts, DL-BLD-51).
		const budget = await tvBudget(page, {
			...screenBudget('T-04'),
			extra: { maxLayers: 1, maxAnimations: 2 },
			sampleMs: 8_000
		});
		const s = await slots;
		expect(budget).toEqual([]);
		expect(s.maxSlots).toBeLessThanOrEqual(2);
		expect(s.flared, 'the flare fired inside the window').toBe(true);
		expect(s.groupsWithFlare, 'with the flare up, one group at most').toBeLessThanOrEqual(1);
	} finally {
		await ctx.close();
	}
});
