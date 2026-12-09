// The TV extras' perf legs (ENC-TVX-101 to 105, specs/tv-perf/extras/): each writes its numbers as a `tv-perf metrics`
// trace, leg `extra`, which tv-perf-report.mjs reads. The owner's ruling (#2148): budgets are recorded, not failed,
// until the UI is done, so an over-budget line fails only with ENCORE_BUDGETS=1. tvBudget's design rule (only transform
// and opacity animate) is a real bug, and fails either way, as per-screen.perf.ts has it.
import type { TestInfo } from '@playwright/test';
import { expect } from './fixtures';
import { BUDGETS_ON } from './budgets';
import { TV_METRICS } from './tv';

/** The JS heap an extra adds, as a budget line when it is over the extra's own `heapMb`. */
export const heapOver = (extra: string, addedMb: number, mostMb: number): string[] =>
	addedMb > mostMb ? [`heap: ${extra} adds ${addedMb.toFixed(2)} MB, over ${mostMb} MB`] : [];

/** One extra's trace: its heap (when measured) and how many lines were over, then the over-budget lines recorded. */
export function extraLeg(
	testInfo: TestInfo,
	row: { extra: string; state: string; rate: number; heapAddedMb?: number },
	found: string[]
): void {
	const heapAddedMb = row.heapAddedMb === undefined ? undefined : +row.heapAddedMb.toFixed(2);
	testInfo.annotations.push({
		type: TV_METRICS,
		description: JSON.stringify({ leg: 'extra', ...row, heapAddedMb, over: found.length })
	});
	expect(found.filter((f) => f.includes('only transform and opacity may move'))).toEqual([]);
	if (BUDGETS_ON) expect(found).toEqual([]);
	else for (const f of found) console.log(`${row.extra} ${row.state}, recorded: ${f}`);
}
