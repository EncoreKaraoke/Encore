// ENC-TVP-001 (TVS-35a, TVS-43, TVS-46), ENC-TVP-012: every tv-perf spec runs its trace at both throttling rates, CI
// runs the `tv` and `tv-perf` projects on a fixture build, and which of the TV's legs gate a PR.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const CORE = join(import.meta.dir, '../../..');
const read = (p: string) => readFileSync(join(CORE, p), 'utf8');

test('TVS-35a: every tv-perf spec loops over TV_RATES, never a single rate', () => {
	const dir = 'tests/playwright/specs/tv-perf';
	const specs = readdirSync(join(CORE, dir)).filter((f) => f.endsWith('.perf.ts'));
	expect(specs.length).toBeGreaterThan(0);
	for (const f of specs) {
		const src = read(`${dir}/${f}`);
		expect(src, f).toContain('for (const rate of TV_RATES)');
		expect(src, f).not.toMatch(/rate:\s*\d/);
	}
	expect(read('tests/playwright/world/tv.ts')).toContain('export const TV_RATES = [6, 4] as const;');
});

const job = (file: string, name: string) => read(file).split(`\n  ${name}:`)[1]!.split('\n  # ')[0]!;

test('TVS-46: CI runs the tv project sharded in core-tv and the tv-perf project in its own job, both on the fixture build', () => {
	const tv = job('../.github/workflows/ci.yml', 'core-tv');
	expect(tv).toContain('ENCORE_FIXTURES=1 bun run build');
	expect(tv).toContain('bun x playwright test --project=tv --shard=${{ matrix.shard }}/3\n');
	expect(tv).toContain("needs.changes.outputs.tvperf == 'true'");
	expect(tv).toContain("needs.changes.outputs.tv == 'true'");
	// The fixture door (D-32) stages the states component, TV and parity specs load: each PR trigger reads it.
	const changes = job('../.github/workflows/ci.yml', 'changes');
	expect(changes).toContain("fixtures:\n              - 'core/src/lib/server/dev/**'");
	for (const out of ['component', 'tv', 'parity']) {
		const expr = changes.split(`\n      ${out}: >-`)[1]!.split('\n      # ')[0]!;
		expect(expr, out).toContain("steps.filter.outputs.fixtures == 'true'");
	}
	const gate = job('../.github/workflows/ci.yml', 'core-gate');
	expect(gate).toContain(' core-tv,');
	expect(gate).toContain('ok "$TVFIT"');
	const perf = job('../.github/workflows/ci.yml', 'tv-perf');
	expect(perf).toContain('ENCORE_FIXTURES=1 bun run build');
	expect(perf).toContain('bun run tv:perf');
	expect(JSON.parse(read('package.json')).scripts['tv:perf']).toContain('--project=tv-perf');
});

// 05 §4.9 (#2182): tv-perf on a release build, on a release branch or by hand, budgets recorded, outside core-gate. The
// traces run on core-tv-lean's build (#3785): the server's fixture door in, the TV client's own branches out.
test('core-tv-release: release branches and runs by hand size the plain build and trace the lean build', () => {
	const ci = read('../.github/workflows/ci.yml');
	expect(ci).toContain("branches: [main, 'release/**']");
	expect(ci).toContain('\n  workflow_dispatch:\n');
	const rel = job('../.github/workflows/ci.yml', 'core-tv-release');
	expect(rel).toContain(
		"if: github.event_name == 'workflow_dispatch' || startsWith(github.ref, 'refs/heads/release/')"
	);
	expect(rel).toContain("ENCORE_BUDGETS: ''");
	expect(rel).toContain("ENCORE_TV_FIXTURES: '0'");
	const steps = [
		'run: bun run build\n',
		'bun scripts/tv-bundle.mjs --json',
		'ENCORE_FIXTURES=1 bun run build',
		"! grep -rlE 'encStageAudio|encFlourish' build/client",
		'tv:perf:record'
	];
	const at = steps.map((s) => rel.indexOf(s));
	expect(at.every((i) => i >= 0)).toBe(true);
	expect(at).toEqual([...at].sort((a, b) => a - b));
	expect(job('../.github/workflows/ci.yml', 'core-gate')).not.toContain('core-tv-release');
});

// #3785: the `tv` project on a build with the server's fixture door and without the TV client's own branches.
test('core-tv-lean: release branches and runs by hand run the tv project with ENCORE_TV_FIXTURES=0', () => {
	const lean = job('../.github/workflows/ci.yml', 'core-tv-lean');
	expect(lean).toContain(
		"if: github.event_name == 'workflow_dispatch' || startsWith(github.ref, 'refs/heads/release/')"
	);
	expect(lean).toContain("ENCORE_TV_FIXTURES: '0'");
	expect(lean).toContain("ENCORE_BUDGETS: ''");
	const steps = [
		'ENCORE_FIXTURES=1 bun run build',
		"! grep -rlE 'encStageAudio|encFlourish' build/client",
		'bun x playwright test --project=tv --shard='
	];
	const at = steps.map((s) => lean.indexOf(s));
	expect(at.every((i) => i >= 0)).toBe(true);
	expect(at).toEqual([...at].sort((a, b) => a - b));
	expect(job('../.github/workflows/ci.yml', 'core-gate')).not.toContain('core-tv-lean');
	const vite = read('vite.config.ts');
	expect(vite).toContain("process.env.ENCORE_FIXTURES === '1' && process.env.ENCORE_TV_FIXTURES !== '0'");
	for (const f of ['src/lib/tv/TvApp.svelte', 'src/lib/tv/stage/stageAudio.ts']) {
		expect(read(f), f).toContain('__ENCORE_TV_FIXTURES__');
		expect(read(f), f).not.toContain('__ENCORE_FIXTURES__');
	}
});

