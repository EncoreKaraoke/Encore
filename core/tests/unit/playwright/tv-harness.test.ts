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

test('TVS-46: CI runs the tv project in core-fuzz and the tv-perf project in its own job, both on the fixture build', () => {
	const fuzz = job('../.github/workflows/ci.yml', 'core-fuzz');
	expect(fuzz).toContain('ENCORE_FIXTURES=1 bun run build');
	expect(fuzz).toContain('bun x playwright test --project=tv\n');
	const perf = job('../.github/workflows/ci.yml', 'tv-perf');
	expect(perf).toContain('ENCORE_FIXTURES=1 bun run build');
	expect(perf).toContain('bun run tv:perf');
	expect(JSON.parse(read('package.json')).scripts['tv:perf']).toContain('--project=tv-perf');
});

// ENC-TVP-012: the timing traces report on PRs without blocking one (runner timing is noisy) until the owner makes
// the job required; the deterministic legs (tv-bundle, css-baseline's CSS-111 and TV denylist) are in core-gate.
test('ENC-TVP-012: tv-perf is not in core-gate; tv-bundle and css-baseline are; nightly keeps tv-perf.json', () => {
	const gate = job('../.github/workflows/ci.yml', 'core-gate');
	const needs = /needs: \[([^\]]*)\]/
		.exec(gate)![1]!
		.split(',')
		.map((s) => s.trim());
	expect(needs).toContain('tv-bundle');
	expect(needs).toContain('css-baseline');
	expect(needs).not.toContain('tv-perf');
	const nightly = job('../.github/workflows/nightly.yml', 'tv-perf');
	expect(nightly).toContain('bun run tv:perf');
	expect(nightly).toContain('core/tv-perf.json');
	expect(nightly).toContain('if: always()');
});

test("ENC-TVP-012: tv-budgets.json needs the owner's review (CODEOWNERS)", () => {
	expect(read('../.github/CODEOWNERS')).toMatch(/^\/core\/tv-budgets\.json @OnlyOneByte$/m);
});
