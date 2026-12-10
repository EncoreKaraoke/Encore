// T-10 Featured crate (#2120, screens/tv/T-10 §11): the layout at 960 × 540, the text fit over every crowd, host and
// font scale, the ready rows, the D-pad, the §12.1a row, and the hum: the one infinite animation, opacity only. The
// throttled trace is tv-perf/T-10.perf.ts; the 10 s hold and the return to T-02 are the server's
// (tests/unit/lib/tv/featured.test.ts, tests/unit/server/tv/holds.test.ts).
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { caseName, tvBudget, tvQuality, TV_SCALES } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { screenBudget } from '../../world/tv-budgets';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const T10 = TV_SCREENS.find((s) => s.id === 'T-10')!;

test('T-10 layout: the left column 616 wide, the QR plate 160, three ready rows 56 tall', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'arrive', state: 'T-10' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-10');
		const box = (sel: string) =>
			tv.page
				.locator(sel)
				.first()
				.evaluate((el) => el.getBoundingClientRect().toJSON());
		const left = await box('.featured .l');
		expect(left.x).toBeCloseTo(48, 0);
		expect(Math.abs(left.width - 616)).toBeLessThanOrEqual(1);
		const qr = await box('.featured .r [data-size="tv-mid"]');
		expect(Math.abs(qr.width - 160)).toBeLessThanOrEqual(1);
		expect(qr.x + qr.width).toBeLessThanOrEqual(960 - 48 + 0.5);
		const rows = tv.page.locator('[data-song-row] [data-idea]');
		await expect(rows).toHaveCount(3);
		for (const r of await rows.all()) {
			expect(Math.abs((await r.boundingBox())!.height - 56)).toBeLessThanOrEqual(1);
			// Every row is ready (the server sends only ready songs), so none says so.
			await expect(r.getByText('Ready')).toHaveCount(0);
		}
		const px = await tv.page.locator('.name [data-size]').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
		expect(px).toBeCloseTo(96, 1);
		await tv.page.screenshot({ path: testInfo.outputPath('t10-belters-960.png') });
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-10 text fit at ×${scale}: every crowd and host fits; the name and a song always show`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(180_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'arrive', scale });
		await watchQuality(tv.page);
		try {
			const failures: string[] = [];
			for (const { state, at, c } of tvRuns(T10).filter((r) => r.c.scale === scale)) {
				await tv.load(at, state.state, { host: c.host });
				await expect(tv.root).toHaveAttribute('data-screen', 'T-10');
				// The rows fill their held boxes a task after the first frame (#3067).
				await expect(tv.page.locator('.featured .hold')).toHaveCount(0);
				const where = `${state.name} at ${caseName(c)}`;
				for (const f of await tvQuality(tv.page)) failures.push(`${where}: ${f}`);
				if (!(await tv.page.locator('.name').isVisible())) failures.push(`${where}: the name is hidden`);
				if (!(await tv.page.locator('[data-song-row]:not([hidden])').count())) failures.push(`${where}: no song`);
				// §3: the name clamps at 2 lines (a line is at most 1.4 em).
				const ems = await tv.page
					.locator('.name [data-size]')
					.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).fontSize));
				if (ems > 2 * 1.4) failures.push(`${where}: the name is ${ems.toFixed(2)} em tall, over 2 lines`);
				// A song's artist is cut only with 3 em to show, never to a lone " - …".
				const lone = await tv.page
					.locator('[data-song-row] [data-idea] .artist')
					.evaluateAll(
						(els) =>
							els.filter(
								(el) =>
									el.checkVisibility() &&
									el.scrollWidth > el.clientWidth + 1 &&
									el.clientWidth < 3 * parseFloat(getComputedStyle(el).fontSize)
							).length
					);
				if (lone) failures.push(`${where}: ${lone} artist(s) shown with under 3 em`);
				if (at === 'crowd20' && c.host === 'alex')
					await tv.page.screenshot({ path: testInfo.outputPath(`t10-${state.name}-crowd20-host-x${scale}.png`) });
			}
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await tv.close();
		}
	});

for (const scale of TV_SCALES)
	test(`T-10 QR column at ×${scale} (#4691): the code clears the host chip, and the address stays in the safe frame`, async ({
		world,
		browser
	}, testInfo) => {
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'crowd20',
			state: 'T-10',
			overrides: { host: 'alex' },
			scale
		});
		try {
			for (const state of ['T-10', 'T-10/long']) {
				await tv.load('crowd20', state, { host: 'alex' });
				await expect(tv.page.locator('.featured .r > .host')).toBeVisible();
				const r = await tv.page.locator('.featured .r').evaluate((col) => {
					const box = (sel: string) => col.querySelector(sel)!.getBoundingClientRect();
					const text = (sel: string) => {
						const range = document.createRange();
						range.selectNodeContents(col.querySelector(sel)!);
						return range.getBoundingClientRect();
					};
					return {
						code: text('.code'),
						codeBox: box('.code'),
						join: text('.join'),
						host: box(':scope > .host'),
						qr: box(':scope > :first-child'),
						col: col.getBoundingClientRect(),
						gap: parseFloat(getComputedStyle(col).rowGap)
					};
				});
				expect(r.code.bottom, `${state}: the code runs into the host chip`).toBeLessThanOrEqual(r.host.top + 0.5);
				// The QR, address and code sit centred in what the chip leaves: the air above them is the air below, less
				// the column's gap before the chip (a scoped margin never reached TvQr's root and left them at the top).
				const above = r.qr.top - r.col.top;
				const below = r.host.top - r.gap - r.codeBox.bottom;
				expect(
					Math.abs(above - below),
					`${state}: the QR group is off centre (${above} above, ${below} below)`
				).toBeLessThanOrEqual(4);
				for (const [k, b] of [
					['join', r.join],
					['code', r.code],
					['host', r.host]
				] as const)
					expect(b.right, `${state}: the ${k} passes the safe frame`).toBeLessThanOrEqual(960 - 48 + 0.5);
				if (process.env.SHOT_DIR)
					await tv.page.screenshot({ path: `${process.env.SHOT_DIR}/t10-${state.slice(5) || 'belters'}-${scale}.png` });
				else await tv.page.screenshot({ path: testInfo.outputPath(`t10-qr-${state.slice(5)}-x${scale}.png`) });
			}
		} finally {
			await tv.close();
		}
	});

