// #5765: scripts/flow-select.mjs, the flow specs a PR's core-flow runs, from Playwright's `--only-changed --list`.
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { repoRoot } from '$test';

const { selectFlow, routeReach } = (await import(join(repoRoot, 'scripts/flow-select.mjs'))) as {
	selectFlow: (
		listed: string,
		opts?: { lessFuzz?: boolean; extra?: string[] }
	) => { files: string[]; shards: number[] };
	routeReach: (changed: string[], root: string) => string[];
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

test('the route walk adds its files once, sorted, under the same fuzz rule', () => {
	const listed = list(line('07-cheer.spec.ts'));
	const extra = [spec('13-playlists.spec.ts'), spec('07-cheer.spec.ts'), spec('fuzz.spec.ts')];
	expect(selectFlow(listed, { extra, lessFuzz: true }).files).toEqual([
		spec('07-cheer.spec.ts'),
		spec('13-playlists.spec.ts')
	]);
});

// #6175: #6133 changed these two and no flow spec ran; 13-playlists opens /playlists, whose page imports both.
test('#6175: a change a page imports reaches the specs that open that page', () => {
	for (const file of ['src/lib/client/playlists/PlaylistPage.svelte', 'src/lib/client/songs/add.svelte.ts'])
		expect(routeReach([file], repoRoot), file).toContain(spec('13-playlists.spec.ts'));
});

// TS's `.js` spelling of a `.ts` file: `$lib/utils.js` is utils.ts, `toggle/index.js` is toggle/index.ts.
test('#6175: a `.js`-suffixed import of a `.ts` file is followed', () => {
	for (const file of ['src/lib/utils.ts', 'src/lib/components/ui/toggle/index.ts'])
		expect(routeReach([file], repoRoot).length, file).toBeGreaterThan(0);
});

test('the route walk adds nothing for a change outside app code, or one no page imports', () => {
	expect(routeReach(['docs/E2E.md', 'tests/unit/scripts/flow-select.test.ts'], repoRoot)).toEqual([]);
	expect(routeReach(['src/routes/api/me/playlists/+server.ts'], repoRoot)).toEqual([]);
});
