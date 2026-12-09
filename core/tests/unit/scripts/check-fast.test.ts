// scripts/check-fast.mjs: which unit tests a set of changed files selects.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { repoRoot } from '$test';

const { changedFiles, relatedTests, searchKeys } = await import(join(repoRoot, 'scripts/check-fast.mjs'));

test("changed files: tracked edits anywhere, untracked only under core/ and worker/, never a checkout's scratch", () => {
	const root = mkdtempSync(join(tmpdir(), 'check-fast-'));
	const put = (path: string, text = 'x') => {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	};
	const git = (...args: string[]) => {
		const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
			cwd: root
		});
		if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
	};
	try {
		put('core/src/a.ts');
		put('docs/A.md');
		put('.gitignore', 'core/build/\n');
		git('init', '-q');
		git('add', '.');
		git('commit', '-qm', 'base');
		put('docs/A.md', 'edited');
		put('core/src/new.ts');
		put('core/build/out.js');
		put('worker/w.py');
		put('.worktrees/scratch/index.html');
		put('reviews/pr-1.md');
		expect(changedFiles('HEAD', join(root, 'core'))).toEqual(['../docs/A.md', '../worker/w.py', 'src/new.ts']);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const tests = new Map([
	['tests/unit/server/queue.test.ts', "import { add } from '$lib/server/queue';"],
	['tests/unit/server/other.test.ts', "import { x } from '$lib/server/other';"],
	['tests/unit/readme.test.ts', "readFileSync(join(root, 'docs', 'FRONTEND.md'))"],
	['tests/unit/tv/chip.test.ts', "import Chip from '../../../src/lib/tv/Chip.svelte';"]
]);

test('a source file selects the tests that import it by path', () => {
	expect(relatedTests(['src/lib/server/queue.ts'], tests)).toEqual(['tests/unit/server/queue.test.ts']);
	expect(relatedTests(['src/lib/tv/Chip.svelte'], tests)).toEqual(['tests/unit/tv/chip.test.ts']);
});

test('a non-code file selects tests by file name, and a changed test selects itself', () => {
	expect(relatedTests(['../docs/FRONTEND.md'], tests)).toEqual(['tests/unit/readme.test.ts']);
	expect(relatedTests(['tests/unit/server/other.test.ts'], tests)).toEqual(['tests/unit/server/other.test.ts']);
});

test('search keys drop the tree prefix and the extension, rune modules included', () => {
	expect(searchKeys('src/lib/client/layout.svelte.ts')).toEqual(['lib/client/layout']);
	expect(searchKeys('server.ts')).toEqual(['server.ts']);
	expect(searchKeys('../docker/compose.yaml')).toEqual(['compose.yaml']);
});
