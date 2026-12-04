// ENC-DS-002 (DS-03, DS-11, DS-13), ENC-DS-001: app.css imports the new design system additively. Compiled with
// Tailwind's own compile() over every class-like word the old @source files hold.
import { test, expect } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { compile } from 'tailwindcss';

const CORE = resolve(import.meta.dir, '../../..');
const SRC = join(CORE, 'src');
const APP = readFileSync(join(SRC, 'app.css'), 'utf8');
const req = createRequire(join(CORE, 'package.json'));
type Patch = (path: string, text: string) => string;
const loader = (patch: Patch) => async (id: string, base: string) => {
	const path = id.startsWith('.') ? resolve(base, id) : req.resolve(id);
	return { path, base: dirname(path), content: patch(path, readFileSync(path, 'utf8')) };
};
const svelteFiles = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? svelteFiles(join(dir, e.name)) : e.name.endsWith('.svelte') ? [join(dir, e.name)] : []
	);
const words = (text: string) => text.split(/[\s"'`{}<>=]+/);
// ENC-DS-008's primitives are new-UI only: no old screen renders them (enc-primitives.test.ts).
const NEW_UI = /[\\/]components[\\/]ui[\\/](dialog|toggle|toggle-group|input-otp)[\\/]/;
// A shared primitive's Encore set (02 C8, DL-BLD-03) renders only under useEncUi(), and a gallery file only in
// the gallery, so neither is old-screen markup. ENC_WORDS are those regions' class words.
const ENC_REGIONS = [
	/export const encButtonVariants = tv\(\{[\s\S]*?\n\t\}\);/,
	/\{#snippet encLabel\(\)\}[\s\S]*?\{:else if href\}/
];
const UI_FILES = svelteFiles(join(SRC, 'lib/components/ui')).filter((f) => !NEW_UI.test(f));
const OLD_WORDS = UI_FILES.filter((f) => !f.endsWith('.gallery.svelte')).flatMap((f) =>
	words(ENC_REGIONS.reduce((text, r) => text.replace(r, ''), readFileSync(f, 'utf8')))
);
const ENC_WORDS = UI_FILES.flatMap((f) => {
	const text = readFileSync(f, 'utf8');
	return f.endsWith('.gallery.svelte') ? words(text) : ENC_REGIONS.flatMap((r) => words(text.match(r)?.[0] ?? ''));
});
const css = async (src: string, words: string[] = OLD_WORDS, patch: Patch = (_, text) => text) =>
	(await compile(src, { base: SRC, loadStylesheet: loader(patch) })).build([...new Set(words)]);

// The marked import block, removed to get "app.css before the new design system".
const BLOCK = /^@import '\.\/lib\/design\/[^\n]*\n/gm;
const without = APP.replace(BLOCK, '');

/** True when every top-level part of a rule's selector is scoped to a new screen; `:not(…)` groups don't count. */
function newScreenOnly(opener: string): boolean {
	const parts = [''];
	let depth = 0;
	for (let i = 0, sel = opener.trim().slice(0, -1); i < sel.length; i++) {
		if (sel.startsWith(':not(', i)) {
			for (let d = 0; i < sel.length; i++) {
				if (sel[i] === '(') d++;
				else if (sel[i] === ')' && --d === 0) break;
			}
			continue;
		}
		depth += sel[i] === '(' ? 1 : sel[i] === ')' ? -1 : 0;
		if (sel[i] === ',' && depth === 0) parts.push('');
		else parts[parts.length - 1] += sel[i];
	}
	return parts.every((p) => /\[data-ui='enc'\]|\[data-phase=/.test(p));
}

/** The CSS an old screen can see: no --enc-* declarations, no rule scoped to a new screen, no empty block left. */
function oldScreenView(text: string): string {
	const out: string[] = [];
	let skip = 0;
	// The Encore faces (fonts.css) load only where a rule names them, and only --enc-font-family-* does.
	const noFaces = text.replace(/^[ \t]*@font-face \{[^}]*font-family: ["']Encore [^}]*\}\n/gm, '');
	for (const line of noFaces.split('\n')) {
		const opens = line.trimEnd().endsWith('{');
		if (skip) skip += opens ? 1 : line.trim() === '}' ? -1 : 0;
		// An `enc-` keyframes name is the new design's own: no old rule can name it.
		else if (opens && (newScreenOnly(line) || /^\s*@keyframes enc-/.test(line))) skip = 1;
		else if (!/^\s*--enc-[\w-]+:/.test(line)) out.push(line);
	}
	// base.css's `:root { color-scheme: dark }` repeats what the old :root already says, so it is no change.
	let view = out.join('\n').replace(/^[ \t]*:root \{\n[ \t]*color-scheme: dark;\n[ \t]*\}\n/m, '');
	for (let prev = ''; prev !== view;) [prev, view] = [view, view.replace(/^[ \t]*[^\n{}]+\{\n[ \t]*\}\n/gm, '')];
	// Two adjacent `:root` rules are one rule to the cascade; Tailwind merges them only when nothing sits between.
	return view.replace(/^\}\n:root \{\n/gm, '');
}

test('app.css imports the new design files in one marked, append-only block', () => {
	const block = APP.slice(APP.indexOf('/* NEW DESIGN SYSTEM'), APP.indexOf('/* END NEW DESIGN SYSTEM IMPORTS */'));
	const lines = block.split('\n').filter((l) => l && !l.startsWith('/*') && !l.startsWith('   '));
	// These three come first; later files (fonts, glow) append their own line below them.
	expect(lines.slice(0, 3)).toEqual([
		"@import './lib/design/tokens.css';",
		"@import './lib/design/theme.css';",
		"@import './lib/design/base.css' layer(base);"
	]);
	for (const line of lines) expect(line).toMatch(/^@import '\.\/lib\/design\/[\w-]+\.css'( layer\(\w+\))?;$/);
});

test('DL-BLD-03: the Encore button set is cut out of the old-screen words, and only that', () => {
	expect(ENC_WORDS).toContain('bg-accent-primary');
	expect(ENC_WORDS).toContain('size-enc-tap');
	expect(OLD_WORDS).not.toContain('bg-accent-primary');
	// The old set's own classes are still read: the cut is the Encore regions, not the whole file.
	for (const old of ['bg-primary', 'size-tap', 'rounded-md', 'min-h-tap']) expect(OLD_WORDS).toContain(old);
});

test('DS-13: an old screen renders unchanged with the new design system imported', async () => {
	const [before, after] = await Promise.all([css(without), css(APP)]);
	expect(after).toContain("[data-ui='enc'] :focus-visible");
	expect(without).toMatch(/:root \{[^}]*color-scheme: dark;/);
	expect(oldScreenView(after)).toBe(oldScreenView(before));
	// The #2241 review's mutation: one unscoped part in a scoped selector list restyles every old button.
	const leak = (path: string, text: string) =>
		path.endsWith('base.css') ? text.replace(":has([data-ui='enc']) {", ":has([data-ui='enc']), button {") : text;
	const leaked = await css(APP, OLD_WORDS, leak);
	expect(leaked).toContain(":has([data-ui='enc']), button {");
	expect(oldScreenView(leaked)).not.toBe(oldScreenView(before));
});

test('DS-13: a [data-ui=enc] root gets the reset, base colour and font, and the 3px / 3px cyan ring', async () => {
	const out = await css(APP);
	// Every block with exactly this selector, joined (SHADCN_MAP and base.css both open `[data-ui='enc'] {`).
	const rule = (selector: string) => {
		const bodies = out
			.split(`${selector} {`)
			.slice(1)
			.map((s) => s.slice(0, s.indexOf('}')));
		expect(bodies.length).toBeGreaterThan(0);
		return bodies.join('\n');
	};
	const root = rule("[data-ui='enc']");
	expect(root).toContain('background: var(--enc-color-bg);');
	expect(root).toContain('color: var(--enc-color-text-primary);');
	expect(root).toContain('font-family: var(--enc-font-family-body);');
	expect(rule("[data-ui='enc'] *, [data-ui='enc'] ::before, [data-ui='enc'] ::after")).toContain('margin: 0;');
	const ring = rule("[data-ui='enc'] :focus-visible");
	expect(ring).toContain('outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus);');
	expect(ring).toContain('outline-offset: var(--enc-border-focus-offset);');
	// The old 2px ring stays, and stops at a new screen's edge without gaining specificity.
	expect(out).toContain("button:focus-visible:not(:where([data-ui='enc'], [data-ui='enc'] *))");
	expect(out).toMatch(/outline: 2px solid var\(--focus\);\s*outline-offset: 2px;/);
});

test('DS-11: the old utilities and Tailwind defaults still generate (no initial reset in phases 2–8)', async () => {
	const out = await css(APP, ['p-4', 'bg-red-500', 'p-tap', 'text-ph-sm', 'p-enc-md', 'tablet:flex', 'admin:flex']);
	for (const cls of ['.p-4', '.bg-red-500', '.p-tap', '.text-ph-sm', '.p-enc-md']) expect(out).toContain(`${cls} {`);
	expect(out).toContain('@media (min-width: 37.5em)');
	expect(out).toContain('@media (min-width: 60em)');
	expect(out).not.toMatch(/:\s*initial;/);
});

test('DS-03: no dark: variant anywhere in the stylesheets or the compiled CSS', async () => {
	const files = ['tokens.css', 'theme.css', 'base.css'].map((f) => join(SRC, 'lib/design', f));
	const sheets = [APP, ...files.map((f) => readFileSync(f, 'utf8'))];
	for (const sheet of sheets) expect(sheet).not.toMatch(/\bdark:/);
	expect(await css(APP)).not.toMatch(/dark\\:|prefers-color-scheme: dark/);
});
