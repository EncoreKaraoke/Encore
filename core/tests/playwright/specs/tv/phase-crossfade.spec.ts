// ENC-TVX-104 (D-48 `phase-crossfade`, 04 §12.1, TV-52, TV-26): the 8 s two-layer night-phase crossfade on T-09, on
// a fixture build with `?extras=phase-crossfade` (the fixture TV's map, from loopback). The traces are
// tests/playwright/specs/tv-perf/extras/phase-crossfade.perf.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { recordSent, sentOf } from '../../world/tv-extra-off';
import { openTvRoom, type TvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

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

/** Runs `body` on a fresh TV, up to 3 tries. A try that fails after the frame guard turned the extra off on a frame the
 *  test did not make goes again: one real > 50 ms frame of a loaded host's during a fade does that (TV-66 working, not
 *  the fade failing, #4494). A test that makes its own slow frame calls `mine()` just before it. Three such tries in a
 *  row fail, so a fade that is slow every time still does. */
async function triesPastHostHitch(
	testInfo: TestInfo,
	open: () => Promise<TvRoom>,
	body: (tv: TvRoom, mine: () => Promise<void>) => Promise<void>
) {
	for (let n = 1; ; n++) {
		const tv = await open();
		let before: number | null = null;
		try {
			return await body(tv, async () => void (before = (await sentOf(tv.page)).length));
		} catch (e) {
			const sent = await sentOf(tv.page).catch(() => []);
			if ((before ?? sent.length) === 0 || n === 3) throw e;
			const why = `try ${n}: the guard turned the extra off on the host's own frame, ${JSON.stringify(sent[0])}`;
			testInfo.annotations.push({ type: 'host hitch', description: why });
		} finally {
			await tv.close();
		}
	}
}

test('on: two phase layers while the new phase fades in by opacity over 8 s, the accents switched at once; one after', async ({
	browser,
	world
}, testInfo) => {
	test.setTimeout(120_000);
	const open = () =>
		openTvRoom(browser, world.baseURL, {
			at: 'doors',
			state: 'T-09/warmup',
			overrides: ON,
			motion: 'no-preference',
			init: recordSent
		});
	await triesPastHostHitch(testInfo, open, async (tv) => {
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
	});
});

// Off by name (`extras=none`), not by the catalogue's default, so the case holds once the extra graduates (TV-67).
test('off: the base cut with its 320 ms veil, no phase layer, and no crossfade code fetched', async ({
	browser,
	world
}) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'doors',
		state: 'T-09/warmup',
		motion: 'no-preference',
		overrides: { extras: 'none' }
	});
	try {
		await expect(card(tv.page)).toHaveAttribute('data-phase-card', 'warmup');
		await tv.load('doors', 'T-09/peak', { extras: 'none' });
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

/** One 60 ms frame on the TV's main thread, as a decode or a GC would block it. */
const slowFrame = (page: Page) =>
	page.evaluate(
		() =>
			new Promise<void>((done) =>
				requestAnimationFrame(() => {
					const t = performance.now();
					while (performance.now() - t < 60);
					done();
				})
			)
	);

// TV-66 on a screen with no frame callbacks (T-09, 0 rAF users): while an extra is on, the guard keeps `frame.ts`'s one
// chain running to sample it (the ruling on #3062). D-48 (#4353): the fade is a burst, blamed only while it runs.
test('TV-66: a slow frame between fades leaves the extra on; one during a fade turns it off, and the base cut is back', async ({
	browser,
	world
}, testInfo) => {
	test.setTimeout(120_000);
	const open = () =>
		openTvRoom(browser, world.baseURL, {
			at: 'doors',
			state: 'T-09/warmup',
			overrides: ON,
			motion: 'no-preference',
			init: recordSent
		});
	await triesPastHostHitch(testInfo, open, async (tv, mine) => {
		await expect.poll(async () => (await layers(tv.page)).count, { timeout: 5_000 }).toBe(1);
		// Past the guard's settle, with no fade running: not the extra's frame.
		await tv.page.waitForTimeout(2_500);
		await slowFrame(tv.page);
		await tv.page.waitForTimeout(1_000);
		expect((await layers(tv.page)).count).toBe(1);
		// The next change still fades; a slow frame during it turns the extra off.
		await tv.load('doors', 'T-09/peak', ON);
		await expect(card(tv.page)).toHaveAttribute('data-phase-card', 'peak');
		expect((await layers(tv.page)).count).toBe(2);
		// Past the settle the new phase re-arms, still inside the 8 s fade.
		await tv.page.waitForTimeout(2_500);
		expect((await layers(tv.page)).count).toBe(2);
		await mine();
		await slowFrame(tv.page);
		await expect.poll(async () => (await layers(tv.page)).count, { timeout: 5_000 }).toBe(0);
		await tv.load('doors', 'T-09/late', ON);
		await expect(card(tv.page)).toHaveAttribute('data-phase-card', 'late');
		expect((await layers(tv.page)).count).toBe(0);
		await expect(tv.page.locator('.veil')).toHaveCount(0, { timeout: 2_000 });
	});
});
