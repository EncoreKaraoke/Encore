// ENC-TVX-103 (D-48 `dense-cheers`, 04 §12.1, DL-BLD-51): the cheer fountain on T-04's cheer lane, on a fixture
// build with `?extras=dense-cheers` (the fixture TV's map, from loopback) and `reactions=30` (TVS-40: the door sends
// the song's newest 8 bursts every second, all new each time). The traces are
// tests/playwright/specs/tv-perf/extras/dense-cheers.perf.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });
const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';
const GROUP = `${STAGE} .lane [data-fountain="group"]`;

/** The built chunk of the `dense-cheers` render path, off the client manifest. */
function fountainChunk(): string {
	const manifest = JSON.parse(
		readFileSync(join(process.cwd(), '.svelte-kit/output/client/.vite/manifest.json'), 'utf8')
	);
	return (manifest['src/lib/tv/extras/dense-cheers/Fountain.svelte'] as { file: string }).file;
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

/** Samples the lane every 50 ms for `ms`: chips in flight, groups animating, reaction elements, and each group
 *  animation's properties, timing and easing. */
const sampleLane = (page: Page, ms: number) =>
	page.evaluate(
		(ms) =>
			new Promise<{
				maxChips: number;
				maxGroups: number;
				maxElements: number;
				maxMoving: number;
				anims: { props: string[]; iterations: number; easing: string }[];
			}>((done) => {
				const lane = document.querySelector('[data-screen="T-04"] .lane')!;
				const out = { maxChips: 0, maxGroups: 0, maxElements: 0, maxMoving: 0, anims: [] as never[] };
				const seen = new Set<Animation>();
				const start = performance.now();
				const look = () => {
					const groups = [...lane.querySelectorAll('[data-fountain="group"]')];
					const chips = lane.querySelectorAll('.chip').length;
					const moving = lane.getAnimations({ subtree: true }).filter((a) => a.playState === 'running');
					out.maxChips = Math.max(out.maxChips, chips);
					out.maxGroups = Math.max(out.maxGroups, groups.length);
					out.maxElements = Math.max(out.maxElements, chips + groups.length);
					out.maxMoving = Math.max(out.maxMoving, moving.length);
					for (const g of groups)
						for (const a of g.getAnimations()) {
							if (seen.has(a)) continue;
							seen.add(a);
							const fx = a.effect as KeyframeEffect;
							const props = new Set(fx.getKeyframes().flatMap((k) => Object.keys(k)));
							for (const k of ['offset', 'computedOffset', 'easing', 'composite']) props.delete(k);
							(out.anims as unknown[]).push({
								props: [...props].sort(),
								iterations: fx.getComputedTiming().iterations,
								easing: fx.getTiming().easing
							});
						}
					if (performance.now() - start < ms) setTimeout(look, 50);
					else done(out);
				};
				look();
			}),
		ms
	);

test("off (the default): the lane flies one chip at a time, and the extra's code is never fetched", async ({
	browser,
	world
}) => {
	const { ctx, page, fetched } = await open(browser, world.baseURL, 'at=theo&reactions=30');
	try {
		await expect(page.locator(`${STAGE} .lane .chip`).first()).toBeVisible({ timeout: 8_000 });
		const s = await sampleLane(page, 3_000);
		expect(s.maxGroups).toBe(0);
		expect(s.maxChips).toBe(1);
		expect(fetched).not.toContain(`/${fountainChunk()}`);
	} finally {
		await ctx.close();
	}
});

test('on, 30 bursts a second: ≤ 6 chips in flight in ≤ 2 groups, ≤ 8 reaction elements, each group one linear transform-and-opacity flight', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const { ctx, page, fetched } = await open(browser, world.baseURL, 'at=theo&reactions=30&extras=dense-cheers');
	try {
		await expect(page.locator(GROUP).first()).toBeVisible({ timeout: 8_000 });
		expect(fetched).toContain(`/${fountainChunk()}`);
		const s = await sampleLane(page, 6_000);
		expect(s.maxChips).toBeLessThanOrEqual(6);
		expect(s.maxGroups).toBeLessThanOrEqual(2);
		expect(s.maxElements).toBeLessThanOrEqual(8);
		// It is the fountain: more than one chip rose at once, and two groups flew together at some point.
		expect(s.maxChips).toBeGreaterThan(1);
		expect(s.maxGroups).toBe(2);
		expect(s.maxMoving).toBeLessThanOrEqual(2);
		expect(s.anims.length).toBeGreaterThan(1);
		for (const a of s.anims) expect(a).toEqual({ props: ['opacity', 'transform'], iterations: 1, easing: 'linear' });
		// No base chip flies beside the fountain.
		await expect(page.locator(`${STAGE} .lane .chip.flight`)).toHaveCount(0);
	} finally {
		await ctx.close();
	}
});

test('on, late at night: no groups rise; the lane keeps its foot', async ({ browser, world }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=30&phase=late&extras=dense-cheers');
	try {
		await page.waitForTimeout(3_000);
		await expect(page.locator(GROUP)).toHaveCount(0);
		await expect(page.locator(`${STAGE} .lane .chip`)).toHaveCount(0);
		await expect(page.locator(`${STAGE} .lane .foot svg`)).toHaveCount(1);
	} finally {
		await ctx.close();
	}
});

test('on, reduced motion: the base lane, no fountain, and its code is never fetched', async ({ browser, world }) => {
	const { ctx, page, fetched } = await open(browser, world.baseURL, 'at=theo&reactions=30&extras=dense-cheers', true);
	try {
		await expect(page.locator(`${STAGE} .lane .chip`).first()).toBeVisible({ timeout: 8_000 });
		const s = await sampleLane(page, 3_000);
		expect([s.maxGroups, s.maxChips]).toEqual([0, 1]);
		expect(fetched).not.toContain(`/${fountainChunk()}`);
	} finally {
		await ctx.close();
	}
});

test('TV-66: a slow frame turns the extra off on this screen; the lane is back to one chip at a time', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=30&extras=dense-cheers');
	try {
		await expect(page.locator(GROUP).first()).toBeVisible({ timeout: 8_000 });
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
		await expect(page.locator(GROUP)).toHaveCount(0, { timeout: 5_000 });
		await expect(page.locator(`${STAGE} .lane .chip.flight`).first()).toBeVisible({ timeout: 8_000 });
		await expect(page.locator(`${STAGE} .lane .foot svg`)).toHaveCount(1);
	} finally {
		await ctx.close();
	}
});
