// ENC-ADMA-004 (no secrets): nothing key-shaped ships in the admin's code, its catalogue or its fixtures. An admin key is
// 32 random bytes as base64url (host-key.ts), 43 characters; a run of 32 or more base64url characters mixing upper
// case, lower case and digits is what one looks like. The placeholders the screens show ("---- 1a2b") are not.
import { expect, test } from 'bun:test';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { at, read } from '$test';

const ROOTS = ['src/lib/admin', 'src/routes/admin', 'src/lib/copy/en-admin.ts', 'src/lib/copy/admin'];

function files(path: string): string[] {
	const full = at(path);
	if (!statSync(full).isDirectory()) return [path];
	return readdirSync(full).flatMap((name) => files(join(path, name)));
}

const keyShaped = (s: string) =>
	[...s.matchAll(/[A-Za-z0-9_-]{32,}/g)]
		.map((m) => m[0])
		.filter((r) => /[A-Z]/.test(r) && /[a-z]/.test(r) && /\d/.test(r));

test("the admin's source files, catalogue and fixtures hold nothing key-shaped", () => {
	const sources = ROOTS.flatMap(files).filter((f) => /\.(ts|svelte)$/.test(f));
	expect(sources).toContain('src/lib/admin/fixtures.ts');
	expect(sources).toContain('src/lib/copy/admin/access.ts');
	expect(sources.some((f) => f.startsWith('src/lib/admin/parts/'))).toBe(true);
	const found = sources.flatMap((f) => keyShaped(read(f)).map((k) => `${relative('.', f)}: ${k}`));
	expect(found).toEqual([]);
});

test('the check finds a real key, and passes a placeholder', () => {
	expect(keyShaped('k=Zr3pQ8vT1yW6nB0xL4cM9dF2hJ5kS7aE8gU1iO3qR6t')).toHaveLength(1);
	expect(keyShaped('ENCORE_WORKER_TOKEN shown as ---- 1a2b')).toEqual([]);
	expect(keyShaped('--enc-color-status-error-fg-and-something-long')).toEqual([]);
});
