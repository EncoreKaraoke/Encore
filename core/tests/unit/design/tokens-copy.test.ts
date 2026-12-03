// ENC-FND-001 (DS-09): the design tokens copied from EncoreUI-Assets, and `bun run tokens`.
import { test, expect } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CORE = resolve(import.meta.dir, '../../..');
const TOKENS = join(CORE, 'design/tokens');
const CSS = join(CORE, 'src/lib/design/tokens.css');
const run = (args: string[]) => Bun.spawnSync([process.execPath, ...args], { cwd: CORE });

test('DS-09: bun run tokens exits 0 and writes tokens.css with a GENERATED do-not-edit header', () => {
	const committed = readFileSync(CSS, 'utf8');
	const build = run(['run', 'tokens']);
	expect(build.exitCode).toBe(0);
	const written = readFileSync(CSS, 'utf8');
	expect(written.split('\n').slice(0, 2).join(' ')).toMatch(/GENERATED .* Do not edit/);
	// The committed file is exactly what the build makes, so it is never stale.
	expect(written).toBe(committed);
});

test('DS-09: check.mjs passes (aliases resolve, semantic tokens described, tokens.css current)', () => {
	const check = run(['design/tokens/check.mjs']);
	expect(check.stderr.toString()).toBe('');
	expect(check.exitCode).toBe(0);
});

test('SOURCE names ui-polish-3 and f918b26, and tokens.json is the file copied at that tag', () => {
	const source = readFileSync(join(TOKENS, 'SOURCE'), 'utf8');
	expect(source).toMatch(/^tag: ui-polish-3$/m);
	expect(source).toMatch(/^commit: f918b26/m);
	const sha = createHash('sha256')
		.update(readFileSync(join(TOKENS, 'tokens.json')))
		.digest('hex');
	expect(sha).toBe('1a50a97fe7beff29325e41c55baca426c3af5fcf251a9062eff9170e36362958');
	expect(source).toContain(`tokens.json sha256: ${sha}`);
});
