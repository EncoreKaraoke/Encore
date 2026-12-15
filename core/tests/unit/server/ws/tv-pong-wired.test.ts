// #5736: a test server that opens a TV socket wires `pong` to the TV channel, as server.ts does. A test TV says nothing
// after its hello, so without it the link watch drops the TV after `TV_SILENT_MS` (6 s), and a slow run's later tests
// hear nothing on it (#5732).
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function testFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? testFiles(join(dir, e.name)) : e.name.endsWith('.test.ts') ? [join(dir, e.name)] : []
	);
}

test('every test server that opens a TV socket hears its pongs', () => {
	const files = testFiles('tests/unit');
	const opensTv = files.filter((f) => {
		const src = readFileSync(f, 'utf8');
		// A TV channel's `open`: any `<name>.open(ws)` but the room's, on a server the file builds itself.
		return src.includes('Bun.serve') && src.includes('createTvChannel') && /\b(?!room\b)\w+\.open\(ws\)/.test(src);
	});
	expect(opensTv).toContain(join('tests/unit/server/ws', 'throw-holds.test.ts'));
	expect(opensTv.filter((f) => !readFileSync(f, 'utf8').includes('.ponged(ws)'))).toEqual([]);
});
