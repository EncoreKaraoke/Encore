// #3913: one stripComments (`tests/helpers.ts`), so a source scan reads URLs and regexes the same way in every test.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { at, stripComments } from '$test';

test('blanks comments in place and keeps a `//` after a colon, quote or backtick', () => {
	const src = "const u = 'http://x'; // note\n/* a\n b */ const r = `//y`;";
	const out = stripComments(src);
	expect(out).toHaveLength(src.length);
	expect(out.split('\n').length).toBe(3);
	expect(out).toContain("'http://x'");
	expect(out).toContain('`//y`');
	expect(out).not.toContain('note');
	expect(out).not.toMatch(/\ba\b|\bb\b/);
});

test('no test file defines its own stripComments', () => {
	const files = readdirSync(at('tests'), { recursive: true, encoding: 'utf8' }).filter((f) => /\.ts$/.test(f));
	const own = files.filter((f) =>
		/(function\s+stripComments\b|const\s+stripComments\s*=)/.test(readFileSync(join(at('tests'), f), 'utf8'))
	);
	expect(own).toEqual(['helpers.ts']);
});
