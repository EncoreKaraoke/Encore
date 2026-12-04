// ENC-QA-035 (05 §4.6, QA-17): scripts/screen-coverage.mjs counts, per surface, the P0 + P1 screens with a passing
// parity test and a passing behaviour path in Playwright JSON reports, and lists the missing ones by ID.
import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoRoot } from '$test';

const SCRIPT = join(repoRoot, 'scripts/screen-coverage.mjs');
const dir = mkdtempSync(join(tmpdir(), 'encore-screen-coverage-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Status = 'expected' | 'unexpected' | 'flaky' | 'skipped';
/** One pairs.spec.ts spec: its `proto …` or `app …` side, as the JSON reporter nests it. */
const pair = (screen: string, status: Status, side: 'app' | 'proto' = 'app') => ({
	title: `${side} ${screen} Default @p390`,
	tests: [{ status, annotations: [{ type: 'parity-pair', description: JSON.stringify({ screen, viewport: 'p390' }) }] }]
});
// Runtime annotations ride on the result, as `test.info().annotations.push()` leaves them.
const flow = (screens: string[], status: Status) => ({
	title: 'a flow',
	tests: [
		{
			status,
			annotations: [],
			results: [{ annotations: screens.map((id) => ({ type: 'flow-screen', description: id })) }]
		}
	]
});

function run(...reports: object[]) {
	const files = reports.map((r, i) => {
		const f = join(dir, `report-${i}-${Math.random()}.json`);
		writeFileSync(f, JSON.stringify(r));
		return f;
	});
	const res = spawnSync('bun', [SCRIPT, ...files], { encoding: 'utf8' });
	expect(res.status, res.stderr).toBe(0);
	return res.stdout;
}

const row = (out: string, name: string) =>
	out
		.split('\n')
		.find((l) => l.startsWith(`${name}  `))
		?.trim()
		.split(/\s{2,}/);

test('screens.json holds the 107 P0 + P1 screens of docs/screens.md, and not A-25 TV extras', () => {
	const { surfaces } = JSON.parse(readFileSync(join(repoRoot, 'tests/parity/screens.json'), 'utf8')) as {
		surfaces: { name: string; screens: { id: string; priority: string }[] }[];
	};
	const ids = surfaces.flatMap((s) => s.screens.filter((x) => x.priority !== 'P2').map((x) => x.id));
	expect(ids).toHaveLength(107);
	expect(new Set(ids).size).toBe(107);
	expect(ids).not.toContain('A-25');
});

test('QA-17: counts per surface; only an app side counts for parity, a failure anywhere wins, skipped and flaky count for nothing', () => {
	const out = run(
		{
			suites: [
				{
					specs: [
						pair('G-06', 'expected', 'proto'),
						pair('G-06', 'expected'),
						pair('G-01', 'expected'),
						pair('G-02', 'skipped'),
						// A passing prototype side alone is not parity: the new screen was never compared.
						pair('G-03', 'expected', 'proto')
					]
				}
			]
		},
		{
			suites: [
				{
					specs: [],
					suites: [
						{
							specs: [
								pair('G-01', 'unexpected', 'proto'),
								flow(['G-06', 'T-01'], 'expected'),
								flow(['T-02'], 'flaky'),
								flow(['A-25'], 'expected')
							]
						}
					]
				}
			]
		}
	);
	expect(out).toContain('107 P0 + P1 screens, docs/screens.md at 2f83f6b');
	expect(row(out, 'Guest phone')).toEqual(['Guest phone', '37', '1', '1']);
	expect(row(out, 'TV')).toEqual(['TV', '16', '0', '1']);
	expect(row(out, 'Total')).toEqual(['Total', '107', '1', '2']);
	// Missing screens are listed by ID under their surface.
	const guest = out.slice(out.indexOf('Guest phone:'));
	expect(guest).toMatch(/no passing parity: G-01 G-02 G-03 /);
	expect(guest).not.toMatch(/no passing parity: [^\n]*G-06/);
	expect(out).toMatch(/TV:\n {2}no passing parity: T-01 [^\n]*\n {2}no passing behaviour: T-02 T-03 /);
	expect(out).toContain('A-25 TV extras: behaviour passing');
});

test('with no report it says how to run it, and fails', () => {
	const res = spawnSync('bun', [SCRIPT], { encoding: 'utf8' });
	expect(res.status).toBe(2);
	expect(res.stderr).toContain('usage: bun scripts/screen-coverage.mjs');
});
