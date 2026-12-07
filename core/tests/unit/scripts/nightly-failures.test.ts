// ENC-QA-036 (05 §4.9): scripts/nightly-failures.mjs reads a nightly's Playwright JSON reports and writes one issue
// body per failing project, so a nightly failure opens one issue per failing project.
import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoRoot } from '$test';

const SCRIPT = join(repoRoot, 'scripts/nightly-failures.mjs');
const dir = mkdtempSync(join(tmpdir(), 'encore-nightly-failures-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Status = 'expected' | 'unexpected' | 'flaky' | 'skipped';
const spec = (title: string, line: number, ...tests: [project: string, status: Status][]) => ({
	title,
	file: 'specs/a.spec.ts',
	line,
	tests: tests.map(([projectName, status]) => ({ projectName, status }))
});
// The JSON reporter nests a file's specs one suite down, and a describe's one further.
const report = (...specs: object[]) => ({ suites: [{ title: 'a.spec.ts', specs: [], suites: [{ specs }] }] });

function run(...reports: (object | string)[]) {
	const out = mkdtempSync(join(dir, 'out-'));
	const files = reports.map((r, i) => {
		const f = join(dir, `report-${i}-${Math.random()}.json`);
		writeFileSync(f, typeof r === 'string' ? r : JSON.stringify(r));
		return f;
	});
	const res = spawnSync('bun', [SCRIPT, out, ...files, join(dir, 'never-written.json')], { encoding: 'utf8' });
	expect(res.status, res.stderr).toBe(0);
	const bodies = Object.fromEntries(readdirSync(out).map((f) => [f, readFileSync(join(out, f), 'utf8')]));
	return { projects: res.stdout.trim().split('\n').filter(Boolean), bodies };
}

test('one body per failing project, over every report; passes, skips and flakes open none', () => {
	const { projects, bodies } = run(
		report(spec('joins', 10, ['flow', 'unexpected'], ['probe', 'expected']), spec('sings', 20, ['flow', 'unexpected'])),
		report(spec('C-25 No invite @p320', 30, ['parity', 'unexpected'], ['parity', 'flaky'])),
		report(spec('gallery', 40, ['component', 'skipped'], ['gate', 'flaky'], ['gate', 'expected']))
	);
	expect(projects).toEqual(['flow', 'parity']);
	expect(Object.keys(bodies).sort()).toEqual(['flow.md', 'parity.md']);
	expect(bodies['flow.md']).toBe('2 failed:\n\n- `specs/a.spec.ts:10` joins\n- `specs/a.spec.ts:20` sings\n');
	expect(bodies['parity.md']).toContain('1 failed:');
});

test('a long list is cut at 30 and the rest counted; a broken or missing report is skipped', () => {
	const many = Array.from({ length: 33 }, (_, i) => spec(`t${i}`, i, ['probe', 'unexpected']));
	const { projects, bodies } = run(report(...many), '{ not json');
	expect(projects).toEqual(['probe']);
	const lines = bodies['probe.md'].trim().split('\n');
	expect(lines[0]).toBe('33 failed:');
	expect(lines.filter((l) => l.startsWith('- `'))).toHaveLength(30);
	expect(lines.at(-1)).toBe('- and 3 more');
});

test('a clean night writes nothing', () => {
	expect(run(report(spec('ok', 1, ['flow', 'expected'])))).toEqual({ projects: [], bodies: {} });
});
