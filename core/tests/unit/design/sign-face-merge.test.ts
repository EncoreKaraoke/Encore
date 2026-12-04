// The sign face survives cn() (02 §3): `cn` is plain tailwind-merge, which reads a named weight like `font-enc-bold` as
// a font FAMILY and drops `font-sign` for it, so a label silently renders in the body face. Every class string in src/
// that names the sign face is run through cn() here, as Button's tv() and ToggleGroup.Item do with theirs.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { at } from '$test';
import { cn } from '$lib/utils';

const SRC = at('src');

function files(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
		const p = join(dir, e.name);
		if (e.isDirectory()) return files(p);
		return /\.(svelte|ts)$/.test(e.name) ? [p] : [];
	});
}

test('the trap: tailwind-merge drops font-sign for font-enc-bold, and keeps it for font-(--enc-font-weight-bold)', () => {
	expect(cn('font-sign font-enc-bold')).toBe('font-enc-bold');
	expect(cn('font-sign font-(--enc-font-weight-bold)')).toBe('font-sign font-(--enc-font-weight-bold)');
});

test('every class string in src/ that names the sign face keeps it through cn()', () => {
	const lost: string[] = [];
	let seen = 0;
	for (const file of files(SRC)) {
		// Single-quoted script strings: the ones cn() and tv() merge. A plain `class="…"` attribute is never merged.
		for (const [, s] of readFileSync(file, 'utf8').matchAll(/'([^'\n]*\bfont-sign\b[^'\n]*)'/g)) {
			seen++;
			if (!/\bfont-sign\b/.test(cn(s!))) lost.push(`${relative(SRC, file)}: ${s!.slice(0, 80)}…`);
		}
	}
	expect(seen).toBeGreaterThanOrEqual(2); // Button's base and GuideSwitch's item, at least
	expect(lost).toEqual([]);
});
