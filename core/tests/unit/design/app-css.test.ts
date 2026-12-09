// ENC-DS-002 (DS-03, DS-11, DS-13), ENC-DS-001, ENC-CLN-002 (DS-10): app.css is the design system's imports and
// nothing of the old app's. Compiled with Tailwind's own compile() over every class-like word the vendored
// primitives hold.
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
const UI_WORDS = svelteFiles(join(SRC, 'lib/components/ui'))
	.filter((f) => !f.endsWith('.gallery.svelte'))
	.flatMap((f) => words(readFileSync(f, 'utf8')));
const css = async (src: string, words: string[] = UI_WORDS, patch: Patch = (_, text) => text) =>
	(await compile(src, { base: SRC, loadStylesheet: loader(patch) })).build([...new Set(words)]);

test('app.css imports the design files in one marked, append-only block', () => {
	const block = APP.slice(APP.indexOf('/* THE DESIGN SYSTEM'), APP.indexOf('/* END DESIGN SYSTEM IMPORTS */'));
	const lines = block.split('\n').filter((l) => l && !l.startsWith('/*') && !l.startsWith('   '));
	// These three come first; later files (fonts, glow) append their own line below them.
	expect(lines.slice(0, 3)).toEqual([
		"@import './lib/design/tokens.css';",
		"@import './lib/design/theme.css';",
		"@import './lib/design/base.css' layer(base);"
	]);
	for (const line of lines) expect(line).toMatch(/^@import '\.\/lib\/design\/[\w-]+\.css'( layer\(\w+\))?;$/);
});

