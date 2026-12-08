// #3512 (screens/tv/PROBLEM-STATES §4, ENC-TVC-091 follow-up): every §1 row's state held 10 s at each CPU rate,
// extras off, motion on. tvPerf's frame numbers (TVS-38) and the layout shift while held are recorded on the test
// (the tv-perf report reads them). Budgets are off until the UI is done (#2148): the numbers fail only with
// ENCORE_BUDGETS=1. Each screen's own T-xx.perf.ts keeps its §12.1a row; this is the pass across the problem states.
import { test, expect } from '../../world/fixtures';
import { BUDGETS_ON } from '../../world/budgets';
import { tvPerf, TV_METRICS, TV_RATES } from '../../world/tv';
import { openProblem, PROBLEM_ROWS } from '../../world/tv-problems';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const HOLD_S = 10;

/** One node a layout shift moved (#3802): which, when, by how much, from where to where. */
interface ShiftSource {
	at: number;
	value: number;
	node: string;
	from: number[];
	to: number[];
}

/** Counts layout shifts from now on (not those of input, which a TV has none of), into `window.__tvShift`, and
 *  each one's moved nodes into `window.__tvShiftSources`, so a shift names what moved (#3802). */
const watchShifts = () => {
	const w = window as unknown as { __tvShift: number; __tvShiftSources: ShiftSource[] };
	w.__tvShift = 0;
	w.__tvShiftSources = [];
	const name = (n: Node | null) => {
		if (!(n instanceof Element)) return n ? n.nodeName : '(gone)';
		const data = [...n.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `[${a.name}]`);
		return `${n.localName}${n.classList.length ? `.${[...n.classList].join('.')}` : ''}${data.join('')}`;
	};
	const box = (r: DOMRectReadOnly) => [r.x, r.y, r.width, r.height].map(Math.round);
	type Shift = PerformanceEntry & {
		value: number;
		hadRecentInput: boolean;
		sources?: { node: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[];
	};
	new PerformanceObserver((l) => {
		for (const e of l.getEntries() as Shift[]) {
			if (e.hadRecentInput) continue;
			w.__tvShift += e.value;
			for (const s of e.sources ?? [])
				w.__tvShiftSources.push({
					at: Math.round(e.startTime),
					value: +e.value.toFixed(4),
					node: name(s.node),
					from: box(s.previousRect),
					to: box(s.currentRect)
				});
		}
	}).observe({ type: 'layout-shift' });
};

for (const row of PROBLEM_ROWS)
	for (const rate of TV_RATES)
		test(`${row.screen} ${row.name}: held ${HOLD_S} s at ${rate}× CPU, extras off`, async ({
			browser,
			world
		}, testInfo) => {
			test.setTimeout(90_000);
			const room = await openProblem(browser, world.baseURL, row, {
				overrides: { extras: 'none' },
				motion: 'no-preference'
			});
			try {
				const state = `${row.screen} ${row.name}`;
				await room.page.evaluate(watchShifts);
				const over = await tvPerf(room.page, { seconds: HOLD_S, rate, state, testInfo });
				const { shift, sources } = await room.page.evaluate(() => {
					const w = window as unknown as { __tvShift: number; __tvShiftSources: ShiftSource[] };
					return { shift: w.__tvShift, sources: w.__tvShiftSources };
				});
				// Info only (#3802): what moved, on the test and in the log, never a rule.
				if (sources.length) {
					await testInfo.attach(`shift-sources-${row.screen}-${rate}x.json`, {
						body: JSON.stringify(sources, null, 1),
						contentType: 'application/json'
					});
					for (const s of sources)
						console.log(
							`problem-states shift source, ${state} at ${rate}×: ${s.node} at ${s.at} ms (${s.value}) ${s.from.join(',')} → ${s.to.join(',')}`
						);
				}
				// A timed row's band or code changes the screen inside the hold, by design: its shift is noted, not a rule.
				const shifts =
					shift > 0 && !row.timed ? [`layout shift: ${shift.toFixed(4)} while held, ${state} at ${rate}× CPU`] : [];
				testInfo.annotations.push({
					type: TV_METRICS,
					description: JSON.stringify({ leg: 'problem-hold', state, rate, layoutShift: +shift.toFixed(4) })
				});
				const found = [...over, ...shifts];
				if (BUDGETS_ON) expect(found).toEqual([]);
				else for (const f of found) console.log(`problem-states hold, reported only: ${f}`);
				// The row is still up at the end of its hold.
				if (!row.timed) await expect(room.root).toHaveAttribute('data-screen', row.screen);
			} finally {
				await room.close();
			}
		});
