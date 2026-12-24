// ENC-TVP-012, ENC-TVP-013: scripts/tv-perf-report.mjs against seeded Playwright JSON reports. A seeded regression on
// each leg fails the job naming the leg and the metric; the report and the PR comment carry the delta against main.
import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoRoot } from '$test';

const SCRIPT = join(repoRoot, 'scripts/tv-perf-report.mjs');
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const perf = (medianFps: number, extra: Record<string, unknown> = {}) => ({
	leg: 'perf',
	state: 'singing',
	rate: 6,
	medianFps,
	p5Fps: 58,
	p95GapMs: 17.2,
	worstGapMs: 34,
	gapsOver: 0,
	longTasks: 0,
	gapBuckets: [170, 5, 2, 0, 0],
	...extra
});
const damage = {
	leg: 'damage',
	state: 'singing',
	rate: 6,
	paintsOutside: 0,
	frames: [
		{ frame: 40, px2: 9000, layers: [{ layer: '12', px2: 9000 }] },
		{ frame: 7, px2: 300, layers: [{ layer: '3', px2: 300 }] }
	]
};

/** A report with t04.perf.ts's traces, failing with `error` when given. */
const report = (metrics: object[], error?: string) => ({
	suites: [
		{
			file: 't04.perf.ts',
			specs: [
				{
					title: 'T-04 singing at 6× CPU',
					ok: !error,
					tests: [
						{
							status: error ? 'unexpected' : 'expected',
							annotations: metrics.map((m) => ({ type: 'tv-perf metrics', description: JSON.stringify(m) })),
							results: [error ? { error: { message: error } } : {}]
						}
					]
				}
			]
		}
	]
});

function run(now: object, base?: object, args: string[] = []) {
	const dir = mkdtempSync(join(tmpdir(), 'tv-perf-report-'));
	dirs.push(dir);
	writeFileSync(join(dir, 'tv-perf.json'), JSON.stringify(now));
	if (base) writeFileSync(join(dir, 'base.json'), JSON.stringify(base));
	const p = Bun.spawnSync(
		['bun', SCRIPT, ...(base ? ['--base', 'base.json'] : []), '--html', 'r.html', '--comment', 'c.md', ...args],
		{ cwd: dir, env: { ...process.env, GITHUB_STEP_SUMMARY: '' } }
	);
	const file = (f: string) => readFileSync(join(dir, f), 'utf8');
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString(), file };
}

test('a report within budget passes and says so', () => {
	const r = run(report([perf(60), damage]));
	expect(r.code).toBe(0);
	expect(r.out).toContain('tv-perf: pass, 2 trace(s) within budget');
});

// The helpers' own failure lines (world/tv.ts), one seeded per metric, each with the leg it belongs to.
const SEEDED: [string, string, string][] = [
	['fps: median 41.0, under 60, singing at 6× CPU', 'perf', 'median fps'],
	['fps: p5 30.2, under 55, singing at 6× CPU', 'perf', 'p5 fps'],
	['frames: 3 gaps over 50 ms (worst 120 ms), singing at 6× CPU', 'perf', 'frames over the gap budget'],
	['long task: 82 ms at 1200 ms, singing at 6× CPU', 'perf', 'long tasks'],
	['layout in rAF: 4 Layout/UpdateLayoutTree inside requestAnimationFrame, singing at 6× CPU', 'perf', 'layout in rAF'],
	['layout shift: 0.0123 while held, T-02 No worker at 6× CPU', 'perf', 'layout shift'],
	['DOM: 900 nodes, over 799', 'perf', 'DOM nodes'],
	['layers: 6 promoted layers at once, over 4: a; b', 'perf', 'promoted layers'],
	['animations: 5 running, over 4', 'perf', 'animations'],
	[
		'frame guard: turned phase-crossfade off (long-frames, median 59.9 fps, 1 long frames)',
		'perf',
		'extra turned off by the frame guard'
	],
	[
		'paint outside the exempt boxes between lines: 40 × 20 at 0,500 (layer 7), singing at 6× CPU',
		'damage',
		'paint outside the exempt boxes'
	],
	[
		'exempt box [data-damage-exempt=time] painted 4.0/s, over 1/s, singing at 6× CPU',
		'damage',
		'exempt box paint rate'
	],
	[
		'layout between lines: 3 (from the nearest line: 400 ms; causes: #text Added to layout ×3), singing at 6× CPU',
		'damage',
		'recalc between lines'
	],
	[
		'style recalc between lines: 2 (from the nearest line: 400 ms; causes: none traced), singing at 6× CPU',
		'damage',
		'recalc between lines'
	],
	// #4488: each counted pass's size and the events near it.
	[
		'style recalc between lines: 1 (from the nearest line: 3598 ms; causes: none traced; passes: UpdateLayoutTree 0 elements [FireAnimationFrame@-1 FunctionCall:d@-1]), T-04 theo at 6× CPU',
		'damage',
		'recalc between lines'
	],
	['overdraw: 2.6× the viewport on T-04', 'overdraw', 'overdraw'],
	['heap: 44 MB, over 40 MB', 'memory', 'JS heap'],
	// memory.perf.ts's own lines (tv-perf-rules.ts) and latency.perf.ts's (#4229).
	['heap not flat: song 3 is 3.1 MB over song 1, 6× CPU', 'memory', 'JS heap'],
	['page: 212.0 MB, not under 200 MB, 6× CPU', 'memory', 'page memory'],
	['grew: rows 4 → 9, over +0, 6× CPU', 'memory', 'song 3 over song 1'],
	['first lyric: 1900 ms, over 1500 ms', 'latency', 'first lyric'],
	['d-pad to focus: a press painted in 61 ms, not under 50', 'latency', 'D-pad to focus']
];

