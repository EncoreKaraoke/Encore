// ENC-TVX-102 (D-48 `glow-flicker`, 04 §12.1, TVS-10b, TVS-28c): the tube flicker on T-01's Joined plate and chip,
// T-02's newcomer bubble, T-03's singer dot ring, T-04's lit ring and T-10/T-11's halo, on a fixture build with
// `?extras=glow-flicker`. The traces are tests/playwright/specs/tv-perf/extras/glow-flicker.perf.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { openTvRoom } from '../../world/tv-room';
import { tvBudget } from '../../world/tv';
import { screenBudget } from '../../world/tv-budgets';
import { recordSent, sentOf, slowFrames } from '../../world/tv-extra-off';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const ON = { extras: 'glow-flicker' };

/** The built chunk of the `glow-flicker` render path, off the client manifest. */
function flickerChunk(): string {
	const manifest = JSON.parse(
		readFileSync(join(process.cwd(), '.svelte-kit/output/client/.vite/manifest.json'), 'utf8')
	);
	return (manifest['src/lib/tv/extras/glow-flicker/flicker.ts'] as { file: string }).file;
}
const fetchedChunk = (page: Page) =>
	page.evaluate(
		(chunk) => performance.getEntriesByType('resource').some((e) => new URL(e.name).pathname === `/${chunk}`),
		flickerChunk()
	);

/** The flicker runs now: each 1.2 s opacity-only run on the page, with what it is on. Not the scene's own flicker-on
 *  at a screen change (#3857), which is the base's, not this extra's. */
const flickers = (page: Page) =>
	page.evaluate(() =>
		document
			.getAnimations()
			.filter((a) => Number(a.effect?.getComputedTiming().duration) === 1200)
			.filter((a) => !((a.effect as KeyframeEffect | null)?.target as Element | null)?.matches('main.scene'))
			.map((a) => {
				const fx = a.effect as KeyframeEffect;
				const props = new Set(fx.getKeyframes().flatMap((k) => Object.keys(k)));
				for (const k of ['offset', 'computedOffset', 'easing', 'composite']) props.delete(k);
				const el = fx.target as Element;
				return {
					on: el.closest('[data-region="dots"]')
						? 'dots'
						: el.closest('.arriving')
							? 'chip'
							: el.closest('.mount')
								? 'plate'
								: el.closest('[data-bubble]')
									? 'newcomer'
									: el.closest('[data-band-chip]')
										? 'ring'
										: el.classList.contains('word')
											? 'halo'
											: el.className,
					pseudo: fx.pseudoElement,
					props: [...props],
					iterations: fx.getComputedTiming().iterations
				};
			})
			.filter((f) => f.props.length === 1 && f.props[0] === 'opacity')
	);

/** Each flicker's computed opacity at these times into it (the runs are paused there). */
const opacityAt = (page: Page, ms: number[]) =>
	page.evaluate(
		(ms) =>
			document
				.getAnimations()
				.filter((a) => Number(a.effect?.getComputedTiming().duration) === 1200)
				.filter((a) => !((a.effect as KeyframeEffect | null)?.target as Element | null)?.matches('main.scene'))
				.map((a) => {
					const fx = a.effect as KeyframeEffect;
					a.pause();
					return ms.map((t) => {
						a.currentTime = t;
						return getComputedStyle(fx.target as Element, fx.pseudoElement).opacity;
					});
				}),
		ms
	);

test('T-01 joined, on: the Joined plate and the chip flicker once each; ≤ 4 layers while they do', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', overrides: ON, motion: 'no-preference' });
	try {
		await tv.load('doors', 'T-01/joined', ON);
		await expect(tv.page.locator('.attract')).toHaveAttribute('data-state', 'joined');
		await expect
			.poll(async () => (await flickers(tv.page)).map((f) => f.on).sort(), { timeout: 3_000 })
			.toEqual(['chip', 'plate']);
		for (const f of await flickers(tv.page)) expect(f).toMatchObject({ props: ['opacity'], iterations: 1 });
		expect(await fetchedChunk(tv.page)).toBe(true);
		// T-01 §8, AT-03: ≤ 4 layers with the extra on (base 3 plus 1); animations take the extra's 2 (TVS-28c).
		expect(
			await tvBudget(tv.page, { ...screenBudget('T-01'), extra: { maxLayers: 1, maxAnimations: 2 }, sampleMs: 900 })
		).toEqual([]);
	} finally {
		await tv.close();
	}
});

