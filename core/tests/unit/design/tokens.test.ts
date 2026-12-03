// ENC-DS-001 (DS-10, DS-11, DS-12): build.mjs writes the three outputs of 02 §2.2, additive until phase 9.
import { test, expect } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { compile } from 'tailwindcss';
import {
	collect,
	outputs,
	reservedNames,
	themeEntries,
	themeNames,
	CSS_PATH,
	JSON_PATH,
	THEME_PATH,
	TS_PATH
} from '../../../design/tokens/build.mjs';
import { breakpoints, cheer, coalesceMs, durations, singerSlots } from '$lib/design/tokens';

const CORE = resolve(import.meta.dir, '../../..');
const tree = JSON.parse(readFileSync(JSON_PATH, 'utf8'));
const tokens = collect(tree);
const theme = readFileSync(THEME_PATH, 'utf8');
const SHADCN = 'background|foreground|card|popover|primary|secondary|muted|accent|destructive|border|input|ring';
const SHADCN_COLOR_NAMES = new RegExp(`--color-(${SHADCN})(-foreground)?:`);

test('DS-09: bun run tokens writes the three outputs, and re-running it changes nothing', () => {
	const before = [CSS_PATH, THEME_PATH, TS_PATH].map((p) => readFileSync(p, 'utf8'));
	const build = Bun.spawnSync([process.execPath, 'run', 'tokens'], { cwd: CORE });
	expect(build.exitCode).toBe(0);
	expect([CSS_PATH, THEME_PATH, TS_PATH].map((p) => readFileSync(p, 'utf8'))).toEqual(before);
	expect(outputs()).toEqual([CSS_PATH, THEME_PATH, TS_PATH].map((p, i) => [p, before[i]]));
	for (const text of before) expect(text.split('\n').slice(0, 2).join(' ')).toMatch(/GENERATED .* Do not edit by hand/);
});

test('output 1: every semantic token in tokens.json is an --enc- custom property', () => {
	const primitive: string[] = tree.$extensions['enc.tiers'].primitive;
	const css = readFileSync(CSS_PATH, 'utf8');
	const semantic = [...tokens.keys()].filter((k) => !primitive.some((p) => k === p || k.startsWith(p + '.')));
	expect(semantic.length).toBeGreaterThan(200);
	const missing = semantic.filter((k) => !css.includes(`--enc-${k.replaceAll('.', '-')}:`));
	expect(missing).toEqual([]);
});

test('DS-11, DS-12: output 2 has no initial reset and no shadcn --color-* names; SHADCN_MAP is on [data-ui=enc]', () => {
	expect(theme).not.toMatch(/:\s*initial/);
	expect(theme).not.toMatch(SHADCN_COLOR_NAMES);
	expect(theme).not.toContain(':root');
	const shadcn = theme.slice(theme.indexOf("[data-ui='enc'] {"));
	expect(shadcn).toMatch(/^\[data-ui='enc'\] \{[^}]*--primary: var\(--enc-color-accent-primary\);[^}]*--ring:/);
});

test('DS-10: output 2 theme names ∩ (old app.css bridge ∪ Tailwind defaults) = ∅; collisions get the enc- infix', () => {
	const reserved = reservedNames();
	const known = ['--spacing-md', '--color-primary', '--text-tv-body', '--color-red-500', '--radius-md', '--ease-out'];
	for (const name of known) expect(reserved.has(name)).toBe(true);
	const names = [...themeNames(theme)];
	expect(names.length).toBeGreaterThan(100);
	expect(names.filter((n) => reserved.has(n))).toEqual([]);
	const infixed = ['--spacing-enc-md', '--radius-enc-md', '--text-tv-enc-body', '--ease-enc-out', '--spacing-enc-tap'];
	for (const name of infixed) expect(names).toContain(name);
	// Names that collide with nothing ship plain.
	for (const name of ['--spacing-base', '--text-phone-page', '--radius-tv-row', '--color-accent-focus-tv'])
		expect(names).toContain(name);
});