for (const [line, leg, metric] of SEEDED)
	test(`a seeded ${leg} regression (${metric}) fails the job naming its leg and metric`, () => {
		const r = run(report([perf(60)], `tvPerf(page) found:\n${line}\n\nexpect(received).toBe(expected)`));
		expect(r.code).toBe(1);
		expect(r.out).toContain(`tv-perf: FAIL leg ${leg} · ${metric}: ${line}`);
	});

test('a failure with no budget line still fails, by its first line', () => {
	const r = run(report([], 'Timeout 300000ms exceeded.'));
	expect(r.code).toBe(1);
	expect(r.out).toContain('FAIL leg tv-perf · test failed: Timeout 300000ms exceeded.');
});

test('no report is exit 2, not a pass', () => {
	const dir = mkdtempSync(join(tmpdir(), 'tv-perf-report-'));
	dirs.push(dir);
	expect(Bun.spawnSync(['bun', SCRIPT], { cwd: dir }).exitCode).toBe(2);
});

test("the comment: marker, summary first, over-budget lines in words, and each number's delta against main", () => {
	const r = run(report([perf(55)], 'x found:\nfps: median 55.0, under 60, singing at 6× CPU'), report([perf(60)]));
	const c = r.file('c.md');
	expect(c.split('\n')[0]).toBe('<!-- tv-perf-report -->');
	expect(c.split('\n')[1]).toMatch(
		/^\*\*tv-perf: FAIL, 1 over budget \(perf · median fps\); delta against base\.json\.\*\*$/
	);
	expect(c.indexOf('**Over budget**')).toBeLessThan(c.indexOf('| trace |'));
	expect(c).toContain('- perf · median fps: fps: median 55.0, under 60');
	expect(c).toContain('| t04.perf.ts singing at 6× | 55 (-5, worse) | 58 (±0) |');
});

