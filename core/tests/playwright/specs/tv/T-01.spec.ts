// T-01 Attract (#2106, screens/tv/T-01 §11): the layout at 960 × 540, the text fit over every state, crowd and
// host, the hum rule, the QR, the joined and expired holds, the full room, the D-pad, the budgets and an idle screen
// that schedules no frames. The throttled traces are tv-perf/T-01.perf.ts.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { caseName, tvBudget, tvMatrix, tvQuality } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { screenBudget } from '../../world/tv-budgets';
import { openTvRoom, type TvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const T01 = TV_SCREENS.find((s) => s.id === 'T-01')!;
const attract = (page: Page) => page.locator('.attract');
const rect = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { x: r.x, y: r.y, w: r.width, h: r.height };
		});
const px = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

/** Every infinite animation on the page: what it animates and whose it is. */
const loops = (page: Page) =>
	page.evaluate(() =>
		document
			.getAnimations()
			.filter((a) => (a.effect as KeyframeEffect).getComputedTiming().iterations === Infinity)
			.map((a) => {
				const fx = a.effect as KeyframeEffect;
				const el = fx.target as Element;
				return {
					who: `${el.className.toString().split(' ')[0]}${fx.pseudoElement ?? ''}`,
					props: [...new Set(fx.getKeyframes().flatMap((k) => Object.keys(k)))].filter(
						(p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p)
					)
				};
			})
	);
const running = (page: Page) =>
	page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);

/** Waits out the holds a just-opened TV starts: its socket's real room, then the fixture again, are a new code and a
 *  new newest arrival to the screen. */
const settled = (tv: TvRoom) => expect(attract(tv.page)).toHaveAttribute('data-state', 'default', { timeout: 6_000 });

/** The state a run lands in: the box starting wins, then a full room (crowd20 is at its cap), then the code. A
 *  default or joined run can show "Joined": a new crowd is a new newest arrival. */
const expected = (name: string, crowd: string) =>
	name === 'waiting'
		? 'waiting'
		: name === 'full' || crowd === 'crowd20'
			? 'full'
			: name === 'expired'
				? 'expired'
				: /^(default|joined)$/;

/** Opens the TV on the doors, then moves the room on to `state`, so the screen's holds see the change. */
async function at(tv: TvRoom, state: string, crowd: Parameters<TvRoom['load']>[0] = 'doors', host = 'none') {
	await tv.load(crowd, 'T-01', { host });
	await expect(tv.root).toHaveAttribute('data-screen', 'T-01');
	return tv.load(crowd, state, { host });
}

test('T-01-AT-01: the plate at 48 × 288, centred in the safe frame; the copy at 384; 96 / 48 / 24 px', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors' });
	try {
		await settled(tv);
		const plate = await rect(tv.page, '.plate');
		expect(Math.abs(plate.x - 48)).toBeLessThanOrEqual(1);
		expect(Math.abs(plate.w - 288)).toBeLessThanOrEqual(1);
		expect(Math.abs(plate.h - 288)).toBeLessThanOrEqual(1);
		expect(Math.abs(plate.y + plate.h / 2 - (27 + 513) / 2)).toBeLessThanOrEqual(2);
		expect(Math.abs((await rect(tv.page, '.copy')).x - 384)).toBeLessThanOrEqual(1);
		expect(await px(tv.page, '.hero .word')).toBeCloseTo(96, 1);
		expect(await px(tv.page, '.code')).toBeCloseTo(48, 1);
		expect(await px(tv.page, '.live')).toBeCloseTo(24, 1);
		await tv.page.screenshot({ path: testInfo.outputPath('t01-default-960.png') });
	} finally {
		await tv.close();
	}
});

