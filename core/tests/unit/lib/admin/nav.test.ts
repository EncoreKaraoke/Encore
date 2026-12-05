// 00-shell: which admin pages are a nav row's own (their back link goes on the laptop), and which sit under one.
import { expect, test } from 'bun:test';
import { isNavRow } from '$lib/admin/shell/nav';

test("a nav row's own page is one; a page under a row is not", () => {
	for (const path of ['/admin/profile', '/admin/library', '/admin/accounts', '/admin/workers/', '/admin'])
		expect(isNavRow(path), path).toBe(true);
	for (const path of ['/admin/workers/stage-gpu', '/admin/library/valerie', '/admin/accounts/theo', '/admin/more'])
		expect(isNavRow(path), path).toBe(false);
});
