// ENC-DS-001 (DS-10, DS-11, DS-12): build.mjs writes the three outputs of 02 §2.2, additive until phase 9.
import { test, expect } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
	collect,
	outputs,
	LOCAL_SCOPE,
	RESET_NAMESPACES,
	SHADCN_THEME,
	themeEntries,
	themeNames,
	CSS_PATH,
	JSON_PATH,
	THEME_PATH,
	TS_PATH,
	type Token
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

test('DS-11, DS-12: output 2 opens with the initial resets, then the shadcn --color-* names; SHADCN_MAP is on :root', () => {
	const block = theme.slice(theme.indexOf('@theme inline {\n') + '@theme inline {\n'.length).split('\n');
	expect(block[0]).toBe(`  ${RESET_NAMESPACES.map((ns) => `--${ns}-*: initial;`).join(' ')}`);
	for (const ns of ['color', 'spacing', 'radius', 'text', 'font', 'shadow', 'ease', 'breakpoint'])
		expect(block[0]).toContain(`--${ns}-*: initial;`);
	expect(block.slice(1, 1 + SHADCN_THEME.length)).toEqual(SHADCN_THEME.map((n) => `  --color-${n}: var(--${n});`));
	for (const n of ['primary', 'primary-foreground', 'muted-foreground', 'destructive', 'border', 'input', 'ring'])
		expect(theme).toContain(`  --color-${n}: var(--${n});`);
	// Each shadcn name is set once: no token lands on one.
	expect(theme.split('\n').filter((l) => SHADCN_COLOR_NAMES.test(l))).toHaveLength(SHADCN_THEME.length);
	// The alias map is the only :root block, lifted from [data-ui=enc] (ENC-CLN-004, DS-13).
	expect(theme).not.toContain('data-ui');
	expect(theme.split(':root {')).toHaveLength(2);
	const shadcn = theme.slice(theme.indexOf(':root {'));
	expect(shadcn).toMatch(/^:root \{[^}]*--primary: var\(--enc-color-accent-primary\);[^}]*--ring:/);
});

test('DS-10: with the resets on, every output 2 name ships plain: no enc- infix, no breakpoint rung', () => {
	const names = [...themeNames(theme)];
	expect(names.length).toBeGreaterThan(100);
	expect(names.filter((n) => /^--[a-z-]*-enc-/.test(n))).toEqual([]);
	for (const name of ['--spacing-md', '--radius-md', '--radius-pill', '--text-tv-body', '--ease-out', '--spacing-tap'])
		expect(names).toContain(name);
	expect(names.filter((n) => n.startsWith('--breakpoint-') && n !== '--breakpoint-*')).toEqual([]);
});

test('DS-10: themeEntries refuses two tokens with one theme name', () => {
	const tok = (key: string): [string, Token] => [
		key,
		{ path: key.split('.'), type: 'dimension', value: '1px', description: undefined, ext: undefined }
	];
	expect(() => themeEntries(new Map([tok('space.md'), tok('size.md')]))).toThrow('--spacing-md');
	expect(themeEntries(tokens).size).toBeGreaterThan(100);
});

test('output 3: tokens.ts carries breakpoints in px, durations in ms, cheer and the singer slot count', () => {
	expect(breakpoints).toEqual({ tablet: 600, wide: 1024, admin: 960 });
	expect(durations.ui).toBe(320);
	expect(durations.tap).toBe(180);
	expect(durations['toast-expired']).toBe(2500);
	expect(durations['tv-max']).toBe(1500);
	expect(durations['phone-max']).toBe(400);
	expect(durations.shimmer).toBe(1400);
	expect(durations.spin).toBe(800);
	expect(coalesceMs).toBe(250);
	// AT-CH-07 (NEW-08): the cooldown's token is retired.
	expect('cooldown-taps' in cheer).toBe(false);
	expect(singerSlots).toBe(10);
});