test('T-02 newcomer, on: the newcomer bubble flickers once, in the flourish slot; ≤ 4 layers while it does', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'theo',
		state: 'T-02/open',
		overrides: { ...ON, people: '7' },
		motion: 'no-preference'
	});
	try {
		// Sam, the eighth, comes in (the fixture's `T-02/join` adds nobody: #2852).
		await tv.load('theo', 'T-02/open', { ...ON, people: '8' });
		await expect.poll(async () => (await flickers(tv.page)).map((f) => f.on), { timeout: 3_000 }).toEqual(['newcomer']);
		// TVS-28c: over T-02's 4 the flicker takes the flourish slot, never a fifth layer.
		expect(await tvBudget(tv.page, { ...screenBudget('T-02'), sampleMs: 900 })).toEqual([]);
	} finally {
		await tv.close();
	}
});

test('T-03, on: the singer dot ring flickers once as the screen arrives', async ({ browser, world }) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'arrive',
		state: 'T-02/open',
		overrides: ON,
		motion: 'no-preference'
	});
	try {
		await tv.load('crowd3', 'T-03', ON);
		await expect.poll(async () => (await flickers(tv.page)).map((f) => f.on), { timeout: 3_000 }).toEqual(['dots']);
		// #5006: the ring's own layer, never the dot inside it.
		const on = await tv.page.evaluate(() =>
			document
				.getAnimations()
				.filter((a) => Number(a.effect?.getComputedTiming().duration) === 1200)
				.map((a) => a.effect as KeyframeEffect)
				.filter((fx) => !(fx.target as Element).matches('main.scene'))
				.map((fx) => [(fx.target as Element).className, fx.pseudoElement])
		);
		expect(on).toEqual([[expect.stringContaining('ring'), '::before']]);
		// The steps are per keyframe: lit at 200 ms, dim at 300 ms, lit at 800 ms (not held dark for the whole run).
		expect(await opacityAt(tv.page, [200, 300, 800])).toEqual([['1', '0.2', '1']]);
	} finally {
		await tv.close();
	}
});

// A stage the TV opens on (a reload, a first load) has no scene change: the ring's own flicker is its arrival.
test("T-04, on, a direct load: the singer's lit ring flickers once, in the flourish slot; ≤ 4 layers", async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', overrides: ON, motion: 'no-preference' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-04');
		await expect.poll(async () => (await flickers(tv.page)).map((f) => f.on), { timeout: 3_000 }).toEqual(['ring']);
		for (const f of await flickers(tv.page)) expect(f).toMatchObject({ props: ['opacity'], iterations: 1 });
		// TVS-28c: over T-04's 4 the flicker takes the flourish slot, never a fifth layer.
		expect(await tvBudget(tv.page, { ...screenBudget('T-04'), sampleMs: 900 })).toEqual([]);
		// Once: after its 1.2 s the ring is lit and still at full strength.
		await expect.poll(async () => (await flickers(tv.page)).length, { timeout: 3_000 }).toBe(0);
		await expect(tv.page.locator('[data-band-chip]')).toHaveCSS('opacity', '1');
	} finally {
		await tv.close();
	}
});