for (const scale of TV_SCALES)
	test(`#3067, #3084: T-10 arrives with no layout shift at ×${scale}: the song rows fill the boxes held for them`, async ({
		world,
		browser
	}) => {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'arrive', state: 'T-02/open', scale });
		try {
			// `T-10/long`'s two-line name folds the footer as it arrives (#3084).
			for (const [at, host, state] of [
				['arrive', 'none', 'T-10'],
				['crowd20', 'alex', 'T-10'],
				['arrive', 'none', 'T-10/long']
			] as const) {
				await tv.load(at, 'T-02/open', { host });
				await expect(tv.root).toHaveAttribute('data-screen', 'T-02');
				await tv.page.evaluate(() => {
					const w = window as unknown as {
						__shifts: string[];
						__holds: number[];
						__obs?: { disconnect(): void }[];
					};
					w.__obs?.forEach((o) => o.disconnect());
					w.__shifts = [];
					w.__holds = [];
					// Each held box's height as it goes in: it lives about a frame, so it is caught on insertion.
					const mo = new MutationObserver((records) => {
						for (const r of records)
							for (const n of r.addedNodes)
								if (n instanceof HTMLElement)
									for (const h of [n, ...n.querySelectorAll('.hold')])
										if (h.classList.contains('hold')) w.__holds.push(h.getBoundingClientRect().height);
					});
					mo.observe(document.body, { childList: true, subtree: true });
					const po = new PerformanceObserver((list) => {
						for (const e of list.getEntries() as unknown as { value: number; sources: { node: Node | null }[] }[])
							w.__shifts.push(
								`${e.value.toFixed(4)} ${e.sources.map((s) => (s.node instanceof Element ? s.node.className : '')).join(', ')}`
							);
					});
					po.observe({ type: 'layout-shift' });
					w.__obs = [mo, po];
				});
				await tv.load(at, state, { host });
				await expect(tv.page.locator('[data-song-row] [data-idea]').first()).toBeVisible();
				await expect(tv.page.locator('.featured .hold')).toHaveCount(0);
				await tv.page.waitForTimeout(300);
				const shifts = await tv.page.evaluate(() => (window as unknown as { __shifts: string[] }).__shifts);
				expect(shifts, `${state} ${at} host=${host} ×${scale}`).toEqual([]);
				// The shift observer can't see a wrong box once the column fills the frame (×1.3): check each box against
				// the row that replaced it, within 1 px.
				const holds = await tv.page.evaluate(() => (window as unknown as { __holds: number[] }).__holds);
				const rows = await tv.page
					.locator('[data-song-row]')
					.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
				expect(holds.length, `${state} ${at}: a held box per row`).toBe(rows.length);
				holds.forEach((h, k) =>
					expect(Math.abs(h - rows[k]!), `${state} ${at} row ${k} ×${scale}`).toBeLessThanOrEqual(1)
				);
			}
		} finally {
			await tv.close();
		}
	});

