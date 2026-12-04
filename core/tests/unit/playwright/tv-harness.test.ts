// ENC-TVP-001 (TVS-35a, TVS-43, TVS-46): every tv-perf spec runs its trace at both throttling rates, and CI runs the
// `tv` and `tv-perf` projects on a fixture build.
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

test('TVS-46: CI runs the tv and tv-perf projects on the fixture build', () => {
	const job = read('../.github/workflows/ci.yml').split('\n  core-fuzz:')[1]!.split('\n  # ')[0]!;
	expect(job).toContain('ENCORE_FIXTURES=1 bun run build');
	expect(job).toContain('bun x playwright test --project=tv --project=tv-perf');
});