test('DS-10: themeEntries infixes exactly the reserved names', () => {
	const entries = themeEntries(tokens, new Set(['--spacing-base', '--color-bg']));
	expect(entries.has('--spacing-enc-base')).toBe(true);
	expect(entries.has('--color-enc-bg')).toBe(true);
	expect(entries.has('--spacing-base')).toBe(false);
	expect(entries.has('--spacing-xl')).toBe(true);
});

test('DS-10: a name the old app.css :root declares is reserved too (--radius-pill -> --radius-enc-pill)', () => {
	expect(reservedNames().has('--radius-pill')).toBe(true);
	expect(theme).toContain('--radius-enc-pill: var(--enc-radius-pill);');
	// Breakpoints stay out of output 2 until phase 9: they would add rungs to Tailwind's `container`.
	expect(theme).not.toContain('--breakpoint-');
});

test('output 3: tokens.ts carries breakpoints in px, durations in ms, cheer and the singer slot count', () => {
	expect(breakpoints).toEqual({ tablet: 600, wide: 1024, admin: 960 });
	expect(durations.ui).toBe(320);
	expect(durations.tap).toBe(180);
	expect(durations['toast-expired']).toBe(2500);
	expect(durations['tv-max']).toBe(1500);
	expect(durations['phone-max']).toBe(400);
	expect(coalesceMs).toBe(250);
	expect(cheer['cooldown-taps']).toBe(5);
	expect(singerSlots).toBe(10);
});

// Old screens: compile app.css with and without the two new imports over every class-like word the old
// @source files hold. Only --enc-* properties and [data-ui='enc'] may be added; nothing old may move.
const req = createRequire(join(CORE, 'package.json'));
const loadStylesheet = async (id: string, base: string) => {
	const path = id.startsWith('.') ? resolve(base, id) : req.resolve(id);
	return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
};
const svelteFiles = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? svelteFiles(join(dir, e.name)) : e.name.endsWith('.svelte') ? [join(dir, e.name)] : []
	);

test('an old screen renders unchanged with the new outputs imported', async () => {
	// app.css imports the new files in ENC-DS-002; until then the test adds the imports §2.3 places.
	const anchor = "@import './tokens.css';\n";
	const imports = "@import './lib/design/tokens.css';\n@import './lib/design/theme.css';\n";
	const without = readFileSync(join(CORE, 'src/app.css'), 'utf8').replace(imports, '');
	expect(without).toContain(anchor);
	const app = without.replace(anchor, anchor + imports);
	const words = new Set(
		svelteFiles(join(CORE, 'src/lib/components/ui')).flatMap((f) => readFileSync(f, 'utf8').split(/[\s"'`{}<>=]+/))
	);
	expect(words.size).toBeGreaterThan(100);
	const base = join(CORE, 'src');
	const css = async (src: string) => (await compile(src, { base, loadStylesheet })).build([...words]);
	const [before, after] = await Promise.all([css(without), css(app)]);
	// Line multiset diff: every old line is still there, and every new line is an --enc-* declaration, a selector
	// of tokens.css / SHADCN_MAP, or a shadcn alias pointed at an --enc-* value.
	const left = new Map<string, number>();
	for (const line of after.split('\n')) left.set(line, (left.get(line) ?? 0) + 1);
	const removed = before.split('\n').filter((line) => {
		const n = left.get(line) ?? 0;
		left.set(line, n - 1);
		return n === 0;
	});
	expect(removed).toEqual([]);
	const added = [...left].flatMap(([line, n]) => Array<string>(Math.max(n, 0)).fill(line));
	const allowed =
		/^\s*(--enc-[\w-]+: .*;|\}|:root \{|\*, ::before, ::after \{|\[data-phase="\w+"\] \{|\[data-ui='enc'\] \{)$/;
	const alias = new RegExp(`^\\s*--(${SHADCN}|radius)(-foreground)?: var\\(--enc-[\\w-]+\\);$`);
	expect(added.filter((line) => !allowed.test(line) && !alias.test(line))).toEqual([]);
	expect(added).toContain("[data-ui='enc'] {");
});