test('T-10 kicker, D-pad and the §12.1a row; the hum is the one infinite animation, opacity only', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'arrive', state: 'T-10', motion: 'no-preference' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-10');
		await expect(tv.page.locator('.kicker')).toHaveText('Picked by Alex');
		// TVS-33: nothing to focus.
		const focusable = await tv.page.evaluate(
			() =>
				document.querySelectorAll(
					'[data-tv-root] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))'
				).length
		);
		expect(focusable).toBe(0);
		expect(await tvBudget(tv.page, { ...T10.budget, sampleMs: 400 })).toEqual([]);
		// AT-09 (TVS-10b, TVS-27): exactly one infinite animation, the halo's hum, on opacity only.
		const loops = await tv.page.evaluate(() =>
			document
				.getAnimations()
				.filter((a) => a.effect?.getTiming().iterations === Infinity)
				.map((a) => {
					const e = a.effect as KeyframeEffect;
					return {
						pseudo: e.pseudoElement,
						props: [...new Set(e.getKeyframes().flatMap((k) => Object.keys(k)))].filter(
							(p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p)
						)
					};
				})
		);
		expect(loops).toEqual([{ pseudo: '::before', props: ['opacity'] }]);
	} finally {
		await tv.close();
	}
	// Reduced motion: the halo is static, so nothing loops.
	const still = await openTvRoom(browser, world.baseURL, { at: 'arrive', state: 'T-10' });
	try {
		await expect(still.root).toHaveAttribute('data-screen', 'T-10');
		const n = await still.page.evaluate(
			() => document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity).length
		);
		expect(n).toBe(0);
	} finally {
		await still.close();
	}
});

test('T-10 long name: 2 lines, and the column drops the footer for it (§3 "Height")', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'arrive', state: 'T-10' });
	try {
		await expect(tv.page.locator('[data-footer]')).toBeVisible();
		await tv.load('arrive', 'T-10/long');
		await expect(tv.root).toHaveAttribute('data-screen', 'T-10');
		await expect(tv.page.locator('[data-footer]')).toBeHidden();
		await expect(tv.page.locator('[data-song-row]:not([hidden])')).toHaveCount(3);
		await tv.page.screenshot({ path: testInfo.outputPath('t10-long-960.png') });
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-10 (#4567) at ×${scale}: the kicker is one whole line, a long name cut with "…", never clipped; the crate's name shows whole`, async ({
		world,
		browser
	}) => {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-10', scale });
		try {
			for (const state of ['T-10', 'T-10/long'])
				for (const names of [undefined, 'long63']) {
					await tv.load('theo', state, names ? { names } : {});
					await expect(tv.root).toHaveAttribute('data-screen', 'T-10');
					await tv.page.waitForTimeout(300);
					const SHOT_DIR = process.env.SHOT_DIR;
					const file = `t10-${state.replace('/', '-')}-${names ?? 'fixture'}-x${scale}.png`;
					if (SHOT_DIR) await tv.page.screenshot({ path: `${SHOT_DIR}/${file}` });
					const k = await tv.page.locator('.featured .kicker').evaluate((el) => {
						const cs = getComputedStyle(el);
						const oneLine = el.clientHeight < 2 * parseFloat(cs.fontSize);
						// The column squeezed it to an 8 px strip at ×1 (T-10/long): its line is all there.
						const whole = el.clientHeight >= parseFloat(cs.fontSize);
						return { cut: el.scrollWidth > el.clientWidth + 1, dots: cs.textOverflow, oneLine, whole };
					});
					const where = `${state} ${names ?? 'fixture names'}`;
					if (k.cut) expect.soft(k.dots, where).toBe('ellipsis');
					expect.soft(k.oneLine, where).toBe(true);
					expect.soft(k.whole, where).toBe(true);
					// The 24-character name steps down at 1.3 rather than end "Songs for the whole…": no third line hidden.
					const hidden = await tv.page
						.locator('.featured .name .lines')
						.evaluate((el) => el.scrollHeight > el.clientHeight + parseFloat(getComputedStyle(el).lineHeight) / 2);
					expect.soft(hidden, where).toBe(false);
				}
		} finally {
			await tv.close();
		}
	});

test('T-10 is registered with its §12.1a row', () => {
	expect(T10.budget).toEqual(screenBudget('T-10'));
});
