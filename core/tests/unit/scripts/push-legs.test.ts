// #5393: scripts/push-legs.mjs, which Playwright legs a push to main runs, PR by PR, from each merged PR head's checks.
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { repoRoot } from '$test';

const { legsToRun, prOf } = (await import(join(repoRoot, 'scripts/push-legs.mjs'))) as {
	legsToRun: (heads: ({ name: string; conclusion: string | null }[] | null)[]) => Record<string, boolean>;
	prOf: (message: string) => string | null;
};

const shards = (name: string, n: number, conclusion: string) =>
	Array.from({ length: n }, (_, i) => ({ name: `${name} (${i + 1}/${n})`, conclusion }));
/** A PR head's runs: each leg passed, or skipped by its PR trigger. */
const head = (passed: { component?: boolean; tv?: boolean; parity?: boolean }) => [
	{ name: 'core-gate', conclusion: 'success' },
	{ name: 'core-tv-release · tv-perf on a release build without the TV fixture branches', conclusion: 'skipped' },
	...shards('core-component', 5, passed.component ? 'success' : 'skipped'),
	...shards('core-tv', 3, passed.tv ? 'success' : 'skipped'),
	...shards('core-parity', 3, passed.parity ? 'success' : 'skipped')
];
const UI = head({ component: true, tv: true, parity: true });
const SERVER_ONLY = head({});

test('a UI PR that passed all three on its head: the push skips them', () => {
	expect(legsToRun([UI])).toEqual({ component: false, tv: false, parity: false });
});

test('ci.yml alone (its `parity` and `tvperf` triggers): the push runs core-component, which the head skipped', () => {
	expect(legsToRun([head({ tv: true, parity: true })])).toEqual({ component: true, tv: false, parity: false });
});

test('ws/tv.ts with other server code (`tvspec`): the push runs core-component and core-parity', () => {
	expect(legsToRun([head({ tv: true })])).toEqual({ component: true, tv: false, parity: true });
});

test('a batched push: a server-only PR beside a UI PR still runs all three', () => {
	expect(legsToRun([UI, SERVER_ONLY])).toEqual({ component: true, tv: true, parity: true });
	expect(legsToRun([UI, UI])).toEqual({ component: false, tv: false, parity: false });
});

test('anything it cannot read, or a shard that did not pass, runs the leg', () => {
	expect(legsToRun([])).toEqual({ component: true, tv: true, parity: true });
	expect(legsToRun([UI, null])).toEqual({ component: true, tv: true, parity: true });
	expect(legsToRun([[]])).toEqual({ component: true, tv: true, parity: true });
	const red = UI.map((r) => (r.name === 'core-parity (2/3)' ? { ...r, conclusion: 'failure' } : r));
	expect(legsToRun([red])).toEqual({ component: false, tv: false, parity: true });
});

test("a squash commit's PR is its subject's last (#N)", () => {
	expect(prOf('refactor(server): jobs take their own deps (#5430) (#5636)\n\nbody (#1)')).toBe('5636');
	expect(prOf('ci: a direct commit')).toBeNull();
});