test('the HTML report is self-contained, lists failures first in words, and shows T-04 damage largest frame first', () => {
	const r = run(report([perf(55), damage], 'x found:\nfps: median 55.0, under 60, singing at 6× CPU'));
	const h = r.file('r.html');
	expect(h).not.toMatch(/(src|href)="?https?:/);
	expect(h).not.toMatch(/<script|<link/);
	expect(h.indexOf('<h2>Over budget</h2>')).toBeLessThan(h.indexOf('<h2>Frame timing'));
	expect(h).toContain('<strong>FAIL perf · median fps</strong>');
	expect(h).toContain('aria-label="Frame times per trace"');
	const t04 = h.split('<h2>T-04 damage per frame')[1]!;
	expect(t04.indexOf('<td>40</td>')).toBeLessThan(t04.indexOf('<td>7</td>'));
	expect(t04).toContain('12: 9000');
	expect(h).toContain('No overdraw sample in this run.');
});

test('the overdraw table lists each screen and rate with its peak', () => {
	const od = { leg: 'overdraw', state: 'T-02', rate: 6, peakViewports: 1.4 };
	const h = run(report([od])).file('r.html');
	expect(h.split('<h2>Overdraw per screen')[1]).toContain('<tr><td>T-02</td><td>6×</td><td class="n">1.4</td></tr>');
});

test('a trace Playwright lists on the test and on its result counts once (#4229)', () => {
	const r = report([perf(60)]);
	const t = r.suites[0]!.specs[0]!.tests[0]!;
	t.results = [{ annotations: t.annotations } as never];
	const out = run(r);
	expect(out.out).toContain('tv-perf: pass, 1 trace(s) within budget');
	expect(out.file('c.md').match(/\| t04\.perf\.ts singing at 6× \|/g)).toHaveLength(1);
});

const mem = {
	leg: 'memory',
	state: 'T-04',
	rate: 6,
	heapMb: [21.4, 22.0, 21.9],
	pageMb: 88.2,
	song1: { rows: 4, nodes: 310 },
	song3: { rows: 4, nodes: 318 },
	over: 0
};
const lyric = { leg: 'latency', state: 'T-04/first-lyric', rate: 6, firstLyricMs: 912, over: 0 };
const dpad = { leg: 'latency', state: 'T-07/d-pad', rate: 4, focusMs: [12, 14, 11], over: 0 };

test("the memory and latency tables list each night's numbers (#4229)", () => {
	const h = run(report([mem, lyric, dpad])).file('r.html');
	expect(h.split('<h2>Heap per song')[1]).toContain(
		'<tr><td>6×</td><td class="n">21.4, 22, 21.9 <small>new</small></td><td class="n">88.2 <small>new</small></td><td>rows 4 → 4, nodes 310 → 318</td><td class="n">0</td></tr>'
	);
	const lat = h.split('<h2>Latency')[1]!;
	expect(lat).toContain(
		'<tr><td>T-04/first-lyric</td><td>6×</td><td class="n">912 <small>new</small></td><td class="n">0</td></tr>'
	);
	expect(lat).toContain(
		'<tr><td>T-07/d-pad</td><td>4×</td><td class="n">12, 14, 11 <small>new</small></td><td class="n">0</td></tr>'
	);
	const none = run(report([perf(60)])).file('r.html');
	expect(none).toContain('No memory trace in this run.');
	expect(none).toContain('No latency trace in this run.');
});

test("memory and latency show each number's change against the base, worse marked, and fail nothing (#4251)", () => {
	const worse = [
		{ ...mem, heapMb: [21.4, 22.5, 23.4], pageMb: 80.1 },
		{ ...lyric, firstLyricMs: 1012 },
		{ ...dpad, focusMs: [12, 9, 11] }
	];
	const r = run(report(worse), report([mem, lyric, dpad]));
	expect(r.code).toBe(0);
	const heap = r.file('r.html').split('<h2>Heap per song')[1]!;
	expect(heap).toContain('21.4, 22.5, 23.4 <small>+1.5 <b>worse</b></small>');
	expect(heap).toContain('80.1 <small>-8.1</small>');
	const lat = r.file('r.html').split('<h2>Latency')[1]!;
	expect(lat).toContain('1012 <small>+100 <b>worse</b></small>');
	expect(lat).toContain('12, 9, 11 <small>-2</small>');
});

// The nightly record's base (#4251): the last nightly whose tv-perf-record job passed, from its own artifact. The test
// zips the artifact and the report unzips it; CI's core job installs both.
const zipTools = !!(Bun.which('zip') && Bun.which('unzip'));
test.skipIf(!zipTools)('--base-artifact tv-perf-record reads the last green record night', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'tv-perf-report-'));
	dirs.push(dir);
	writeFileSync(join(dir, 'tv-perf-record.json'), JSON.stringify(report([mem])));
	Bun.spawnSync(['zip', '-q', 'a.zip', 'tv-perf-record.json'], { cwd: dir });
	const zip = readFileSync(join(dir, 'a.zip'));
	writeFileSync(join(dir, 'now.json'), JSON.stringify(report([{ ...mem, pageMb: 90.2 }])));
	const asked: string[] = [];
	const job = (name: string, conclusion: string) => ({ name: `${name} · its title`, conclusion });
	const runs = [
		{ id: 2, head_sha: 'b'.repeat(40) },
		{ id: 1, head_sha: 'a'.repeat(40) }
	];
	const routes: Record<string, unknown> = {
		'/repos/o/r/actions/workflows/nightly.yml/runs': { workflow_runs: runs },
		// Run 2's record job failed; its tv-perf job passing doesn't count for the record.
		'/repos/o/r/actions/runs/2/jobs': { jobs: [job('tv-perf-record', 'failure'), job('tv-perf', 'success')] },
		'/repos/o/r/actions/runs/1/jobs': { jobs: [job('tv-perf', 'skipped'), job('tv-perf-record', 'success')] },
		'/repos/o/r/actions/runs/1/artifacts': { artifacts: [{ id: 9, expired: false }] }
	};
	const server = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		fetch(req) {
			const u = new URL(req.url);
			asked.push(u.pathname + u.search);
			if (u.pathname === '/repos/o/r/actions/artifacts/9/zip') return new Response(zip);
			return u.pathname in routes ? Response.json(routes[u.pathname]) : new Response('no', { status: 404 });
		}
	});
	try {
		const args = ['--report', 'now.json', '--html', 'r.html', '--base-nightly', '--base-artifact', 'tv-perf-record'];
		const p = Bun.spawn(['bun', SCRIPT, ...args], {
			cwd: dir,
			stdout: 'pipe',
			env: {
				...process.env,
				GITHUB_STEP_SUMMARY: '',
				GITHUB_API_URL: server.url.origin,
				GITHUB_REPOSITORY: 'o/r',
				GITHUB_TOKEN: 't'
			}
		});
		const out = await new Response(p.stdout).text();
		expect(await p.exited).toBe(0);
		expect(out).toContain('delta against nightly run 1 (aaaaaaaa) on main');
		expect(asked).toContain('/repos/o/r/actions/runs/1/artifacts?name=tv-perf-record');
		expect(readFileSync(join(dir, 'r.html'), 'utf8')).toContain('90.2 <small>+2 <b>worse</b></small>');
	} finally {
		await server.stop(true);
	}
});

