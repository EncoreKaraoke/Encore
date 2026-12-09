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

// A function, or a const/let/var with or without a type annotation.
const OWN = /\b(?:function\s+stripComments\b|(?:const|let|var)\s+stripComments\s*[:=])/;

test('the copy guard sees each way to define one', () => {
	for (const src of [
		'export function stripComments(s: string) { return s; }',
		'export const stripComments = (s: string) => s;',
		'export const stripComments: (s: string) => string = (s) => s;',
		'let stripComments = (s: string) => s;',
		'var stripComments: Fn = f;'
	])
		expect(src).toMatch(OWN);
	expect("import { stripComments } from '$test';").not.toMatch(OWN);
});

test('no test file defines its own stripComments', () => {
	// This file's own probes above are strings, not a copy.
	const files = readdirSync(at('tests'), { recursive: true, encoding: 'utf8' })
		.map((f) => f.replaceAll('\\', '/'))
		.filter((f) => /\.ts$/.test(f) && f !== 'unit/strip-comments.test.ts');
	const own = files.filter((f) => OWN.test(readFileSync(join(at('tests'), f), 'utf8')));
	expect(own).toEqual(['helpers.ts']);
});