// ENC-TVP-012: every TV leg is in core-gate, the required check; tv-perf is skipped (so passes) while budgets are off.
test('ENC-TVP-012: tv-perf, tv-bundle and css-baseline are in core-gate; nightly keeps tv-perf.json', () => {
	const gate = job('../.github/workflows/ci.yml', 'core-gate');
	const needs = /needs: \[([^\]]*)\]/
		.exec(gate)![1]!
		.split(',')
		.map((s) => s.trim());
	expect(needs).toEqual(expect.arrayContaining(['tv-bundle', 'css-baseline', 'tv-perf']));
	expect(gate).toContain('ok "$PERF"');
	const perf = job('../.github/workflows/ci.yml', 'tv-perf');
	expect(perf).toContain('scripts/tv-perf-report.mjs --base-nightly');
	expect(perf).toContain('core/tv-perf-report.html');
	expect(perf).toContain('name: tv-perf-comment');
	const nightly = job('../.github/workflows/nightly.yml', 'tv-perf');
	expect(nightly).toContain('bun run tv:perf');
	expect(nightly).toContain('core/tv-perf.json');
	expect(nightly).toContain('if: always()');
});

// ENC-TVP-002: every night, every T- state's numbers with the budgets off (the ruling on #2148), kept as an artifact.
test('ENC-TVP-002: nightly records every T- state with the budgets off', () => {
	const rec = job('../.github/workflows/nightly.yml', 'tv-perf-record');
	expect(rec).not.toContain('ENCORE_BUDGETS');
	expect(rec).toContain('ENCORE_FIXTURES=1 bun run build');
	expect(rec).toContain('bun run tv:perf:record');
	expect(rec).toContain('--report tv-perf-record.json');
	// #4251: its report reads last green night's record for the delta, with actions: read and unzip, nothing more.
	expect(rec).toContain('--base-nightly --base-artifact tv-perf-record');
	expect(rec).toContain('GITHUB_TOKEN: ${{ github.token }}');
	expect(rec).toMatch(/permissions:\n\s+contents: read\n\s+actions: read/);
	expect(rec).toMatch(/apt-get install .*\bunzip\b/);
	// Its unit test needs zip and unzip in CI's core job on every run, a PR's too, or it skips.
	const core = job('../.github/workflows/ci.yml', 'core');
	expect(core).toContain('--no-install-recommends zip unzip');
	expect(core).not.toMatch(/if: github\.event_name != 'pull_request'\n\s+run: apt-get/);
	expect(rec).toContain('core/tv-perf-record.json');
	const script = JSON.parse(read('package.json')).scripts['tv:perf:record'] as string;
	expect(script).not.toContain('ENCORE_BUDGETS');
	expect(script).toContain('--project=tv-perf per-screen.perf.ts');
	const spec = read('tests/playwright/specs/tv-perf/per-screen.perf.ts');
	// T-09, T-10 and T-11 went with the lobby rotations (#6052); every other T- state is recorded.
	for (let i = 1; i <= 16; i++) {
		const id = `T-${String(i).padStart(2, '0')}`;
		if (['T-09', 'T-10', 'T-11'].includes(id)) expect(spec).not.toContain(`id: '${id}'`);
		else expect(spec).toContain(`id: '${id}'`);
	}
	// The five extras' legs are recorded there too, each through extraLeg, so none fails on a budget alone.
	expect(script.split(' ')).toContain('extras/');
	for (const key of ['beat-visualizer', 'glow-flicker', 'dense-cheers', 'hype-meter', 'phase-crossfade']) {
		const extra = read(`tests/playwright/specs/tv-perf/extras/${key}.perf.ts`);
		expect(extra, key).toContain('extraLeg(testInfo, ');
		expect(extra, key).not.toMatch(/toBeLessThanOrEqual\(BUDGET\.heapMb\)|\.toEqual\(\[\]\)/);
	}
});

// ENC-TVP-013: the comment is posted from the base repository, never runs the PR's code, and edits one comment.
test('ENC-TVP-013: tv-perf-comment.yml edits one marked comment and checks out nothing', () => {
	const wf = read('../.github/workflows/tv-perf-comment.yml');
	expect(wf).toContain('workflow_run:');
	expect(wf).not.toContain('actions/checkout');
	expect(wf).not.toMatch(/run:[^\n]*\$\{\{\s*github\.event\.workflow_run\.head_branch/);
	expect(wf).toContain('-X PATCH "repos/$REPO/issues/comments/$id"');
	expect(wf).toContain('select(.head.sha == ');
});

test("ENC-TVP-012: tv-budgets.json needs the owner's review (CODEOWNERS)", () => {
	expect(read('../.github/CODEOWNERS')).toMatch(/^\/core\/tv-budgets\.json @OnlyOneByte$/m);
});