test('T-01-AT-02: every state, crowd and host fits; the hero, code and QR always show', async ({
	world,
	browser
}, testInfo) => {
	test.setTimeout(240_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors' });
	await watchQuality(tv.page);
	try {
		const failures: string[] = [];
		for (const { state, at: crowd, c } of tvRuns(T01)) {
			await at(tv, state.state!, crowd, c.host);
			await expect(attract(tv.page)).toHaveAttribute('data-state', expected(state.name, crowd));
			const where = `${state.name} at ${caseName(c)}`;
			for (const f of await tvQuality(tv.page)) failures.push(`${where}: ${f}`);
			for (const sel of ['.hero', '.code', '.plate'])
				if (!(await tv.page.locator(sel).first().isVisible())) failures.push(`${where}: ${sel} is hidden`);
			if (crowd === 'crowd20' && c.host === 'alex' && state.name === 'default')
				await tv.page.screenshot({ path: testInfo.outputPath('t01-crowd20-host.png') });
		}
		expect(failures, failures.join('\n')).toEqual([]);
	} finally {
		await tv.close();
	}
});

test('T-01-AT-03, AT-04, AT-07, AT-09: each state its loops, the QR plain, the full room, the budgets', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', motion: 'no-preference' });
	try {
		await settled(tv);
		for (const s of T01.states) {
			await at(tv, s.state!);
			const mode = s.name === 'joined' ? 'joined' : s.name;
			await expect(attract(tv.page)).toHaveAttribute('data-state', mode);
			// AT-03 (§4, §5): the halo hums while the door is open, the spinner turns while it isn't; nothing else loops.
			const open = mode === 'default' || mode === 'joined';
			const l = await loops(tv.page);
			expect(l, `${mode}: ${JSON.stringify(l)}`).toEqual([
				open ? { who: 'word::before', props: ['opacity'] } : { who: 'spin', props: ['transform'] }
			]);
			expect(await running(tv.page)).toBeLessThanOrEqual(3);
			// AT-04: one path; paper behind it; no shadow, filter or fade on the code or its plate.
			expect(await tv.page.locator('.plate .qr path').count()).toBe(1);
			const qr = await tv.page.locator('.plate').evaluate((plate) => {
				const svg = plate.querySelector('svg')!;
				const look = (el: Element) => {
					const cs = getComputedStyle(el);
					return { shadow: cs.boxShadow, filter: cs.filter, opacity: cs.opacity };
				};
				const paper = getComputedStyle(document.documentElement).getPropertyValue('--enc-color-text-primary');
				return { plate: look(plate), svg: look(svg), bg: getComputedStyle(plate).backgroundColor, paper };
			});
			for (const look of [qr.plate, qr.svg]) expect(look).toEqual({ shadow: 'none', filter: 'none', opacity: '1' });
			expect(qr.paper.trim().length).toBeGreaterThan(0);
			// AT-09 (§8): ≤ 120 nodes, ≤ 3 layers and ≤ 3 running animations in every state.
			expect(await tvBudget(tv.page, { ...T01.budget, sampleMs: 300 }), mode).toEqual([]);
			await tv.page.screenshot({ path: testInfo.outputPath(`t01-${s.name}-960.png`) });
		}
		// AT-07: the hero alone says full (#4830): no sign, the plate's icon with no word; and the server's cap.
		await at(tv, 'T-01,T-01/full');
		await expect(tv.page.locator('.sign')).toHaveCount(0);
		await expect(tv.page.locator('.ovl')).toHaveText('');
		await expect(tv.page.locator('.live .line')).toHaveText('20 phones in');
	} finally {
		await tv.close();
	}
});

test('T-01-AT-05: a join shows "Joined" and the newcomer at once, for 2 s; a second join restarts it', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'doors',
		// Each change of the screen's state, timed in the page.
		init: () => {
			const w = window as unknown as { __t01: { state: string; at: number }[] };
			w.__t01 = [];
			new MutationObserver(() => {
				const s = document.querySelector('.attract')?.getAttribute('data-state');
				if (s && w.__t01.at(-1)?.state !== s) w.__t01.push({ state: s, at: Date.now() });
			}).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-state'], childList: true });
		}
	});
	const changes = () => tv.page.evaluate(() => (window as unknown as { __t01: { state: string; at: number }[] }).__t01);
	try {
		await settled(tv);
		const before = (await changes()).length;
		const heard = await tv.load('doors', 'T-01/joined');
		await expect(attract(tv.page)).toHaveAttribute('data-state', 'joined');
		await expect(tv.page.locator('.arriving .name')).toHaveText('Theo');
		await expect(tv.page.locator('.ovl')).toHaveText('Joined');
		await expect(attract(tv.page)).toHaveAttribute('data-state', 'default', { timeout: 4_000 });
		// Counted from the load, not from when this side heard the frame: the page can draw it a few ms sooner.
		const one = (await changes()).slice(before);
		expect(
			one.map((c) => c.state),
			JSON.stringify({ heard, one })
		).toEqual(['joined', 'default']);
		const [on, off] = [one[0]!, one[1]!];
		expect(on.at - heard).toBeLessThanOrEqual(250);
		expect(Math.abs(off.at - on.at - 2_000)).toBeLessThanOrEqual(100);

		// Two more joins 1 s apart (Guest 3, then Guest 4): one flourish, the newest person, ending 2 s after the second.
		const first = await tv.load('doors', 'T-01/joined,T-01/joined');
		await tv.page.waitForTimeout(1_000 - (Date.now() - first));
		const second = await tv.load('doors', 'T-01/joined,T-01/joined,T-01/joined');
		await expect(tv.page.locator('.arriving .name')).toHaveText('Guest 4');
		await expect(attract(tv.page)).toHaveAttribute('data-state', 'default', { timeout: 4_000 });
		const two = (await changes()).filter((c) => c.at > off.at);
		expect(two.filter((c) => c.state === 'joined')).toHaveLength(1);
		const end = two.find((c) => c.state === 'default')!;
		expect(Math.abs(end.at - second - 2_000)).toBeLessThanOrEqual(150);
	} finally {
		await tv.close();
	}
});

