// scripts/check-fast.mjs: which unit tests a set of changed files selects.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { repoRoot } from '$test';

const { changedFiles, deletedAndImporters, relatedTests, searchKeys } = await import(
	join(repoRoot, 'scripts/check-fast.mjs')
);

/** A throwaway repo with `files` committed as the base, then `after`'s edits on top, uncommitted. */
function inRepo(
	files: Record<string, string>,
	after: (put: (path: string, text?: string) => void, root: string, git: (...args: string[]) => void) => void
) {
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
	const done = () => rmSync(root, { recursive: true, force: true });
	try {
		for (const [path, text] of Object.entries(files)) put(path, text);
		git('init', '-q');
		git('add', '.');
		git('commit', '-qm', 'base');
		after(put, root, git);
	} catch (e) {
		done();
		throw e;
	}
	return { core: join(root, 'core'), done };
}

test("changed files: tracked edits anywhere, untracked only under core/ and worker/, never a checkout's scratch", () => {
	const repo = inRepo({ 'core/src/a.ts': 'x', 'docs/A.md': 'x', '.gitignore': 'core/build/\n' }, (put) => {
		put('docs/A.md', 'edited');
		put('core/src/new.ts');
		put('core/build/out.js');
		put('worker/w.py');
		put('.worktrees/scratch/index.html');
		put('reviews/pr-1.md');
	});
	try {
		expect(changedFiles('HEAD', repo.core)).toEqual(['../docs/A.md', '../worker/w.py', 'src/new.ts']);
	} finally {
		repo.done();
	}
});

test('a deleted module selects the tests of the files that imported it at the merge base', () => {
	const repo = inRepo(
		{
			'core/src/lib/gone.ts': 'export const g = 1;',
			'core/src/lib/user.ts': "import { g } from '$lib/gone';",
			'core/src/lib/other.ts': 'export const o = 2;',
			// Names the path but imports nothing: not an importer.
			'core/README.md': 'See src/lib/gone.ts.'
		},
		(_, root) => rmSync(join(root, 'core/src/lib/gone.ts'))
	);
	try {
		const left = deletedAndImporters('HEAD', repo.core);
		expect(left).toEqual(['src/lib/gone.ts', 'src/lib/user.ts']);
		const unit = new Map([
			['tests/unit/user.test.ts', "import { u } from '$lib/user';"],
			['tests/unit/other.test.ts', "import { o } from '$lib/other';"]
		]);
		expect(relatedTests(left, unit)).toEqual(['tests/unit/user.test.ts']);
		// A deletion is not a change to format or lint.
		expect(changedFiles('HEAD', repo.core)).toEqual([]);
	} finally {
		repo.done();
	}
});

test("a moved module (git mv) counts its old path as deleted, so its old importers' tests run", () => {
	const repo = inRepo(
		{
			'core/src/lib/old.ts': 'export const g = 1;',
			'core/src/lib/user.ts': "import { g } from '$lib/old';"
		},
		(_, __, git) => git('mv', 'core/src/lib/old.ts', 'core/src/lib/new.ts')
	);
	try {
		expect(deletedAndImporters('HEAD', repo.core)).toEqual(['src/lib/old.ts', 'src/lib/user.ts']);
		expect(changedFiles('HEAD', repo.core)).toEqual(['src/lib/new.ts']);
	} finally {
		repo.done();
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
