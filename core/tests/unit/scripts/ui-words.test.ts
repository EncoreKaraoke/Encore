// #5410: scripts/ui-words.mjs reads the measured rows out of a Playwright JSON report and prints their medians.
import { expect, test } from 'bun:test';
// @ts-expect-error -- a plain .mjs script with no declarations
import { collect, median, summarize } from '../../../scripts/ui-words.mjs';

const row = (screen: string, surface: 'phone' | 'tv', words: number, settled = true) => ({
	screen,
	state: 'Default',
	surface,
	viewport: surface === 'tv' ? '960x540' : '320x640',
	words,
	settled
});
// Runtime annotations ride on the result, as `test.info().annotations.push()` leaves them.
const spec = (title: string, status: string, r?: ReturnType<typeof row>) => ({
	title,
	tests: [{ status, results: [{ annotations: r ? [{ type: 'ui-words', description: JSON.stringify(r) }] : [] }] }]
});

test('median: odd, even and empty', () => {
	expect(median([5, 1, 3])).toBe(3);
	expect(median([4, 1, 3, 2])).toBe(2.5);
	expect(median([])).toBeNull();
});

test('a report: rows from nested suites, a failed app side listed, medians per surface', () => {
	const report = {
		suites: [
			{
				suites: [
					{
						specs: [
							spec('app G-01 Default @p320', 'expected', row('G-01', 'phone', 12)),
							spec('app C-01 Default @p320', 'expected', row('C-01', 'phone', 40)),
							spec('app T-02 Lobby @tv1080', 'expected', row('T-02', 'tv', 9, false)),
							spec('app G-05 Default @p320', 'unexpected'),
							spec('app G-09 Default @p320', 'skipped')
						]
					}
				]
			}
		]
	};
	const out = summarize(collect(report));
	expect(out.screens.map((r: { screen: string }) => r.screen)).toEqual(['C-01', 'G-01', 'T-02']);
	expect([out.median, out.phoneMedian, out.tvMedian, out.count]).toEqual([12, 26, 9, 3]);
	expect(out.failed).toEqual(['app G-05 Default @p320']);
	expect(out.unsettled).toEqual(['T-02']);
});
