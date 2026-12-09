// 00-shell: which admin pages are a nav row's own (their back link goes on the laptop), and which sit under one.
import { plugin } from 'bun';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';

// nav.ts imports the icon components. Loaded with no Svelte loader, Bun caches each as its path string, and every
// later render test in the same `bun test` process (check:fast's related set) gets the string, not a component.
plugin({
	name: 'svelte-server',
	setup(build) {
		build.onLoad({ filter: /\.svelte$/ }, ({ path }) => ({
			contents: compile(readFileSync(path, 'utf8'), { filename: path, generate: 'server' }).js.code,
			loader: 'js'
		}));
	}
});
const { isNavRow } = await import('$lib/admin/shell/nav');

test("a nav row's own page is one; a page under a row is not", () => {
	for (const path of ['/admin/profile', '/admin/library', '/admin/accounts', '/admin/workers/', '/admin'])
		expect(isNavRow(path), path).toBe(true);
	for (const path of ['/admin/workers/stage-gpu', '/admin/library/valerie', '/admin/accounts/theo', '/admin/more'])
		expect(isNavRow(path), path).toBe(false);
});
