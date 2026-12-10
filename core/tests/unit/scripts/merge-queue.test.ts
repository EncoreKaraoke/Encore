// #5393: the merge queue runs core-gate and worker-gate on every group, and behind them only the fast jobs; every
// other job a gate needs is skipped on merge_group (docs/CONTRIBUTING.md#merging).
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Step = { if?: string; run?: string };
type Job = { needs?: string | string[]; if?: string; outputs?: Record<string, string>; steps?: Step[] };
type Workflow = { on?: Record<string, { types?: string[] } | null>; true?: Workflow['on']; jobs: Record<string, Job> };

const load = (file: string) =>
	Bun.YAML.parse(readFileSync(join(import.meta.dir, '../../../../.github/workflows', file), 'utf8')) as Workflow;
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
const needs = (job: Job) => [job.needs ?? []].flat();

// Adding a job here is a decision that the queue waits for it.
const QUEUE = [
	{ file: 'ci.yml', gate: 'core-gate', fast: ['changes', 'core', 'core-lint', 'css-baseline', 'tv-bundle'] },
	{ file: 'ci-worker.yml', gate: 'worker-gate', fast: ['changes', 'worker'] }
];

for (const { file, gate, fast } of QUEUE) {
	test(`${file}: ${gate} runs on merge_group, and every job it needs is fast or skipped there`, () => {
		const wf = load(file);
		expect((wf.on ?? wf.true)!.merge_group?.types).toEqual(['checks_requested']);
		expect(wf.jobs[gate]!.if).toBe('always()');
		const outputs = wf.jobs.changes!.outputs!;
		for (const name of needs(wf.jobs[gate]!).filter((n) => !fast.includes(n))) {
			const cond = wf.jobs[name]!.if ?? '';
			expect(cond, name).not.toContain('merge_group');
			const used = [...cond.matchAll(/needs\.changes\.outputs\.(\w+)/g)].map((m) => m[1]!);
			expect(used.length, `${name} has no changes-output trigger`).toBeGreaterThan(0);
			for (const out of used) {
				// 'false' on merge_group: off in the queue, or PR-only.
				expect(flat(outputs[out]!), `${name} <- ${out}`).toMatch(
					/^\$\{\{ github\.event_name (!= 'merge_group'|== 'pull_request') && .* \|\| 'false' \}\}$/
				);
			}
		}
	});
}

// C-1211-11: drafts leave the runner-heavy Playwright jobs to main's and the queue's runs, and run them once ready.
test('ci.yml: a draft PR skips core-parity, core-component and core-tv; ready_for_review runs them', () => {
	const wf = load('ci.yml');
	expect((wf.on ?? wf.true)!.pull_request?.types).toContain('ready_for_review');
	for (const name of ['core-parity', 'core-component', 'core-tv'])
		expect(flat(wf.jobs[name]!.if!), name).toContain('github.event.pull_request.draft != true');
});

test("ci.yml: a queue group's core job skips gate:measured", () => {
	const step = load('ci.yml').jobs.core!.steps!.find((s) => s.run === 'bun run gate:measured')!;
	expect(step.if).toContain("github.event_name != 'merge_group'");
});
