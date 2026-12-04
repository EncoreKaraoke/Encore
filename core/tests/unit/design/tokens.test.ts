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

// The scan covers new code only (DL-BLD-16): these trees, plus the /tv files and folders 01 §3 names.
const SCANNED_DIRS = ['src/lib/components/enc/', 'src/lib/design/', 'src/lib/client/', 'src/lib/admin/'];
const TV_FILES = ['TvApp.svelte', 'PhaseBackdrop.svelte', 'screen.ts', 'fit.ts', 'frame.ts', 'clock.ts']
	.concat(['cheers.ts', 'focus.ts', 'glow-tv.css'])
	.map((f) => `src/lib/tv/${f}`);
const TV_DIRS = ['chips', 'here', 'ideas', 'line', 'notices', 'qr', 'recap', 'signs', 'stage', 'steps'];
const GENERATED = [CSS_PATH, THEME_PATH, TS_PATH].map((p) => p.slice(CORE.length + 1));
const ALLOWLIST_PATH = join(CORE, 'tests/unit/design/raw-value-allowlist.txt');
// The allowlist may only shrink: these are the paths it held when DS-16 landed, and it is deleted in phase 9.
const ALLOWLIST_CEILING: string[] = [];

const isScanned = (path: string) =>
	/\.(svelte|css|ts)$/.test(path) &&
	!GENERATED.includes(path) &&
	(SCANNED_DIRS.some((d) => path.startsWith(d)) ||
		TV_FILES.includes(path) ||
		TV_DIRS.some((d) => path.startsWith(`src/lib/tv/${d}/`)));

// A CSS named colour as a declaration's value (`color: white`) or a Tailwind palette class (`bg-red-500`, `text-white`).
// shortcut: the common names, not all 148; extend the list when a review finds another.
const NAMES = ['white', 'black', 'red', 'green', 'blue', 'yellow', 'orange', 'purple', 'pink', 'gray', 'grey']
	.concat(['silver', 'maroon', 'navy', 'teal', 'olive', 'lime', 'aqua', 'fuchsia', 'cyan', 'magenta', 'gold'])
	.concat(['brown', 'violet', 'indigo'])
	.join('|');
const PROPS = 'color|background(?:-color)?|fill|stroke|border(?:-[a-z]+)*|outline(?:-color)?|caret-color|box-shadow';
const UTILS = 'text|bg|border|ring|fill|stroke|outline|shadow|from|via|to|decoration|caret|divide|placeholder';
const NAMED_COLOUR = new RegExp(
	`(?:\\b(?:${PROPS})\\s*:\\s*[^;"'{}\\n]*?|\\b(?:${UTILS})-)\\b(${NAMES})\\b(?![\\w-]*\\))`,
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
const allowlist = () =>
	readFileSync(ALLOWLIST_PATH, 'utf8')
		.split('\n')
		.map((l) => l.trim())
		.filter((l) => l && !l.startsWith('#'));

test('DS-16: no raw colour or px in new code (components/enc, design, client, admin and the new /tv files)', () => {
	const scanned = files('src/lib').filter(isScanned);
	expect(scanned).toContain('src/lib/design/prefs.ts');
	const exempt = new Set(allowlist());
	const offenders = scanned
		.filter((f) => !exempt.has(f))
		.flatMap((f) => rawValues(readFileSync(join(CORE, f), 'utf8')).map((v) => `${f}: ${v}`));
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
});

test('DS-16, DL-BLD-16: the scan covers new code only', () => {
	for (const f of [
		'src/lib/components/enc/row/Row.svelte',
		'src/lib/design/glow.css',
		'src/lib/client/nowbar/NowBar.svelte',
		'src/lib/admin/shell.ts',
		'src/lib/tv/frame.ts',
		'src/lib/tv/glow-tv.css',
		'src/lib/tv/stage/LyricStage.svelte',
		'src/lib/tv/notices/RoomNotice.svelte'
	])
		expect(isScanned(f)).toBe(true);
	for (const f of [
		'src/lib/tv/TvLobby.svelte',
		'src/lib/tv/tokens.css',
		'src/lib/components/ui/button/button.svelte',
		'src/lib/components/SongRow.svelte',
		'src/routes/(phone)/queue/+page.svelte',
		'src/app.css',
		'src/lib/design/tokens.css',
		'src/lib/design/readme.md'
	])
		expect(isScanned(f)).toBe(false);
});

/** Each allowlisted path must be held by the ceiling, be scanned, exist, and still hold a raw value. */
function allowlistErrors(entries: string[]): string[] {
	return entries.flatMap((f) => {
		if (!ALLOWLIST_CEILING.includes(f)) return [`${f}: not on the DS-16 ceiling; a new file is never exempt`];
		if (!isScanned(f)) return [`${f}: outside the scanned trees`];
		let text: string;
		try {
			text = readFileSync(join(CORE, f), 'utf8');
		} catch {
			return [`${f}: no such file; remove it from the allowlist`];
		}
		return rawValues(text).length ? [] : [`${f}: holds no raw value any more; remove it from the allowlist`];
	});
}

test('DS-16: the raw-value allowlist only shrinks, so a path added to it fails', () => {
	expect(allowlistErrors(allowlist())).toEqual([]);
	expect(allowlistErrors(['src/lib/client/nowbar/NowBar.svelte'])).toEqual([
		'src/lib/client/nowbar/NowBar.svelte: not on the DS-16 ceiling; a new file is never exempt'
	]);
});