// #3857: a stage arriving through a scene change flickers on as a whole, and that flicker is T-04's one flourish
// (TVS-28b), so the ring doesn't flicker a second time beside it; it is lit at full once the scene is.
test('T-04, on, through a scene change: the scene flickers on and the ring stays lit, no second flicker', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'arrive',
		state: 'T-02/open',
		overrides: ON,
		motion: 'no-preference'
	});
	try {
		await tv.load('theo', undefined, ON);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-04');
		await expect(tv.root).toHaveAttribute('data-entering', '');
		const scene = await tv.root.evaluate((el) => el.getAnimations().map((a) => (a as CSSAnimation).animationName));
		expect(
			scene.some((n) => n.endsWith('flicker-on')),
			'the scene flickers on'
		).toBe(true);
		for (let i = 0; i < 6; i++) {
			expect(await flickers(tv.page), 'a ring flicker beside the scene').toEqual([]);
			await tv.page.waitForTimeout(250);
		}
		await expect(tv.page.locator('[data-band-chip]')).toHaveCSS('opacity', '1');
	} finally {
		await tv.close();
	}
});

for (const [name, overrides, motion] of [
	['off (the default)', {}, 'no-preference'],
	['on, reduced motion', ON, 'reduce']
] as const)
	test(`T-04, ${name}: the lit ring is lit and still, and no flicker code is fetched`, async ({ browser, world }) => {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'arrive', state: 'T-02/open', overrides, motion });
		try {
			await tv.load('theo', undefined, overrides);
			await expect(tv.root).toHaveAttribute('data-screen', 'T-04');
			await tv.page.waitForTimeout(500);
			expect(await flickers(tv.page)).toEqual([]);
			expect(await fetchedChunk(tv.page)).toBe(false);
			await expect(tv.page.locator('[data-band-chip]')).toHaveCSS('opacity', '1');
		} finally {
			await tv.close();
		}
	});

for (const [at, state] of [
	['arrive', 'T-10'],
	['doors', 'T-11']
] as const)
	test(`${state}, on: the sign's halo flickers once over its hum as the screen arrives`, async ({ browser, world }) => {
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'arrive',
			state: 'T-02/open',
			overrides: ON,
			motion: 'no-preference'
		});
		try {
			await tv.load(at, state, ON);
			await expect
				.poll(async () => (await flickers(tv.page)).map((f) => `${f.on}${f.pseudo}`), { timeout: 3_000 })
				.toEqual(['halo::before']);
		} finally {
			await tv.close();
		}
	});

test('off (the default): T-01 joined is lit and still, and no flicker code is fetched', async ({ browser, world }) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', motion: 'no-preference' });
	try {
		await tv.load('doors', 'T-01/joined');
		await expect(tv.page.locator('.attract')).toHaveAttribute('data-state', 'joined');
		await expect(tv.page.locator('.arriving')).toBeVisible();
		await tv.page.waitForTimeout(500);
		expect(await flickers(tv.page)).toEqual([]);
		expect(await fetchedChunk(tv.page)).toBe(false);
	} finally {
		await tv.close();
	}
});

test('on, reduced motion: T-01 joined is lit and still, and no flicker code is fetched', async ({ browser, world }) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', overrides: ON, motion: 'reduce' });
	try {
		await tv.load('doors', 'T-01/joined', ON);
		await expect(tv.page.locator('.arriving')).toBeVisible();
		await tv.page.waitForTimeout(500);
		expect(await flickers(tv.page)).toEqual([]);
		expect(await fetchedChunk(tv.page)).toBe(false);
	} finally {
		await tv.close();
	}
});

// D-48: a burst extra is blamed only while it draws. T-01's glow is lit and still here, so a slow frame is not the
// flicker's (unit: frame-guard.test.ts), and the join that comes next still flickers.
test('TV-66: a slow frame on T-01 between flickers leaves the extra on, and the next join flickers', async ({
	browser,
	world
}) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'doors',
		overrides: ON,
		motion: 'no-preference',
		init: recordSent
	});
	try {
		// Past the guard's settle, then three 60 ms frames on the TV's main thread.
		await tv.page.waitForTimeout(2_500);
		await slowFrames(tv.page);
		await tv.page.waitForTimeout(1_000);
		expect(await sentOf(tv.page)).toEqual([]);
		await tv.load('doors', 'T-01/joined', ON);
		await expect(tv.page.locator('.arriving')).toBeVisible();
		await expect.poll(async () => (await flickers(tv.page)).length).toBeGreaterThan(0);
	} finally {
		await tv.close();
	}
});
