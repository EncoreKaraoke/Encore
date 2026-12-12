// ENC-TVP-001 (TVS-35 to TVS-37): the `tv` project's helpers, each against a fixture page that passes it and one
// that fails it with a readable message. paintGuards is proved in paint-guards.spec.ts, the perf ones in tv-perf/.
import { test, expect } from '@playwright/test';
import { watchQuality } from '../../../parity/quality';
import { BUDGETS_ON } from '../../world/budgets';
import { openTvFixture } from '../../world/tv-fixture-page';
import { tvBudget, tvMatrix, tvQuality, TV_DPR, TV_VIEWPORT, caseName } from '../../world/tv';
import { tvRuns } from '../../world/tv-screens';

test('TVS-35: the project runs at 960 × 540, DPR 2, and the matrix is every crowd × host × font scale', async ({
	page
}) => {
	expect(page.viewportSize()).toEqual(TV_VIEWPORT);
	expect(await page.evaluate(() => devicePixelRatio)).toBe(TV_DPR);
	const m = tvMatrix();
	expect(m).toHaveLength(4 * 2 * 2);
	expect(new Set(m.map(caseName)).size).toBe(16);
	expect(caseName(m[0]!)).toBe('crowd3 host=none ×1');
	// A screen's runs: a state with no moment goes over every crowd; one with a moment over host × scale only.
	const budget = { maxDom: 120, maxLayers: 3, maxAnimations: 3 };
	const runs = tvRuns({ id: 'T-99', path: '/tv?ui=next', budget, states: [{ name: 'a' }, { name: 'b', at: 'late' }] });
	expect(runs.filter((r) => r.state.name === 'a').map((r) => r.at)).toEqual(
		['crowd3', 'crowd8', 'crowd13', 'crowd20'].flatMap((x) => [x, x, x, x])
	);
	expect(runs.filter((r) => r.state.name === 'b').map((r) => `${r.at} ${r.c.host} ${r.c.scale}`)).toEqual([
		'late none 1',
		'late none 1.3',
		'late alex 1',
		'late alex 1.3'
	]);
});

test('tvQuality: a fitting screen passes; small, overflowing, unsafe and overlapping text each fail by name', async ({
	page
}) => {
	await watchQuality(page);
	// DL-BLD-169: three words, or a title of any length, may be 20 px.
	await openTvFixture(
		page,
		`<h1 style="margin:0;font-size:3rem">Scan to sing</h1><p data-tv-text="body">13 here</p>
		 <p style="font-size:20px">Up next soon</p><p data-tv-role="title" style="font-size:20px">A Song Title Of Six Words</p>`
	);
	expect(await tvQuality(page)).toEqual([]);

	await watchQuality(page);
	await openTvFixture(
		page,
		`<p id="tiny" style="font-size:12px">tiny</p>
		 <p id="sentence" data-tv-text="body" style="font-size:20px">a sentence at 20 px</p>
		 <p id="words" style="font-size:20px">Add it on yours</p>
		 <div id="wide" style="width:60px;overflow:hidden;white-space:nowrap">Valerie and the Zutons forever</div>
		 <p id="edge" style="position:fixed;left:4px;top:4px;margin:0">edge</p>
		 <p id="a" style="position:absolute;left:100px;top:300px;margin:0">overlapping one</p>
		 <p id="b" style="position:absolute;left:110px;top:305px;margin:0">overlapping two</p>`
	);
	const f = (await tvQuality(page)).join('\n');
	expect(f).toMatch(/type floor: <p#tiny>.* 12 px, under 20 px/);
	expect(f).toMatch(/type floor: <p#sentence>.* 20 px, under 24 px/);
	expect(f).toMatch(/type floor: <p#words>.* 20 px, under 24 px/);
	expect(f).toMatch(/overflow: <div#wide>/);
	expect(f).toMatch(/safe frame: <p#edge>/);
	expect(f).toMatch(/overlap: <p#a>.* and <p#b>/);
});

test('tvBudget: a lean screen passes; over 800 nodes, more than 4 layers or animating layout each fail', async ({
	page
}) => {
	await openTvFixture(page, '<p>Lobby</p>', '.f{animation:f 1s infinite alternate}@keyframes f{to{opacity:.5}}');
	expect(await tvBudget(page, { maxAnimations: 4 })).toEqual([]);

	await openTvFixture(
		page,
		`${'<i></i>'.repeat(800)}${[1, 2, 3, 4, 5].map((i) => `<b class="l" style="left:${i * 60}px">${i}</b>`).join('')}<u class="w">x</u>`,
		`.l{position:absolute;top:100px;will-change:transform}
		 .w{position:absolute;top:200px;animation:w 2s infinite alternate}@keyframes w{to{left:200px}}`
	);
	const f = (await tvBudget(page, { maxAnimations: 0 })).join('\n');
	// A design rule, on whatever the budgets: only transform and opacity may move.
	expect(f).toMatch(/animations: <u\.w> animates left; only transform and opacity may move/);
	// The counts below are budgets, reported only while they are off (#3143).
	if (!BUDGETS_ON) {
		expect(f).not.toMatch(/over \d+/);
		return;
	}
	expect(f).toMatch(/DOM: \d+ nodes, over 799/);
	expect(f).toMatch(/layers: [5-9] promoted layers at once, over 4/);
	expect(f).toMatch(/animations: 1 running, over 0/);
	// The screen's own row is a lower ceiling than the base budget.
	await openTvFixture(page, `${'<i></i>'.repeat(130)}`);
	expect((await tvBudget(page, { maxDom: 120 })).join('\n')).toMatch(/DOM: \d+ nodes, over 120/);
	// With a TV root, the row counts only its tree: what sits outside it (a page head's preload links) is the global's.
	await openTvFixture(page, `<div data-tv-root><p>Lobby</p></div>${'<i></i>'.repeat(130)}`);
	expect(await tvBudget(page, { maxDom: 120 })).toEqual([]);
	await openTvFixture(page, `<div data-tv-root>${'<i></i>'.repeat(130)}</div>`);
	expect((await tvBudget(page, { maxDom: 120 })).join('\n')).toMatch(/DOM: 131 nodes, over 120/);
	// An inner scroller still counts, once: its container layer is left out, its scrolled contents are not.
	await openTvFixture(
		page,
		`<div class="sc">${'<p>row</p>'.repeat(60)}</div>`,
		'.sc{position:absolute;top:0;width:10rem;height:20rem;overflow-y:auto}'
	);
	const one = (await tvBudget(page, { maxLayers: 0 })).join('\n');
	expect(one).toMatch(/layers: 1 promoted layers at once, over 0: /);
	expect(await tvBudget(page, { maxLayers: 1 })).toEqual([]);
});
