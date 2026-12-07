// ENC-TVP-002 (TVS-37, TVS-38, TV-71, TV-73): every T- state held at its own fixture moment, at both CPU rates. Each
// writes its numbers (the `tv-perf metrics` annotation, read by tv-perf-report.mjs): the trace (fps, frame gaps, long
// tasks, layout in rAF, forced reflows), its §8.1 row (DOM, layers, animations, frame.ts users) and overdraw. The
// owner's ruling (#2148): budgets are recorded, not failed, until the UI is done, so an over-budget number fails only
// with ENCORE_BUDGETS=1. A state that doesn't show its screen is a real bug, and fails.
// Each screen's own T-xx.perf.ts keeps its moment-specific trace (a join, a band cycle, a reel).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { BUDGETS_ON } from '../../world/budgets';
import { screenBudget, TV_BUDGETS } from '../../world/tv-budgets';
import { tvBudget, tvOverdraw, tvPerf, TV_METRICS, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const HOLD_S = 10;

type Open = Parameters<typeof openTvRoom>[2];
/** A state, how it opens, and the `data-screen` it must show (a band over T-04 is T-04's); `hold`, seconds, for a
 *  state that moves on by itself. */
const STATES: { id: `T-${string}`; open: Open; screen?: string; offline?: true; hold?: number }[] = [
	{ id: 'T-01', open: { at: 'doors', state: 'T-01' } },
	{ id: 'T-02', open: { at: 'jo', state: 'T-02' }, screen: 'T-02' },
	// The intro's count hands over to T-04 when it ends, inside 10 s.
	{ id: 'T-03', open: { at: 'theo', state: 'T-03' }, screen: 'T-03', hold: 6 },
	{ id: 'T-04', open: { at: 'theo', state: 'T-04' }, screen: 'T-04' },
	{ id: 'T-05', open: { at: 'crowd20', state: 'T-05' }, screen: 'T-05' },
	{ id: 'T-06', open: { at: 'theo', state: 'T-04/paused' }, screen: 'T-04' },
	{ id: 'T-07', open: { at: 'doors', state: 'T-07' } },
	{ id: 'T-08', open: { at: 'doors', state: 'T-08' } },
	{ id: 'T-09', open: { at: 'arrive', state: 'T-09/warmup' } },
	{ id: 'T-10', open: { at: 'arrive', state: 'T-10' } },
	{ id: 'T-11', open: { at: 'duet', state: 'T-11' } },
	{ id: 'T-12', open: { at: 'finale', state: 'T-12' } },
	{ id: 'T-13', open: { at: 'theo', overrides: { role: 'board' } }, screen: 'T-13' },
	{ id: 'T-14', open: { at: 'theo', overrides: { role: 'words' } }, screen: 'T-14' },
	{ id: 'T-15', open: { at: 'crowd8', overrides: { screen: 'removed' } }, screen: 'T-15' },
	{ id: 'T-16', open: { at: 'jo', state: 'T-02' }, screen: 'T-16', offline: true }
];

/** frame.ts's callbacks now (TV-29), from the fixture build's `encFrameStats`; -1 when the page has none. */
const rafUsers = (page: Page) =>
	page.evaluate(() => (globalThis as { encFrameStats?: () => { users: number } }).encFrameStats?.().users ?? -1);

for (const rate of TV_RATES)
	for (const s of STATES)
		test(`${s.id} held ${s.hold ?? HOLD_S} s, its numbers at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
			test.setTimeout(120_000);
			const tv = await openTvRoom(browser, world.baseURL, { ...s.open, motion: 'no-preference' });
			try {
				if (s.offline) await tv.ctx.setOffline(true);
				const showing = () => (s.screen ? expect(tv.root).toHaveAttribute('data-screen', s.screen) : null);
				await showing();
				const found = [
					...(await tvPerf(tv.page, { seconds: s.hold ?? HOLD_S, rate, state: s.id, testInfo, forcedReflow: true }))
				];
				await showing();
				found.push(...(await tvBudget(tv.page, screenBudget(s.id))));
				const users = await rafUsers(tv.page);
				const most = TV_BUDGETS.screens[s.id]!.rafUsers;
				if (users > most) found.push(`rAF users: ${users} frame.ts callbacks, over ${most}, ${s.id} at ${rate}× CPU`);
				found.push(...(await tvOverdraw(tv.page, { state: s.id, rate, testInfo })));
				// Still the same screen after overdraw's sample, so its numbers are this state's. A state with a `hold`
				// moves on by itself around then (T-03's count), so its check stays the one after tvPerf.
				if (!s.hold) await showing();
				testInfo.annotations.push({
					type: TV_METRICS,
					description: JSON.stringify({
						leg: 'screen',
						state: s.id,
						rate,
						screen: await tv.root.getAttribute('data-screen'),
						rafUsers: users,
						over: found.length
					})
				});
				// tvBudget's design rule (only transform and opacity animate) fails with the budgets off too: a real bug.
				const design = found.filter((f) => f.includes('only transform and opacity may move'));
				expect(design).toEqual([]);
				if (BUDGETS_ON) expect(found).toEqual([]);
				else for (const f of found) console.log(`per-screen ${s.id}, recorded: ${f}`);
			} finally {
				await tv.close();
			}
		});
