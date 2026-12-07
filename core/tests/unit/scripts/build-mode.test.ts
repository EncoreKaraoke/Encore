// scripts/build-mode.mjs: `bun run build` fails when the client came out dev-compiled (#3571).
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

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
	expect(run({ 'a.js': 'export const a=1;', 'notes.txt': 'before router is initialized' }).status).toBe(0);
});

test('a client dir with no .js files is an error, not a pass', () => {
	const r = run({ 'notes.txt': 'nothing here' });
	expect(r.status).toBe(2);
	expect(r.out).toContain('no .js files');
});

// The marker only works while Kit's dev-only throw carries it: a Kit upgrade that rewords it fails here, not silently.
test("the marker is still in the installed Kit's dev-only client code", () => {
	const marker = readFileSync(script, 'utf8').match(/const DEV_ONLY = '([^']+)'/)?.[1];
	expect(marker).toBeTruthy();
	const kit = join(dirname(require.resolve('@sveltejs/kit/package.json')), 'src/runtime/client/client.js');
	expect(readFileSync(kit, 'utf8')).toContain(marker!);
});

test('a missing client dir is an error, not a pass', () => {
	const r = spawnSync(process.execPath, [script, '--dir', join(root, 'nope')], { encoding: 'utf8' });
	expect(r.status).toBe(2);
});
