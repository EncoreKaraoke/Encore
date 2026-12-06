// ENC-TVX-004 (TV-67, PH-06): scripts/extras-graduation.mjs against the real catalogue and seeded nightly reports.
import { afterEach, expect, test } from 'bun:test';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoRoot } from '$test';

const SCRIPT = join(repoRoot, 'scripts/extras-graduation.mjs');
const CATALOGUE = 'core/src/lib/server/tv-extras.ts';
/** The catalogue with every row's own `{ default: true }` taken out, so these cases hold whatever main has
 *  graduated: a graduation PR changes the catalogue and nothing else, this file included. */
const SRC = readFileSync(join(repoRoot, 'src/lib/server/tv-extras.ts'), 'utf8').replace(
	/,\s*\{\s*default:\s*true\s*\}/g,
	''
);
/** That catalogue with beat-visualizer graduated: its row gains `{ default: true }`. */
const GRADUATED = SRC.replace(
	/(def\(\s*'beat-visualizer',\s*'beatVisualizer',\s*\{[^}]*\})(\s*)\)/,
	'$1, { default: true }$2)'
);

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A Playwright JSON report whose beat-visualizer trace passed at both rates, or failed at 6× with `error`. */
const report = (error?: string) => ({
	suites: [
		{
			file: 'tv-perf/extras/beat-visualizer.perf.ts',
			specs: ['6×', '4×'].map((rate) => {
				const bad = error && rate === '6×';
				return {
					title: `T-04 with beat-visualizer at ${rate} CPU for 30 s`,
					ok: !bad,
					tests: [{ status: bad ? 'unexpected' : 'expected', results: [bad ? { error: { message: error } } : {}] }]
				};
			})
		}
	]
});

/** Budgets on unless `budgets: false`, so the tool stays proved while the gate is off (#3143). */
function run(opts: { head?: string; changed?: string[]; nights?: object[]; budgets?: false }) {
	const dir = mkdtempSync(join(tmpdir(), 'extras-grad-'));
	dirs.push(dir);
	writeFileSync(join(dir, 'base.ts'), SRC);
	// The head catalogue is loaded, so it gets a copy of `contract/` beside it for its one value import (`../contract`,
	// relative imports only). Never under src/: a test that walks src/ would race its delete.
	cpSync(join(repoRoot, 'src/lib/contract'), join(dir, 'contract'), { recursive: true });
	mkdirSync(join(dir, 'server'));
	const head = join(dir, 'server', 'tv-extras.ts');
	writeFileSync(head, opts.head ?? SRC);
	mkdirSync(join(dir, 'nights'));
	(opts.nights ?? []).forEach((r, i) => writeFileSync(join(dir, 'nights', `run-${i}.json`), JSON.stringify(r)));
	const args = ['--base-src', join(dir, 'base.ts'), '--head-src', head];
	args.push('--changed', (opts.changed ?? [CATALOGUE]).join(','), '--reports', join(dir, 'nights'));
	const p = Bun.spawnSync(['bun', SCRIPT, ...args], {
		env: { ...process.env, ENCORE_BUDGETS: opts.budgets === false ? '' : '1' }
	});
	return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

test("seeded (fail closed): the row helper's own default turned on is every extra on with no row saying so: fails", () => {
	const helper = SRC.replace('default: on = false', 'default: on = true');
	expect(helper).not.toBe(SRC);
	const r = run({ head: helper });
	expect(r.code).toBe(1);
	for (const key of ['beat-visualizer', 'glow-flicker', 'hype-meter', 'music-video-bg'])
		expect(r.err).toContain(`FAIL ${key} is on by default, but its own row doesn't say \`default: true\``);
	// A row that says it but is overridden off fails too.
	const overridden = GRADUATED.replace('default: on,', 'default: false,');
	expect(run({ head: overridden }).err).toContain("FAIL beat-visualizer's row says `default: true`, but it loads off");
});

test('a change that turns no extra on passes without reading a night', () => {
	const r = run({ changed: ['core/src/lib/tv/TvApp.svelte'] });
	expect(r.code).toBe(0);
	expect(r.out).toContain('no extra turns on by default');
});

test('budgets off (#3143): a clean graduation passes with no nights; one that changes another file still fails', () => {
	const r = run({ head: GRADUATED, budgets: false });
	expect(r.err).toBe('');
	expect(r.code).toBe(0);
	expect(r.out).toContain('nightly traces not required');
	const wide = run({ head: GRADUATED, budgets: false, changed: [CATALOGUE, 'core/src/lib/tv/TvApp.svelte'] });
	expect(wide.code).toBe(1);
	expect(wide.err).toContain('changes core/src/lib/server/tv-extras.ts and nothing else');
});

test('a graduation with its trace green at both rates on the last 3 nights passes', () => {
	expect(GRADUATED).not.toBe(SRC);
	const r = run({ head: GRADUATED, nights: [report(), report(), report()] });
	expect(r.err).toBe('');
	expect(r.code).toBe(0);
	expect(r.out).toContain('beat-visualizer green on the last 3 nightly runs');
});

test('seeded: one red night fails, naming the run, the rate and the metric', () => {
	const red =
		'expect(received).toEqual(expected)\n+   "fps: median 52.1, under 60, T-04 theo + beat-visualizer at 6× CPU",';
	const r = run({ head: GRADUATED, nights: [report(), report(red), report()] });
	expect(r.code).toBe(1);
	expect(r.err).toContain(
		'extras-graduation: FAIL beat-visualizer: run-1: T-04 with beat-visualizer at 6× CPU for 30 s: fps: median 52.1, under 60'
	);
});

test('seeded: fewer than 3 nights, a missing rate, or a missing trace fails', () => {
	expect(run({ head: GRADUATED, nights: [report(), report()] }).err).toContain('only 2 nightly run(s)');
	const oneRate = report();
	oneRate.suites[0]!.specs.pop();
	expect(run({ head: GRADUATED, nights: [report(), oneRate, report()] }).err).toContain(
		'beat-visualizer: run-1 has no trace at 4× CPU'
	);
	const none = { suites: [] };
	expect(run({ head: GRADUATED, nights: [report(), report(), none] }).err).toContain(
		'run-2 has no beat-visualizer.perf.ts trace'
	);
});

test('CI: the extras-graduation job is in core-gate, runs on a catalogue change and reads the nightly artifacts', () => {
	const ci = readFileSync(join(repoRoot, '../.github/workflows/ci.yml'), 'utf8');
	const gate = ci.split('\n  core-gate:')[1]!.split('\n  # ')[0]!;
	expect(/needs: \[([^\]]*)\]/.exec(gate)![1]).toContain('extras-graduation');
	expect(gate).toContain('ok "$GRAD"');
	const job = ci.split('\n  extras-graduation:')[1]!.split('\n  # ')[0]!;
	expect(job).toContain("if: needs.changes.outputs.extras == 'true'");
	expect(job).toContain('actions: read');
	expect(job).toContain('bun scripts/extras-graduation.mjs --base "$BASE"');
	expect(ci).toMatch(/extras:\n {14}- 'core\/src\/lib\/server\/tv-extras\.ts'/);
});

test('seeded: a graduation that changes anything else fails, naming the files', () => {
	const r = run({
		head: GRADUATED,
		changed: [CATALOGUE, 'core/tests/unit/server/tv-extras.test.ts'],
		nights: [report(), report(), report()]
	});
	expect(r.code).toBe(1);
	expect(r.err).toContain('nothing else; this one also changes core/tests/unit/server/tv-extras.test.ts');
});
