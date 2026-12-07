// ENC-TVP-012: tv-budgets.json holds every 04 §8 row and the §8.1 table, and the legs read their numbers from it
// rather than carrying their own copies.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { repoRoot } from '$test';

const budgets = JSON.parse(readFileSync(join(repoRoot, 'tv-budgets.json'), 'utf8')) as Record<
	string,
	Record<string, unknown>
>;

test('every 04 §8 leg is a row of numbers; one not built yet names its issue', () => {
	const legs = ['bundle', 'perf', 'damage', 'overdraw', 'memory', 'latency', 'visualizer', 'live'];
	for (const leg of legs) {
		const row = budgets[leg]!;
		expect(row, leg).toBeDefined();
		expect(typeof row.gate, leg).toBe('string');
		const numbers = Object.entries(row).filter(([k]) => k !== 'gate' && k !== 'pending');
		expect(numbers.length, leg).toBeGreaterThan(0);
		for (const [k, v] of numbers) expect(Number.isFinite(v), `${leg}.${k}`).toBe(true);
	}
	expect(budgets.overdraw!.pending).toMatch(/^#\d+$/);
	// Built: memory.perf.ts (#2164) and latency.perf.ts (#2165).
	for (const leg of ['memory', 'latency']) expect(budgets[leg]!.pending, leg).toBeUndefined();
});

test('the §8.1 table: T-01 to T-16, each with its four numbers', () => {
	const ids = Array.from({ length: 16 }, (_, i) => `T-${String(i + 1).padStart(2, '0')}`);
	expect(Object.keys(budgets.screens!).sort()).toEqual(ids);
	for (const id of ids) {
		const row = budgets.screens![id] as Record<string, number>;
		expect(Object.keys(row).sort(), id).toEqual(['maxAnimations', 'maxDom', 'maxLayers', 'rafUsers']);
		expect(row.maxLayers, id).toBeLessThanOrEqual((budgets.perf as Record<string, number>).layers);
		expect(row.maxDom, id).toBeLessThan((budgets.perf as Record<string, number>).dom);
	}
	// No leg counts a screen's frame.ts users yet; ENC-TVP-002's per-state sweep does (#2147).
	expect(budgets.screensPending).toEqual({ rafUsers: '#2147' });
});

const walk = (dir: string): string[] =>
	readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

test('no leg carries its own copy of a budget number', () => {
	// A budget key set to a non-zero number literal (a zero is a counter's start). The harness's own self-tests seed
	// made-up rows, and a state may hold itself to fewer layers or animations than its screen's row, so those two keys
	// are not listed.
	const LITERAL = /\b(maxDom|dom|layers|medianFps|p5Fps|frameGapMs|longTaskMs|frameMsP95|heapMb|js|css)\s*:\s*[1-9]/;
	const files = [
		join(repoRoot, 'scripts/tv-bundle.mjs'),
		...walk(join(repoRoot, 'tests/playwright/world')).filter((f) => /\/tv[^/]*\.ts$/.test(f)),
		...walk(join(repoRoot, 'tests/playwright/specs/tv')),
		...walk(join(repoRoot, 'tests/playwright/specs/tv-perf'))
	].filter((f) => !f.endsWith('/harness.spec.ts') && !f.endsWith('/harness.perf.ts'));
	const hits = files.flatMap((f) =>
		readFileSync(f, 'utf8')
			.split('\n')
			.flatMap((line, i) =>
				LITERAL.test(line) && !/^\s*(\/\/|\*)/.test(line) ? [`${relative(repoRoot, f)}:${i + 1}: ${line.trim()}`] : []
			)
	);
	expect(hits).toEqual([]);
});
