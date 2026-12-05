// ENC-TVX-104 (D-48 `phase-crossfade`, 04 §12.1, TV-52, TV-26): the 8 s two-layer night-phase crossfade on T-09, on
// a fixture build with `?extras=phase-crossfade` (the fixture TV's map, from loopback). The traces are
// tests/playwright/specs/tv-perf/extras/phase-crossfade.perf.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const ON = { extras: 'phase-crossfade' };
const card = (page: Page) => page.locator('.phase');

/** The built chunk of the `phase-crossfade` render path, off the client manifest. */
function crossfadeChunk(): string {
	const manifest = JSON.parse(
		readFileSync(join(process.cwd(), '.svelte-kit/output/client/.vite/manifest.json'), 'utf8')
	);
	return (manifest['src/lib/tv/extras/phase-crossfade/PhaseCrossfade.svelte'] as { file: string }).file;
}
/** Whether the page has fetched the chunk since it loaded. */
const fetchedChunk = (page: Page) =>
	page.evaluate(
		(chunk) => performance.getEntriesByType('resource').some((e) => new URL(e.name).pathname === `/${chunk}`),
		crossfadeChunk()
	);

/** The phase layers now, and the fading layer's animations. */
const layers = (page: Page) =>
	page.evaluate(() => {
		const all = [...document.querySelectorAll<HTMLElement>('[data-phase-layer]')];
		return {
			count: all.length,
			phases: all.map((e) => e.dataset.phaseLayer),
			backdropHeld: document.querySelector<HTMLElement>('.backdrop')?.style.backgroundColor ?? '',
			anims: all.flatMap((e) =>
				e.getAnimations().map((a) => {
					const fx = a.effect as KeyframeEffect;
					const props = new Set(fx.getKeyframes().flatMap((k) => Object.keys(k)));
					for (const k of ['offset', 'computedOffset', 'easing', 'composite']) props.delete(k);
					const t = fx.getComputedTiming();
					return { props: [...props], ms: Number(t.duration), iterations: t.iterations };
				})
			),
			veils: document.querySelectorAll('.veil').length,
			framePhase: document.querySelector('[data-tv-root]')?.getAttribute('data-phase')
		};
	});

test('on: two phase layers while the new phase fades in by opacity over 8 s, the accents switched at once; one after', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'doors',
		state: 'T-09/warmup',
		overrides: ON,
		motion: 'no-preference'
	});
	try {
		await expect(card(tv.page)).toHaveAttribute('data-phase-card', 'warmup');
		// Before any change: the backdrop is the one phase layer.
		await expect.poll(async () => (await layers(tv.page)).count, { timeout: 5_000 }).toBe(1);
		expect(await fetchedChunk(tv.page)).toBe(true);
		await tv.load('doors', 'T-09/peak', ON);
		await expect(card(tv.page)).toHaveAttribute('data-phase-card', 'peak');
		const during = await layers(tv.page);
		expect(during.count).toBe(2);
		expect(during.phases).toEqual(['warmup', 'peak']);
		expect(during.backdropHeld).toContain('--enc-phase-warmup-bg');
		expect(during.framePhase).toBe('peak');
		expect(during.anims).toEqual([{ props: ['opacity'], ms: 8_000, iterations: 1 }]);
		expect(during.veils).toBe(0);
		// Still two well into the fade.
		await tv.page.waitForTimeout(4_000);
		expect((await layers(tv.page)).count).toBe(2);
		// After 8 s: one layer, the backdrop, in the new phase's own colour.
		await expect.poll(async () => (await layers(tv.page)).count, { timeout: 6_000 }).toBe(1);
		const after = await layers(tv.page);
		expect(after.phases).toEqual(['peak']);
		expect(after.backdropHeld).toBe('');
		expect(after.anims).toEqual([]);
	} finally {
		await tv.close();
	}
});

test('off (the default): the base cut with its 320 ms veil, no phase layer, and no crossfade code fetched', async ({
	browser,
	world
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', state: 'T-09/warmup', motion: 'no-preference' });
	try {
		await expect(card(tv.page)).toHaveAttribute('data-phase-card', 'warmup');
		await tv.load('doors', 'T-09/peak');
		await expect(card(tv.page)).toHaveAttribute('data-phase-card', 'peak');
		const during = await layers(tv.page);
		expect(during.count).toBe(0);
		await expect(tv.page.locator('.veil')).toHaveCount(0, { timeout: 2_000 });
		expect(await fetchedChunk(tv.page)).toBe(false);
	} finally {
		await tv.close();
	}
});

test('on, reduced motion: the base cut, no phase layer, no crossfade code fetched', async ({ browser, world }) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'doors',
		state: 'T-09/warmup',
		overrides: ON,
		motion: 'reduce'
	});
	try {
		await expect(card(tv.page)).toHaveAttribute('data-phase-card', 'warmup');
		await tv.load('doors', 'T-09/peak', ON);
		await expect(card(tv.page)).toHaveAttribute('data-phase-card', 'peak');
		expect((await layers(tv.page)).count).toBe(0);
		expect(await fetchedChunk(tv.page)).toBe(false);
	} finally {
		await tv.close();
	}
});

// shortcut: TV-66's guard (TvApp, #2942) samples the ticks of `frame.ts`'s one loop, and that loop runs only while a
// callback is registered. T-09 has none (its §8.1 row: 0 rAF users), and this extra is a WAAPI fade that may not add
// one (its budget lists none), so a slow frame on T-09 can't turn it off yet. Reported with the PR; this test is for
// when the guard samples frames on a screen with no rAF users too.
test.fixme('TV-66: a slow frame turns the extra off on T-09; the base veil is back', () => {});