test('the run summary carries the memory and latency rows with their change, ahead of the fps table', () => {
	const now = [perf(60), { ...mem, heapMb: [21.4, 22.5, 23.4] }, { ...lyric, firstLyricMs: 1012 }, dpad];
	const c = run(report(now), report([perf(60), mem, lyric, dpad])).file('c.md');
	expect(c).toContain('| T-04 at 6× | 21.4, 22.5, 23.4 | 23.4 (+1.5, worse) | 88.2 (±0) |');
	expect(c).toContain('| T-04/first-lyric at 6× | 1012 | 1012 (+100, worse) |');
	expect(c).toContain('| T-07/d-pad at 4× | 12, 14, 11 | 14 (±0) |');
	expect(c.indexOf('| memory |')).toBeLessThan(c.indexOf('| trace |'));
	expect(c.indexOf('| latency |')).toBeLessThan(c.indexOf('| trace |'));
	// A run with neither leg (the PR's tv-perf job) keeps its comment as it was.
	const plain = run(report([perf(60)])).file('c.md');
	expect(plain).not.toContain('| memory |');
	expect(plain).not.toContain('| latency |');
	// A trace with no numbers shows `–`, as its change cells do, not a blank cell (the #4282 review).
	const bare = run(
		report([
			{ leg: 'memory', state: 'T-04', rate: 6 },
			{ ...dpad, focusMs: [] }
		])
	).file('c.md');
	expect(bare).toContain('| T-04 at 6× | – | – | – |');
	expect(bare).toContain('| T-07/d-pad at 4× | – | – |');
});

test("the extras table lists each extra's heap with its change, worse marked, and fails nothing", () => {
	const hype = { leg: 'extra', extra: 'glow-flicker', state: 'T-04 theo + glow-flicker', rate: 6, heapAddedMb: 0.4 };
	const words = { leg: 'extra', extra: 'beat-visualizer', state: 'T-14 theo + beat-visualizer', rate: 4, over: 0 };
	const r = run(report([{ ...hype, heapAddedMb: 1.3, over: 1 }, words]), report([hype]));
	expect(r.code).toBe(0);
	const ex = r.file('r.html').split('<h2>Extras')[1]!;
	expect(ex).toContain(
		'<tr><td>glow-flicker</td><td>T-04 theo + glow-flicker</td><td>6×</td><td class="n">1.3 <small>+0.9 <b>worse</b></small></td><td class="n">1</td></tr>'
	);
	expect(ex).toContain('<td>4×</td><td class="n">–</td><td class="n">0</td></tr>');
	expect(run(report([perf(60)])).file('r.html')).toContain('No extras trace in this run.');
});

test('the harness and seeded self-tests are left out of the numbers', () => {
	for (const file of ['harness.perf.ts', 'seeded.perf.ts']) {
		const self = report([perf(10)]);
		self.suites[0]!.file = file;
		const r = run(self);
		expect(r.code, file).toBe(0);
		expect(r.out, file).toContain('0 trace(s) within budget');
	}
});

test('the comment is capped in bytes at a line end, as the comment workflow caps it', () => {
	const many = Array.from({ length: 1500 }, (_, i) => `fps: median ${i} · – under 60, singing at 6× CPU`).join('\n');
	const c = run(report([perf(10)], `x found:\n${many}`)).file('c.md');
	expect(Buffer.byteLength(c)).toBeLessThanOrEqual(60000);
	expect(c.endsWith('\n')).toBe(true);
});
