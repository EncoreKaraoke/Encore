// ENC-TVX-004 (TV-67, QA-21): every TV extra with a render path has its own throttled trace, on every screen 04 §8.1
// lists it for, and no extra's trace relaxes the base budgets. Base + extra is the extra's `TvExtraDef.budget` on top
// of the screen's row; the base leg (the screen's own trace) stays.
import { afterEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { TV_EXTRA_DEFS } from '$lib/server/tv-extras';

const CORE = join(import.meta.dir, '../../..');

/** Listed extras with no render path yet, exempt by name (TV-67): each one's trace is due in the PR that adds its
 *  render path to `extras-load.ts`, which takes it off this list. */
const NOT_BUILT: string[] = [];

const TRACES = 'tests/playwright/specs/tv-perf/extras';

/** The keys `src/lib/tv/extras-load.ts` has a render path for. */
const renderPaths = (root: string) =>
	[
		...readFileSync(join(root, 'src/lib/tv/extras-load.ts'), 'utf8').matchAll(/'([a-z-]+)':\s*\(\)\s*=>\s*import\(/g)
	].map((m) => m[1]!);

/** What's missing for each extra with a render path: its trace, `extras=<key>`, both rates, a screen it must run on. */
function missing(root: string): string[] {
	const on = (JSON.parse(readFileSync(join(root, 'tv-budgets.json'), 'utf8')) as { extrasOn: Record<string, string[]> })
		.extrasOn;
	return renderPaths(root).flatMap((key) => {
		const file = join(root, TRACES, `${key}.perf.ts`);
		if (!existsSync(file)) return [`${key}: no trace at ${TRACES}/${key}.perf.ts (QA-21)`];
		const src = readFileSync(file, 'utf8');
		const out: string[] = [];
		if (!src.includes(`extras=${key}`) && !src.includes(`extras: '${key}'`))
			out.push(`${key}: the trace never opens the TV with extras=${key}`);
		if (!src.includes('for (const rate of TV_RATES)')) out.push(`${key}: the trace doesn't run both TV_RATES`);
		for (const id of on[key] ?? [])
			if (!src.includes(`data-screen="${id}"`)) out.push(`${key}: no trace on ${id}, which 04 §8.1 lists it for`);
		if (!on[key]) out.push(`${key}: tv-budgets.json's extrasOn names no screen for it`);
		return out;
	});
}

test('QA-21: every extra with a render path has its trace on each §8.1 screen, at both rates', () => {
	expect(missing(CORE)).toEqual([]);
});

test('the not-built exemption is exactly the listed extras with no render path', () => {
	const listed = TV_EXTRA_DEFS.filter((d) => d.listed).map((d) => d.key as string);
	const built = renderPaths(CORE);
	// A key that gets a render path leaves NOT_BUILT in the same PR, and its trace is then required above.
	expect(listed.filter((k) => !built.includes(k))).toEqual(NOT_BUILT);
	expect(built.every((k) => listed.includes(k))).toBe(true);
});

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

test('seeded: a render path with no trace, or a trace off its §8.1 screen, fails naming the key', () => {
	const root = mkdtempSync(join(tmpdir(), 'tvx-perf-'));
	dirs.push(root);
	const write = (path: string, body: string) => {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), body);
	};
	write('tv-budgets.json', JSON.stringify({ extrasOn: { 'beat-visualizer': ['T-04'] } }));
	write(
		'src/lib/tv/extras-load.ts',
		"const PATHS = {\n\t'beat-visualizer': () => import('./extras/beat-visualizer/Meter.svelte')\n};"
	);
	expect(missing(root)).toEqual([`beat-visualizer: no trace at ${TRACES}/beat-visualizer.perf.ts (QA-21)`]);
	write(`${TRACES}/beat-visualizer.perf.ts`, "for (const rate of TV_RATES) page.goto('/tv?extras=beat-visualizer');");
	expect(missing(root)).toEqual(['beat-visualizer: no trace on T-04, which 04 §8.1 lists it for']);
});

test('extra traces never relax the base budgets; the base T-04 trace stays', () => {
	const tv = readFileSync(join(CORE, 'tests/playwright/world/tv.ts'), 'utf8');
	const keys = (name: string) => {
		const body = new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`).exec(tv)![1]!;
		return [...body.matchAll(/^\t(\w+)\??:/gm)].map((m) => m[1]);
	};
	// Only an extra's own allowance, a check added (`forcedReflow`) or a change run in the window (`during`) may be
	// added; nothing loosens fps, frame gaps, long tasks, DOM or the 4 layers.
	expect(keys('PerfOptions')).toEqual(['seconds', 'rate', 'state', 'testInfo', 'frameMsP95', 'forcedReflow', 'during']);
	expect(keys('ScreenBudget')).toEqual(['maxDom', 'maxLayers', 'maxAnimations', 'extra', 'sampleMs']);
	expect(tv).toContain('Math.min(TV_BUDGET.layers, budget.maxLayers ?? Infinity)');
	for (const key of renderPaths(CORE)) {
		const src = readFileSync(join(CORE, TRACES, `${key}.perf.ts`), 'utf8');
		expect(src, key).not.toMatch(/TV_BUDGET(S)?\b[^;\n]*=/);
		expect(src, key).not.toMatch(/test\.(skip|fixme|fail)\b/);
	}
	const base = readFileSync(join(CORE, 'tests/playwright/specs/tv-perf/t04.perf.ts'), 'utf8');
	expect(base).toContain('for (const rate of TV_RATES)');
	expect(base).not.toMatch(/test\.(skip|fixme|fail)\b|extras=(?!none)/);
});