test('DS-13: tokens.css sets the glow locals on every element, with no [data-ui] scope (ENC-CLN-004)', () => {
	const css = readFileSync(CSS_PATH, 'utf8');
	expect(LOCAL_SCOPE).toBe('*, ::before, ::after');
	expect(css).toMatch(/^\*, ::before, ::after \{/m);
	expect(css).not.toContain('data-ui');
});

// ENC-DS-003 (DS-16, DL-BLD-16): check.mjs as tests, plus the raw-value scan over new code.

type Tree = Parameters<typeof collect>[0];
const aliasesIn = (v: unknown) => (JSON.stringify(v).match(/"\{[^{}"]+\}"/g) ?? []).map((r) => r.slice(2, -2));

/** check.mjs's rules: every alias resolves without a cycle; semantic tokens are described and alias their colours. */
function tokenErrors(source: Tree): string[] {
	const all = collect(source);
	const primitive: string[] = (source as typeof tree).$extensions['enc.tiers'].primitive;
	const isPrimitive = (k: string) => primitive.some((p) => k === p || k.startsWith(p + '.'));
	const errors: string[] = [];
	const resolveKey = (key: string, seen: string[] = []): void => {
		if (seen.includes(key)) throw new Error(`cycle: ${[...seen, key].join(' -> ')}`);
		const tok = all.get(key);
		if (!tok) throw new Error(`missing token {${key}}`);
		for (const a of aliasesIn(tok.value)) resolveKey(a, [...seen, key]);
	};
	for (const [key, tok] of all) {
		try {
			resolveKey(key);
		} catch (e) {
			errors.push(`${key}: ${(e as Error).message}`);
		}
		if (!tok.type) errors.push(`${key}: no $type`);
		if (isPrimitive(key)) {
			if (aliasesIn(tok.value).length) errors.push(`${key}: a primitive must not alias another token`);
			continue;
		}
		if (!tok.description) errors.push(`${key}: semantic token without $description`);
		if (tok.type === 'color' && !aliasesIn(tok.value).length) errors.push(`${key}: semantic colour is a raw value`);
		if (tok.type === 'shadow' && !aliasesIn(tok.value).length) errors.push(`${key}: shadow colour must alias a token`);
	}
	return errors;
}

/** The generated outputs that no longer match what build.mjs makes. */
const staleOutputs = (read: (path: string) => string) =>
	outputs()
		.filter(([path, text]) => read(path) !== text)
		.map(([path]) => path.slice(CORE.length + 1));

const edited = (mutate: (t: typeof tree) => void) => {
	const copy = structuredClone(tree);
	mutate(copy);
	return copy;
};

test('DS-16: tokens.json aliases resolve with no cycles, and semantic tokens are described aliases', () => {
	expect(tokenErrors(tree)).toEqual([]);
	const cycle = edited((t) => {
		t.color.bg.$value = '{color.surface.sunken}';
		t.color.surface.sunken.$value = '{color.bg}';
	});
	expect(tokenErrors(cycle).some((e) => e.includes('cycle'))).toBe(true);
	const missing = edited((t) => (t.color.bg.$value = '{color.ink.99}'));
	expect(tokenErrors(missing)).toContain('color.bg: missing token {color.ink.99}');
	const undescribed = edited((t) => delete t.color.bg.$description);
	expect(tokenErrors(undescribed)).toContain('color.bg: semantic token without $description');
	const rawHex = edited((t) => (t.color.bg.$value = '#0c1430'));
	expect(tokenErrors(rawHex)).toContain('color.bg: semantic colour is a raw value');
});

test('DS-16: the generated files are current, and a stale one fails', () => {
	const disk = (path: string) => readFileSync(path, 'utf8');
	expect(staleOutputs(disk)).toEqual([]);
	const stale = (path: string) => (path === CSS_PATH ? disk(path).replace('--enc-', '--enc-x-') : disk(path));
	expect(staleOutputs(stale)).toEqual(['src/lib/design/tokens.css']);
});

// The scan covers every stylesheet, component and module in src/ (ENC-CLN-002); only the generated outputs, whose
// source is tokens.json (checked above), are left out. There is no allowlist.
const GENERATED = [CSS_PATH, THEME_PATH, TS_PATH].map((p) => p.slice(CORE.length + 1));

const isScanned = (path: string) =>
	/\.(svelte|css|ts)$/.test(path) && path.startsWith('src/') && !GENERATED.includes(path);

// A CSS named colour as a declaration's value (`color: white`) or a Tailwind palette class (`bg-red-500`, `text-white`).
// shortcut: the common names, not all 148; extend the list when a review finds another.
const NAMES = ['white', 'black', 'red', 'green', 'blue', 'yellow', 'orange', 'purple', 'pink', 'gray', 'grey']
	.concat(['silver', 'maroon', 'navy', 'teal', 'olive', 'lime', 'aqua', 'fuchsia', 'cyan', 'magenta', 'gold'])
	.concat(['brown', 'violet', 'indigo'])
	.join('|');
const PROPS = 'color|background(?:-color)?|fill|stroke|border(?:-[a-z]+)*|outline(?:-color)?|caret-color|box-shadow';
const UTILS = 'text|bg|border|ring|fill|stroke|outline|shadow|from|via|to|decoration|caret|divide|placeholder';
const NAMED_COLOUR = new RegExp(
	`(?:\\b(?:${PROPS})\\s*:\\s*[^;"'{}\\n]*?|(?<![\\w-])(?:${UTILS})-)\\b(${NAMES})\\b(?![\\w-]*\\))`,
	'gi'
);

/** Raw colours (hex, colour functions, named) and px other than 0 and 1px, outside comments. Issue numbers such as
 *  (#1475) live in comments. */
function rawValues(text: string): string[] {
	const code = text.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(^|[^:'"`\w])\/\/.*$/gm, '$1');
	const colours = code.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/g) ?? [];
	const named = [...code.matchAll(NAMED_COLOUR)].map((m) => m[1]!);
	const px = (code.match(/(?<![\w.]|\w-)\d*\.?\d+px\b/g) ?? []).filter((v) => !/^(0*\.?0+|1)px$/.test(v));
	return [...colours, ...named, ...px];
}

const files = (dir: string): string[] =>
	readdirSync(join(CORE, dir), { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]
	);
test('DS-16: no raw colour or px anywhere in src/', () => {
	const scanned = files('src').filter(isScanned);
	expect(scanned).toContain('src/lib/design/prefs.ts');
	expect(scanned).toContain('src/app.css');
	const offenders = scanned.flatMap((f) => rawValues(readFileSync(join(CORE, f), 'utf8')).map((v) => `${f}: ${v}`));
	expect(offenders).toEqual([]);
});

// A utility on a theme name with the old enc- infix (`px-enc-base`) silently generates nothing once the infix is gone.
const INFIX_UTIL =
	/(?<![\w-])-?(?:p[xytblr]?|m[xytblr]?|gap(?:-[xy])?|space-[xy]|(?:min-|max-)?[wh]|size|inset(?:-[xy])?|top|right|bottom|left|rounded(?:-[a-z]+)?|text|font|leading|tracking|shadow|ease|bg|border(?:-[a-z]+)?)-enc-[a-z0-9-]+/g;
test('DS-10: no class in src/ names an enc- infix theme name', () => {
	expect('a px-enc-base b'.match(INFIX_UTIL)).toEqual(['px-enc-base']);
	expect('data-enc-sheet var(--enc-space-base) -global-enc-rise'.match(INFIX_UTIL)).toBeNull();
	const offenders = files('src')
		.filter(isScanned)
		.flatMap((f) => (readFileSync(join(CORE, f), 'utf8').match(INFIX_UTIL) ?? []).map((v) => `${f}: ${v}`));
	expect(offenders).toEqual([]);
});

test('DS-16: a raw hex in src/lib/components/enc/x.svelte fails the scan', () => {
	const file = 'src/lib/components/enc/x.svelte';
	expect(isScanned(file)).toBe(true);
	expect(rawValues('<div style="color: #ff3d8b"></div>')).toEqual(['#ff3d8b']);
	const css = '<style>.x { padding: 12px; color: rgb(0 0 0); border: 1px solid; margin: 0px }</style>';
	expect(rawValues(css)).toEqual(['rgb(', '12px']);
	// Negative px values are raw too: `-12px` is a margin, not part of a name like `w-12px`.
	expect(rawValues('<style>.x { margin: -12px; top: -0.5px }</style>')).toEqual(['12px', '0.5px']);
	expect(rawValues('<div class="gap-2 w-12px-ish">')).toEqual([]);
	// Named colours, as a declaration value or a Tailwind palette class.
	expect(rawValues('<div style="color: white; border: 1px solid black"></div>')).toEqual(['white', 'black']);
	expect(rawValues('<style>.x { background: Red }</style>')).toEqual(['Red']);
	expect(rawValues('<div class="bg-red-500 text-white"></div>')).toEqual(['red', 'white']);
	// Tokens, comments and issue numbers are not raw values.
	expect(rawValues('<!-- #fff -->\n// (#1475) 12px\n<div class="p-[var(--enc-space-4)]">/* #000 */</div>')).toEqual([]);
	// A token whose name holds a colour word, a quoted TS value and plain prose are not named colours.
	expect(rawValues('<style>.x { color: var(--enc-color-white); fill: currentColor }</style>')).toEqual([]);
	expect(rawValues("const slot = { signColour: 'pink' }; // the red one\nconst label = 'Gold star';")).toEqual([]);
	// A slug is not a gradient stop: `back-to-black` holds no `to-black` class.
	expect(rawValues("songs: ['back-to-black', 'paint-it-black']")).toEqual([]);
	expect(rawValues('<div class="from-red-500 to-black">')).toEqual(['red', 'black']);
});

test('DS-16: the scan covers all of src/, the ui primitives and app.css included, but not the generated outputs', () => {
	for (const f of [
		'src/lib/components/enc/row/Row.svelte',
		'src/lib/components/ui/button/button.svelte',
		'src/lib/tv/TvLobby.svelte',
		'src/lib/client/nowbar/NowBar.svelte',
		'src/routes/admin/rules/+page.svelte',
		'src/lib/server/dev-harness.ts',
		'src/app.css'
	])
		expect(isScanned(f)).toBe(true);
	for (const f of ['src/lib/design/tokens.css', 'src/lib/design/theme.css', 'src/lib/design/readme.md'])
		expect(isScanned(f)).toBe(false);
	// The allowlist is gone with the old screens (ENC-CLN-002): no file is exempt.
	expect(existsSync(join(CORE, 'tests/unit/design/raw-value-allowlist.txt'))).toBe(false);
});

test('AT-F-03: the GAP-1..12 patch defines the next-gen tokens (ENC-NGF-002)', () => {
	const css = readFileSync(CSS_PATH, 'utf8');
	const dims = Array.from({ length: 10 }, (_, i) => `color-singer-dim-${i + 1}`);
	const swipe = ['commit', 'peek', 'reveal'].map((s) => `gesture-swipe-${s}`);
	for (const name of [
		'size-track',
		'size-thumb',
		'color-surface-mine',
		'motion-push-distance',
		'font-size-phone-caps',
		'font-size-phone-tab',
		'border-halo',
		'size-upbanner',
		'size-avatar-hero',
		...dims,
		...swipe
	])
		expect(css).toContain(`--enc-${name}:`);
});
