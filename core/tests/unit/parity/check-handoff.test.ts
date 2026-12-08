import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CORE = join(import.meta.dir, '..', '..', '..');
const SCRIPT = join(CORE, 'scripts', 'check-handoff.mjs');
const DESIGN = join(CORE, 'tests', 'parity', 'design');
const LEAN = join(CORE, 'tests', 'parity', 'design-lean');

function run(body: string | undefined, ...args: string[]) {
	const dir = mkdtempSync(join(tmpdir(), 'check-handoff-'));
	const bodyArgs = body === undefined ? [] : ['--body-file', join(dir, 'body.md')];
	if (body !== undefined) writeFileSync(join(dir, 'body.md'), body);
	const once = () => spawnSync(process.execPath, [SCRIPT, ...bodyArgs, ...args], { encoding: 'utf8' });
	// A loaded host can fail the spawn or kill the child (no exit code); that is retried once, a real exit never is.
	let r = once();
	if (r.status === null) r = once();
	const why = r.status === null ? `\n[no exit: signal ${r.signal}, ${r.error?.message ?? 'no spawn error'}]` : '';
	return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') + why };
}

test('PH-03: the repo at HEAD passes with a body that cites known IDs', () => {
	const r = run('Closes #1872. Covers PH-03, G-01 and G-01-AT-03.');
	expect(r.out).toContain('check-handoff: ok');
	expect(r.code).toBe(0);
});

test('PH-03: a PR body citing a screen ID the handoff lacks fails, naming it', () => {
	const r = run('Covers PH-03 and G-99.');
	expect(r.out).toContain('unknown screen ID G-99');
	expect(r.code).toBe(1);
});

test('PH-03: unknown requirement and acceptance-test IDs fail, and known ones inside them do not', () => {
	const r = run('Covers DS-99, C-BTN-99 and G-01-AT-99.');
	expect(r.out).toContain('unknown requirement ID DS-99');
	expect(r.out).toContain('unknown requirement ID C-BTN-99');
	expect(r.out).toContain('unknown acceptance-test ID G-01-AT-99');
	expect(r.out).not.toContain('unknown screen ID G-01');
	expect(r.code).toBe(1);
});

test('PH-03: a redesign PR whose body names no screen or requirement ID fails with the PH-03 message', () => {
	const r = run('Closes #1872. Adds a CI check.', '--title', '[ENC-FND-013] ci: check-handoff');
	expect(r.out).toContain('PH-03: the PR body names no screen or requirement ID');
	expect(r.code).toBe(1);
});

test('PH-03: a plain bugfix PR with no ID, or an empty body, passes', () => {
	expect(run('Closes #2185. The box answers mDNS again.', '--title', 'fix(server): mDNS').code).toBe(0);
	expect(run('', '--title', 'docs: a note').code).toBe(0);
});

test('PH-03: one changed byte under the pinned design copy fails the hash check', () => {
	const copy = join(mkdtempSync(join(tmpdir(), 'check-handoff-design-')), 'design');
	cpSync(DESIGN, copy, { recursive: true });
	expect(run('PH-03', '--design', copy).code).toBe(0);
	const file = join(copy, 'prototypes', 'app', 'shared', 'party.js');
	const bytes = readFileSync(file);
	bytes.writeUInt8(bytes.readUInt8(0) ^ 1, 0);
	writeFileSync(file, bytes);
	const r = run('PH-03', '--design', copy);
	expect(r.out).toContain('prototypes/app/shared/party.js does not match its SOURCE hash');
	expect(r.code).toBe(1);
});

test('PH-03: a file added to the pinned design copy fails the hash check', () => {
	const copy = join(mkdtempSync(join(tmpdir(), 'check-handoff-design-')), 'design');
	cpSync(DESIGN, copy, { recursive: true });
	writeFileSync(join(copy, 'tokens', 'extra.css'), '');
	const r = run('PH-03', '--design', copy);
	expect(r.out).toContain('tokens/extra.css is not in SOURCE');
	expect(r.code).toBe(1);
});

test('#3548: the lean copy is hash-checked too, its failures named as design-lean', () => {
	const copy = join(mkdtempSync(join(tmpdir(), 'check-handoff-lean-')), 'design-lean');
	cpSync(LEAN, copy, { recursive: true });
	expect(run('PH-03', '--design-lean', copy).code).toBe(0);
	writeFileSync(join(copy, 'prototypes', 'app', 'client', 'app.js'), 'x');
	const r = run('PH-03', '--design-lean', copy);
	expect(r.out).toContain('design-lean: prototypes/app/client/app.js does not match its SOURCE hash');
	expect(r.code).toBe(1);
	// The pass's last PR deletes the tree; with none there, only design/ is checked.
	expect(run('PH-03', '--design-lean', join(copy, 'gone')).code).toBe(0);
});

test('PH-03: an unknown ID in a test title or pairs.ts fails, naming the file', () => {
	const core = mkdtempSync(join(tmpdir(), 'check-handoff-core-'));
	cpSync(join(CORE, 'tests', 'parity'), join(core, 'tests', 'parity'), { recursive: true });
	// Split so this file's own source holds no test call titled with T-77.
	writeFileSync(join(core, 'tests', 'x.test.ts'), ['test', "('T-01 and T-77 render', () => {});\n"].join(''));
	writeFileSync(join(core, 'tests', 'parity', 'pairs.ts'), "export const pairs = [{ id: 'A-99' }];\n");
	const r = run(undefined, '--core', core, '--design', DESIGN);
	expect(r.out).toContain('unknown screen ID T-77 (tests/x.test.ts)');
	expect(r.out).toContain('unknown screen ID A-99 (tests/parity/pairs.ts)');
	expect(r.out).not.toContain('T-01 ');
	expect(r.code).toBe(1);
});
