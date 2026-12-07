import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// ENC-CLN-001 (#2177): what the old UI's deletion leaves must stay gone. No shared primitive reads an old token or a
// bridge utility (#3559 deleted both, so either would paint nothing), 02 §7's grep finds nothing in any primitive, and
// D-01's transitional `legacy` field and its adapter are gone from core/src (DL-BLD-48).
const core = resolve(import.meta.dir, '../../..');
const walk = (dir: string): string[] =>
	readdirSync(dir).flatMap((n) => {
		const p = join(dir, n);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
const code = (text: string) => text.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
const primitives = walk(join(core, 'src/lib/components/ui')).filter((f) => /\.(svelte|ts)$/.test(f));
const hits = (files: string[], find: (text: string) => string[]) =>
	files.flatMap((f) => find(code(readFileSync(f, 'utf8'))).map((h) => `${relative(core, f)}: ${h}`));

/** A `var(--x)`, or Tailwind 4's `bg-(--x)` shorthand, that isn't the design system's and isn't set in the same file
 *  (a primitive's own local, as slider's). */
const oldVars = (text: string) =>
	[...text.matchAll(/(?:var|-)\(\s*--([\w-]+)/g)]
		.map((m) => m[1]!)
		.filter((n) => !n.startsWith('enc-') && !new RegExp(`(^|[^\\w-])--${n}\\s*:|style:--${n}\\b`).test(text));
/** The @theme bridge's utilities: `bg-primary`, `text-muted-foreground`, `border-input` and the like. */
const BRIDGE =
	/(?<![\w-])(?:[\w-]+:)*(?:bg|text|border(?:-[trblxy])?|divide|ring|fill|stroke|outline|caret|decoration|placeholder|from|to|via)-(?:primary|secondary|muted|destructive|background|foreground|border|input|ring|popover|card)(?:-foreground)?(?![\w-])/g;
const bridge = (text: string) => [...text.matchAll(BRIDGE)].map((m) => m[0]);

test('CLN-001: no primitive reads an old custom property or a bridge utility', () => {
	expect(primitives.length).toBeGreaterThan(15);
	expect(hits(primitives, oldVars)).toEqual([]);
	expect(hits(primitives, bridge)).toEqual([]);
});

test('CLN-001: the two scans catch an old token and a bridge class, and pass the design system and locals', () => {
	expect(oldVars('color: var(--muted-foreground)')).toEqual(['muted-foreground']);
	expect(oldVars('--p: 0.5; left: calc(var(--p) * 100%)')).toEqual([]);
	expect(oldVars('color: var(--enc-color-text-primary)')).toEqual([]);
	expect(oldVars("class='bg-(--muted) text-(--enc-color-text-primary)'")).toEqual(['muted']);
	expect(bridge("class='border-b-border divide-input caret-primary placeholder:text-muted-foreground'")).toEqual([
		'border-b-border',
		'divide-input',
		'caret-primary',
		'placeholder:text-muted-foreground'
	]);
	expect(bridge("class='decoration-muted-foreground border-x-input placeholder-muted-foreground'")).toEqual([
		'decoration-muted-foreground',
		'border-x-input',
		'placeholder-muted-foreground'
	]);
	expect(bridge("class='bg-popover text-muted-foreground hover:bg-primary'")).toEqual([
		'bg-popover',
		'text-muted-foreground',
		'hover:bg-primary'
	]);
	expect(bridge("class='bg-accent-primary border-text-primary bg-border-strong text-text-primary'")).toEqual([]);
});

test("CLN-001: 02 §7's grep finds nothing in any primitive", () => {
	expect(hits(primitives, (t) => t.match(/animate-in|backdrop-blur|shadow-|ring-offset-/g) ?? [])).toEqual([]);
});

test("CLN-001: D-01's `legacy` field and its adapter are gone from core/src (DL-BLD-48)", () => {
	const src = walk(join(core, 'src')).filter((f) => /\.(svelte|ts|js)$/.test(f));
	expect(src.filter((f) => f.endsWith('legacy-adapter.ts')).map((f) => relative(core, f))).toEqual([]);
	expect(hits(src, (t) => t.match(/legacy\?:|legacy-adapter/g) ?? [])).toEqual([]);
});