test('T-01-AT-06: a new code strikes the old one under "Code expired" for 4 s, then shows the new code', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors' });
	try {
		await settled(tv);
		const qrBefore = await tv.page.locator('.plate .qr path').getAttribute('d');
		// #5977: the 4 s is counted on the page's own clock, held still, so a busy runner can neither shorten nor
		// stretch it: still struck at 3.999 s, the new code at 4 s.
		await tv.page.clock.install();
		await tv.page.clock.pauseAt(await tv.page.evaluate(() => Date.now() + 1_000));
		await tv.load('doors', 'T-01/expired');
		await expect(attract(tv.page)).toHaveAttribute('data-state', 'expired');
		// The fixture's expired code is the prototype's, FERN 17 (`EXPIRED_CODE`); the new one is REED 17.
		await expect(tv.page.locator('.code s')).toHaveText('FERN 17');
		await expect(tv.page.locator('.ovl')).toHaveText('Code expired');
		// The old code is shown nowhere else.
		expect((await tv.page.locator('[data-tv-root]').innerText()).split('FERN 17')).toHaveLength(2);
		await tv.page.clock.runFor(3_999);
		await expect(tv.page.locator('.code s')).toHaveText('FERN 17');
		await tv.page.clock.runFor(1);
		await expect(tv.page.locator('.code')).toHaveText('REED 17');
		await tv.page.clock.resume();
		await expect(attract(tv.page)).toHaveAttribute('data-state', 'default');
		expect(await tv.page.locator('.plate .qr path').getAttribute('d')).not.toBe(qrBefore);
		expect(await tv.page.locator('[data-tv-root]').innerText()).not.toContain('PINE 42');
	} finally {
		await tv.close();
	}
});

test('T-01-AT-08: nothing takes focus, and the arrows and Enter change nothing', async ({ world, browser }) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors' });
	try {
		const focusable = await tv.page.evaluate(
			() =>
				document.querySelectorAll(
					'[data-tv-root] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))'
				).length
		);
		expect(focusable).toBe(0);
		const before = await tv.page.locator('[data-tv-root]').innerHTML();
		for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']) await tv.page.keyboard.press(key);
		expect(await tv.page.locator('[data-tv-root]').innerHTML()).toBe(before);
		expect(await tv.page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
	} finally {
		await tv.close();
	}
});

test('T-01-AT-11: resting on the default state schedules no animation frame for 10 s', async ({ world, browser }) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'doors',
		motion: 'no-preference',
		// Counts every requestAnimationFrame the page asks for, frame.ts's included.
		init: () => {
			const w = window as unknown as { __raf: number };
			w.__raf = 0;
			const raf = window.requestAnimationFrame.bind(window);
			window.requestAnimationFrame = (cb) => (w.__raf++, raf(cb));
		}
	});
	try {
		await settled(tv);
		// Let the last fit pass and the faces settle.
		await tv.page.waitForTimeout(1_000);
		const from = await tv.page.evaluate(() => (window as unknown as { __raf: number }).__raf);
		await tv.page.waitForTimeout(10_000);
		expect(await tv.page.evaluate(() => (window as unknown as { __raf: number }).__raf)).toBe(from);
		// The hum still runs: on the compositor, not the main thread.
		expect((await loops(tv.page)).map((l) => l.who)).toEqual(['word::before']);
	} finally {
		await tv.close();
	}
});

// Every case the paint guards and the fit walk, so a T-01 run is named the way paint-guards.spec.ts names it.
test('T-01 is registered with its §12.1a row and runs over every crowd and host', () => {
	expect(T01.budget).toEqual(screenBudget('T-01'));
	expect(tvRuns(T01)).toHaveLength(T01.states.length * tvMatrix().length);
});
