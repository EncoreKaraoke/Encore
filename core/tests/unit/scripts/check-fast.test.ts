// scripts/check-fast.mjs: which unit tests a set of changed files selects.
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { repoRoot } from '$test';

const { relatedTests, searchKeys } = await import(join(repoRoot, 'scripts/check-fast.mjs'));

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
