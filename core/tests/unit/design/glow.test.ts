// ENC-DS-007 (DS-23, DS-23a, DS-24): the phone glows in src/lib/design/glow.css, the TV's in src/lib/tv/glow-tv.css.
// Compiled with Tailwind's own compile() over every glow utility, then lowered for Chrome 111 like the build does.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { transform } from 'lightningcss';
import { compile } from 'tailwindcss';

const CORE = resolve(import.meta.dir, '../../..');
const SRC = join(CORE, 'src');
const PHONE_GLOW = join(SRC, 'lib/design/glow.css');
const TV_GLOW = join(SRC, 'lib/tv/glow-tv.css');
const UTILITIES = ['glow-sm', 'glow-md', 'glow-lg', 'glow-lift', 'glow-press', 'neon-text', 'glass'];
const req = createRequire(join(CORE, 'package.json'));
const loadStylesheet = async (id: string, base: string) => {
	const path = id.startsWith('.') ? resolve(base, id) : req.resolve(id);
	return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
};

/** The glow utilities' rules in an entry stylesheet's build, nesting flattened for Chrome 111 like the build does. */
async function built(entry: string): Promise<string> {
	const compiler = await compile(readFileSync(join(SRC, entry), 'utf8'), { base: SRC, loadStylesheet });
	const css = compiler.build(UTILITIES);
	const flat = transform({ filename: entry, code: Buffer.from(css), targets: { chrome: 111 << 16 } }).code.toString();
	const rules = flat.match(/^[ \t]*\.(?:glow-[\w-]+|neon-text|glass)\b[^{]*\{[^}]*\}/gm) ?? [];
	return rules.map((r) => r.trim()).join('\n');
}

let root = '';
beforeAll(() => void (root = mkdtempSync(join(tmpdir(), 'glow-'))));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Every stylesheet an entry pulls in through @import, transitively. */
function importGraph(file: string, seen = new Set<string>()): Set<string> {
	if (seen.has(file) || !file.startsWith(SRC)) return seen;
	seen.add(file);
	for (const [, to] of readFileSync(file, 'utf8').matchAll(/@import '(\.[^']+)'/g))
		importGraph(resolve(dirname(file), to!), seen);
	return seen;
}

test('DS-23: /tv loads next.css, whose imports reach glow-tv.css and never the phone glow.css', () => {
	expect(readFileSync(join(SRC, 'routes/tv/+layout.svelte'), 'utf8')).toContain("import '$lib/tv/next.css';");
	for (const entry of ['lib/tv/next.css', 'tv.css']) {
		const tv = importGraph(join(SRC, entry));
		expect([entry, tv.has(TV_GLOW), tv.has(PHONE_GLOW)]).toEqual([entry, true, false]);
	}
	for (const entry of ['phone.css', 'screens.css']) {
		const graph = importGraph(join(SRC, entry));
		expect([entry, graph.has(PHONE_GLOW), graph.has(TV_GLOW)]).toEqual([entry, true, false]);
	}
});

test('DS-23: the /tv CSS holds no rule from the phone glow.css; both builds define every glow utility', async () => {
	const [phone, tv] = await Promise.all([built('phone.css'), built('tv.css')]);
	for (const name of UTILITIES) {
		expect(phone).toContain(`.${name}`);
		expect(tv).toContain(`.${name}`);
	}
	expect(phone).toContain('box-shadow: var(--enc-glow-sm)');
	for (const phoneOnly of ['box-shadow', 'backdrop-filter', 'filter:', 'drop-shadow', 'radial-gradient'])
		expect([phoneOnly, tv.includes(phoneOnly)]).toEqual([phoneOnly, false]);
	expect(tv).toContain('outline-offset: var(--enc-border-tv-tube)');
	expect(tv).toContain('text-shadow: 0 0 var(--enc-glow-blur-tv-text) var(--enc-glow-color)');
});

/** css-baseline.mjs over `files`, each one also passed as /tv CSS. */
function baseline(files: string[]) {
	const args = ['scripts/css-baseline.mjs', '--dir', root, ...files.flatMap((f) => ['--tv', f])];
	const r = spawnSync(process.execPath, args, {
		cwd: CORE,
		encoding: 'utf8',
		env: { ...process.env, GITHUB_STEP_SUMMARY: '' }
	});
	return { status: r.status, out: r.stdout + r.stderr };
}

test('the TV denylist of css-baseline.mjs passes on glow-tv.css, as written and as built', async () => {
	const builtTv = join(root, 'tv.css');
	writeFileSync(builtTv, await built('tv.css'));
	const r = baseline([TV_GLOW, builtTv]);
	expect(r.out).toContain('TV CSS denylist (04 §9, TV-13/TV-14): 0 finding(s) in 2 /tv file(s)');
	expect(r.status).toBe(0);
	// The phone file would not: the denylist does read these properties.
	expect(baseline([PHONE_GLOW]).out).toMatch(/TV CSS denylist \(04 §9, TV-13\/TV-14\): [1-9]\d* finding/);
});

const sources = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? sources(join(dir, e.name)) : /\.(css|svelte)$/.test(e.name) ? [join(dir, e.name)] : []
	);

/** The body of every @keyframes block in `text`. */
function keyframes(text: string): string[] {
	const out: string[] = [];
	for (const m of text.matchAll(/@(?:-webkit-)?keyframes\s+[^\s{]+\s*\{/g)) {
		let depth = 1;
		let j = m.index + m[0].length;
		for (; j < text.length && depth; j++) depth += text[j] === '{' ? 1 : text[j] === '}' ? -1 : 0;
		out.push(text.slice(m.index, j));
	}
	return out;
}

test('DS-24: no @keyframes anywhere in src animates box-shadow', () => {
	const files = sources(SRC);
	expect(files.length).toBeGreaterThan(50);
	const offenders = files.flatMap((f) =>
		keyframes(readFileSync(f, 'utf8'))
			.filter((k) => /box-shadow/.test(k))
			.map((k) => `${f.slice(CORE.length + 1)}: ${k.split('{')[0]!.trim()}`)
	);
	expect(offenders).toEqual([]);
	expect(keyframes('@keyframes rxroom { 0% { box-shadow: 0 0 0 red } }')).toHaveLength(1);
});

test('DS-23a: the halo references static/tv/glow/atlas.webp and no other image, and the atlas is there', () => {
	const urls = [...readFileSync(TV_GLOW, 'utf8').matchAll(/url\(\s*['"]?([^'")]+)/g)].map((m) => m[1]);
	expect(urls).toEqual(['/tv/glow/atlas.webp']);
	expect(existsSync(join(CORE, 'static/tv/glow/atlas.webp'))).toBe(true);
});
