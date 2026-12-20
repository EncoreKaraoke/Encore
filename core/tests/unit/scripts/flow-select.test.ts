// #5765: scripts/flow-select.mjs, the flow specs a PR's core-flow runs, from Playwright's `--only-changed --list`.
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { repoRoot } from '$test';

const { selectFlow } = (await import(join(repoRoot, 'scripts/flow-select.mjs'))) as {
	selectFlow: (listed: string, opts?: { lessFuzz?: boolean }) => { files: string[]; shards: number[] };
};

const line = (file: string, title = 'a test') => `  [flow] › flow/${file}:20:1 › ${title}`;
const list = (...lines: string[]) => ['Listing tests:', ...lines, `Total: ${lines.length} tests`].join('\n');
const spec = (f: string) => `tests/playwright/specs/flow/${f}`;

test('nothing reaches the change (a docs-only PR): no files, no shards, so core-flow skips', () => {
	expect(selectFlow('Listing tests:\nTotal: 0 tests in 0 files')).toEqual({ files: [], shards: [] });
});

test('each file once, sorted; two or more files split over 2 shards', () => {
	const listed = list(
		line('line-edit.spec.ts'),
		line('line-edit-host.spec.ts', 'H-06: Alex moves Yan'),
		line('line-edit-host.spec.ts', 'locked line')
	);
	expect(selectFlow(listed)).toEqual({
		files: [spec('line-edit-host.spec.ts'), spec('line-edit.spec.ts')],
		shards: [1, 2]
	});
});

test('one file is one shard', () => {
	expect(selectFlow(list(line('05-wait.spec.ts'))).shards).toEqual([1]);
});

test("core-fuzz's 5 files are left out only when core-fuzz runs too", () => {
	const listed = list(line('01-join.spec.ts'), line('fuzz.spec.ts'), line('07-cheer.spec.ts'));
	expect(selectFlow(listed, { lessFuzz: true }).files).toEqual([spec('07-cheer.spec.ts')]);
	expect(selectFlow(listed).files).toHaveLength(3);
	expect(selectFlow(list(line('harness.spec.ts')), { lessFuzz: true })).toEqual({ files: [], shards: [] });
});