// ENC-CLN-002 (DS-10): the old :root, its @theme bridge, the Spotlight tokens and the old focus ring are deleted, so
// app.css declares no token of its own and every value comes from lib/design.
test('DS-10: app.css keeps no old token, no @theme bridge and no old focus ring', async () => {
	const code = APP.replace(/\/\*[\s\S]*?\*\//g, '');
	expect(code).not.toMatch(/@theme/);
	expect(code).not.toMatch(/:root\s*\{/);
	expect(code.match(/^\s*--[\w-]+\s*:/gm) ?? []).toEqual([]);
	expect(code).not.toContain("@import './tokens.css'");
	expect(readdirSync(SRC)).not.toContain('tokens.css');
	expect(readdirSync(join(SRC, 'lib/tv'))).not.toContain('tokens.css');
});

/** Every `var(--name)` an app source file reads, minus the design system's own and the locals a rule sets itself. */
function oldReads(): string[] {
	const files = (dir: string): string[] =>
		readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
			e.isDirectory() ? files(join(dir, e.name)) : /\.(svelte|css|ts)$/.test(e.name) ? [join(dir, e.name)] : []
		);
	return files(SRC).flatMap((f) => {
		const text = readFileSync(f, 'utf8');
		const set = new Set(
			[...text.matchAll(/(?:^|[\s;{(])(--[\w-]+)\s*:|style:(--[\w-]+)|setProperty\('(--[\w-]+)'/gm)].map(
				(m) => m[1] ?? m[2] ?? m[3]
			)
		);
		return [...text.matchAll(/var\((--[\w-]+)/g)]
			.map((m) => m[1]!)
			.filter((n) => !n.startsWith('--enc-') && !n.startsWith('--tw-') && !set.has(n))
			.map((n) => `${f.slice(SRC.length + 1)}: ${n}`);
	});
}

test('DS-10: no --ph- or Spotlight (--role-) variable remains in src/, and nothing reads an undeclared old token', () => {
	const reads = oldReads();
	expect(reads.filter((r) => /: --(ph|role)-/.test(r))).toEqual([]);
	// The old ladder's names, read where nothing declares them any more.
	const OLD =
		/: --(bg|bg2|card|card2|line|line-strong|ink|ink-dim|accent|accent2|on-accent|focus|ring|tap|danger|control-line|track-bg|scrim-strong|radius|radius-btn|radius-pill|max-w|stage-glow|space-[\w]+|lh-[\w]+|motion-[\w]+|tv-[\w-]+)$/;
	expect(reads.filter((r) => OLD.test(r))).toEqual([]);
});

test('DS-13: every page gets the reset, base colour and font, and the 3px / 3px cyan ring; no [data-ui] scope is left', async () => {
	const out = await css(APP);
	// Every block with exactly this selector, joined.
	const rule = (selector: string) => {
		const bodies = out
			.split(`${selector} {`)
			.slice(1)
			.map((s) => s.slice(0, s.indexOf('}')));
		expect(bodies.length).toBeGreaterThan(0);
		return bodies.join('\n');
	};
	// ENC-CLN-004: the scope is lifted, so no rule keys on the attribute any more.
	expect(out).not.toContain('data-ui');
	expect(rule(':root')).toContain('--primary: var(--enc-color-accent-primary);');
	const root = rule('body');
	expect(root).toContain('background: var(--enc-color-bg);');
	expect(root).toContain('color: var(--enc-color-text-primary);');
	expect(root).toContain('font-family: var(--enc-font-family-body);');
	// The reset is Tailwind's Preflight, in `base` under every utility (ENC-CLN-004), not a scoped copy of it.
	expect(APP).toContain("@import 'tailwindcss/preflight.css' layer(base);");
	expect(out).toMatch(/@layer base \{\s*\*, ::after, ::before, ::backdrop, ::file-selector-button \{[^}]*margin: 0;/);
	// What Preflight takes from the browser and the prototypes keep: bold headings and underlined links, set after
	// Preflight's own heading and link rules in the same layer (G-27 Pill Clap @p320, #3524).
	const heads = out.indexOf(':is(h1, h2, h3, h4, h5, h6) {');
	const links = out.lastIndexOf('\n  a {');
	expect(heads).toBeGreaterThan(out.indexOf('font-weight: inherit;'));
	expect(links).toBeGreaterThan(out.indexOf('text-decoration: inherit;'));
	expect(rule(':is(h1, h2, h3, h4, h5, h6)')).toContain('var(--enc-font-weight-bold)');
	expect(rule('\n  a')).toContain('text-decoration: underline;');
	const ring = rule('\n  :focus-visible');
	expect(ring).toContain('outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus);');
	expect(ring).toContain('outline-offset: var(--enc-border-focus-offset);');
	// The old 2px ring is gone (ENC-CLN-002).
	expect(out).not.toMatch(/outline: 2px solid var\(--focus\)/);
});

test("DS-11: with the initial resets on, Tailwind's defaults and the old bridge's utilities no longer generate", async () => {
	const gone = [
		'p-4',
		'bg-red-500',
		'text-white',
		'rounded-xl',
		'shadow-sm',
		'text-sm',
		'ease-in-out',
		'sm:flex',
		'md:flex',
		'text-ph-xs',
		'leading-app-normal',
		'duration-fast'
	];
	const kept = ['p-md', 'gap-lg', 'p-tap', 'rounded-pill', 'text-tv-body', 'ease-out', 'bg-surface-raised'];
	// DS-12: shadcn's names read the alias variables, so stock component classes keep working.
	const shadcn = ['bg-primary', 'text-muted-foreground', 'bg-card', 'border-input', 'ring-ring'];
	const out = await css(APP, [...gone, ...kept, ...shadcn, 'tablet:flex', 'admin:flex']);
	for (const cls of gone) expect(out).not.toContain(`.${cls.replace(':', '\\:')} {`);
	for (const cls of [...kept, ...shadcn]) expect(out).toContain(`.${cls} {`);
	expect(out).toContain('@media (min-width: 37.5em)');
	expect(out).toContain('@media (min-width: 60em)');
	expect(out).not.toMatch(/--color-red-500|--spacing:/);
});

test('DS-03: no dark: variant anywhere in the stylesheets or the compiled CSS', async () => {
	const files = ['tokens.css', 'theme.css', 'base.css'].map((f) => join(SRC, 'lib/design', f));
	const sheets = [APP, ...files.map((f) => readFileSync(f, 'utf8'))];
	for (const sheet of sheets) expect(sheet).not.toMatch(/\bdark:/);
	expect(await css(APP)).not.toMatch(/dark\\:|prefers-color-scheme: dark/);
});

/** app.css compiled, and every file its own `@source` globs reach, as the Vite plugin scans them. */
async function sourced() {
	const compiled = await compile(APP, { base: SRC, loadStylesheet: loader((_, text) => text) });
	const reached = compiled.sources
		.filter((s) => !s.negated)
		.flatMap((s) => [...new Bun.Glob(s.pattern).scanSync({ cwd: s.base, absolute: true })])
		.map((f) => resolve(f));
	return { compiled, reached };
}

// #3607: `h-tap-min` is written only on route pages (/admin/storage, /admin/workers/[workerId]), so it generates only
// while src/routes/ is a source.
test('a utility class written only on a route page generates', async () => {
	const { compiled, reached } = await sourced();
	const out = compiled.build([...new Set(reached.flatMap((f) => words(readFileSync(f, 'utf8'))))]);
	const word = /(?<![\w-])h-tap-min(?![\w-])/;
	expect(svelteFiles(join(SRC, 'lib')).filter((f) => word.test(readFileSync(f, 'utf8')))).toEqual([]);
	expect(out.includes('.h-tap-min {')).toBe(true);
});

// #4123: every admin component is reached, so a utility written only there generates. src/lib/admin/ had none of its
// own yet, which is why its missing source went unseen.
test("every src/lib/admin component is in app.css's Tailwind sources", async () => {
	const reached = new Set((await sourced()).reached);
	const admin = svelteFiles(join(SRC, 'lib/admin'));
	expect(admin.length).toBeGreaterThan(0);
	expect(admin.filter((f) => !reached.has(resolve(f)))).toEqual([]);
});
