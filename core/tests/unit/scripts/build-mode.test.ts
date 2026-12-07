// scripts/build-mode.mjs: `bun run build` fails when the client came out dev-compiled (#3571).
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(import.meta.dir, '../../../scripts/build-mode.mjs');
let root = '';

beforeAll(() => void (root = mkdtempSync(join(tmpdir(), 'build-mode-'))));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Runs the check over a client dir holding `files` (paths relative to it). */
function run(files: Record<string, string>) {
	const dir = mkdtempSync(join(root, 'client-'));
	for (const [name, text] of Object.entries(files)) {
		mkdirSync(join(dir, name, '..'), { recursive: true });
		writeFileSync(join(dir, name), text);
	}
	const r = spawnSync(process.execPath, [script, '--dir', dir], { encoding: 'utf8' });
	return { status: r.status, out: r.stdout + r.stderr };
}

test('a prod client passes', () => {
	expect(run({ '_app/immutable/chunks/a.js': 'export const a=1;' }).status).toBe(0);
});

test("Kit's dev-only text in a nested chunk fails and names the file", () => {
	const r = run({
		'_app/immutable/chunks/a.js': 'export const a=1;',
		'_app/immutable/chunks/b.js': 'throw new Error("Cannot call replaceState(...) before router is initialized")'
	});
	expect(r.status).toBe(1);
	expect(r.out).toContain('the client is a dev build');
	expect(r.out).toContain('b.js');
});

test('the text outside a .js file does not count', () => {
	expect(run({ 'notes.txt': 'before router is initialized' }).status).toBe(0);
});

test('a missing client dir is an error, not a pass', () => {
	const r = spawnSync(process.execPath, [script, '--dir', join(root, 'nope')], { encoding: 'utf8' });
	expect(r.status).toBe(2);
});
