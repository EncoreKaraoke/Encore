#!/usr/bin/env bun
// The /tv bundle gate (ENC-FND-009), after `bun run build`. The denylist walks source, since a chunk doesn't list its
// modules. Exit 1 over budget (with `ENCORE_BUDGETS=1`), denylisted or a second decorative image, 2 no build. The budgets are tv-budgets.json's `bundle` row (ENC-TVP-012);
// `--budgets <file>` reads another copy, as the seeded-regression tests do; `--json <file>` writes the size table.
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const arg = (name) => {
	const i = process.argv.indexOf(name);
	return i > 0 ? process.argv[i + 1] : undefined;
};
const budgets = JSON.parse(readFileSync(arg('--budgets') ?? join(import.meta.dirname, '../tv-budgets.json'), 'utf8'));
const BUDGET = { js: budgets.bundle.jsGzBytes, css: budgets.bundle.cssGzBytes };
const DENY = [
	[/^src\/lib\/client\//, 'src/lib/client/**'],
	[/^src\/lib\/admin\//, 'src/lib/admin/**'],
	[/^src\/lib\/components\/ui\//, 'components/ui/**'],
	[/^src\/lib\/components\/enc\/sheet\//, 'components/enc/sheet/**'],
	[/^svelte-sonner(\/|$)/, 'svelte-sonner'],
	[/^qrcode(\/|$)/, 'qrcode'],
	[/^@lucide\/svelte$/, '@lucide/svelte barrel'],
	// TV-53: ESLint holds the TV's own files; this holds a shared component the TV imports.
	[/^svelte\/(transition|animate)$/, 'Svelte transitions (TV-53)'],
	// DS-23: tv.css brings glow-tv.css instead; the walk follows CSS @import chains to see it.
	[/^src\/lib\/design\/glow\.css$/, 'phone glow.css'],
	// The TV's words are en-tv.ts; the phone catalogue is about 12 KB gz the TV never shows (#1931).
	[/^src\/lib\/copy\/(en|index)\.ts$/, 'phone copy catalogue'],
	// en.ts puts its words together from copy/phone/, so one of those files is the same catalogue in part.
	[/^src\/lib\/copy\/phone\//, 'phone copy catalogue (copy/phone/**)'],
	// D-48 (TV-65): a TV extra's render path loads with a dynamic import() only while it is on (`tv/extras-load.ts`).
	[/^src\/lib\/tv\/extras\//, 'src/lib/tv/extras/**']
];
// The TV's own page and layout (not the root layout it shares with the phones).
const TV_OWN = ['src/routes/tv/+page.svelte', 'src/routes/tv/+layout.svelte'];
// The TV's own rules, on top of DENY. The contract barrel re-exports every schema and catalogue, and a top-level
// `makeRegistry` call keeps them all in the chunk, so the TV imports the contract files it uses directly.
// The phone's PartyStore is made on import; the TV's socket writes `tv/link.svelte.ts` and its room `tv-store`.
const TV_DENY = [
	[/^src\/lib\/contract\/index\.ts$/, 'contract index'],
	[/^src\/lib\/party\/store\.svelte\.ts$/, 'phone party store']
];
// The /tv route's layout chain and page, as SvelteKit's generated nodes name them.
const ROUTE_FILE = /^src\/routes\/(tv\/)?\+layout\.(svelte|ts|js)$|^src\/routes\/tv\/\+page\.(svelte|ts|js)$/;
// SvelteKit's client loads the root error page on every route, so its bytes count against /tv (CLAIM 13's finding).
// It draws the phone's S-02/S-03 moments on their routes, so it is not walked for DENY; it is for TV_DENY, whose
// modules would load on /tv through it.
const ERROR_FILE = /^src\/routes\/\+error\.svelte$/;
// A TV extra's render path loads only while it is on, and has its own allowance (TV-67), so lazy chunks under it are
// listed in the table but not counted.
const EXTRA_SRC = /^src\/lib\/tv\/extras\//;

const root = resolve(arg('--root') ?? join(import.meta.dirname, '..'));
const rel = (p) => relative(root, p).replaceAll('\\', '/');
// #3799: the screens a night shows once or never load with a dynamic import() (`tv/screens-load.svelte.ts`), fetched
// a moment after the first paint, so their JS is listed and summed apart, off the boot path. Their CSS stays counted:
// SvelteKit links a lazy component's CSS in the page's head.
const SCREENS_LOAD = join(root, 'src/lib/tv/screens-load.svelte.ts');
const LAZY_SCREEN = new Set(
	(existsSync(SCREENS_LOAD) ? [...readFileSync(SCREENS_LOAD, 'utf8').matchAll(/import\('\.\/([^']+)'\)/g)] : [])
		.map((m) => `src/lib/tv/${m[1]}`)
		.map((f) => ['', '.ts', '.js'].map((ext) => f + ext).find((p) => existsSync(join(root, p))) ?? f)
);
const client = join(root, '.svelte-kit/output/client');
const manifestPath = join(client, '.vite/manifest.json');
if (!existsSync(manifestPath)) {
	console.error(`tv-bundle: no ${rel(manifestPath)}; run \`bun run build\` first`);
	process.exit(2);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

// The nodes /tv loads, and the route files each one re-exports.
const nodes = new Map();
for (const key of Object.keys(manifest)) {
	if (!/^\.svelte-kit\/generated\/client(-optimized)?\/nodes\/\d+\.js$/.test(key)) continue;
	const text = readFileSync(join(root, key), 'utf8');
	const files = [...text.matchAll(/from\s*["']([^"']+)["']/g)].map((m) => rel(resolve(root, dirname(key), m[1])));
	if (files.some((f) => ROUTE_FILE.test(f) || ERROR_FILE.test(f))) nodes.set(key, files);
}
const errorNodes = new Set([...nodes].filter(([, files]) => files.some((f) => ERROR_FILE.test(f))).map(([k]) => k));
if (![...nodes.values()].flat().some((f) => f.startsWith('src/routes/tv/+page.'))) {
	console.error('tv-bundle: no client node for src/routes/tv/+page in the manifest');
	process.exit(2);
}

// Sizes: the client entries, the /tv nodes and the root error node, plus every chunk they import, statically or
// lazily (a lazy chunk is marked `lazy`, an extra's is listed but not counted).
const entries = Object.keys(manifest).filter(
	(k) => /generated\/client(-optimized)?\/app\.js$/.test(k) || /runtime\/client\/entry\.js$/.test(k)
);
const rows = new Map();
const seen = new Set();
const LAZY_MARK = 'lazy screen, JS not counted';
const visit = (key, how) => {
	const chunk = manifest[key];
	if (seen.has(key) || !chunk) return;
	seen.add(key);
	const extra = EXTRA_SRC.test(chunk.src ?? key);
	if (LAZY_SCREEN.has(chunk.src)) how = LAZY_MARK;
	const lazy = how === LAZY_MARK;
	const mark = extra ? 'extra, not counted' : how;
	const from = `${nodes.get(key)?.join(', ') ?? chunk.name ?? key}${mark ? `; ${mark}` : ''}`;
	for (const [kind, file] of [['js', chunk.file], ...(chunk.css ?? []).map((f) => ['css', f])]) {
		if (rows.has(file)) continue;
		const bytes = readFileSync(join(client, file));
		const row = {
			kind,
			file,
			from: kind === 'css' ? (mark ?? '') : from,
			raw: bytes.length,
			gz: gzipSync(bytes).length
		};
		rows.set(file, { ...row, counted: !extra && !(lazy && kind === 'js'), lazy: lazy && kind === 'js' });
	}
	for (const next of chunk.imports ?? []) visit(next, extra ? 'extra, not counted' : how);
	// The app entry lazily imports every route's node; only /tv's own (and the error page's) are /tv's.
	for (const next of chunk.dynamicImports ?? [])
		if (!NODE_KEY.test(next) || nodes.has(next)) visit(next, extra ? 'extra, not counted' : lazy ? LAZY_MARK : 'lazy');
};
const NODE_KEY = /^\.svelte-kit\/generated\/client(-optimized)?\/nodes\/\d+\.js$/;
// The nodes first, so a chunk is marked by the first node that needs it rather than by the entry's lazy route table.
const ordered = [...[...nodes.keys()].filter((k) => !errorNodes.has(k)), ...errorNodes, ...entries];
for (const key of ordered) visit(key, errorNodes.has(key) ? 'error page' : undefined);

// Denylist: every module the route files reach through value imports, static only.
const CODE = /\.(svelte|ts|js|mjs)$/;
function resolveSpec(from, spec) {
	if (spec.includes('?') || /^(\$(?!lib\b)|virtual:|node:|\/)/.test(spec)) return null;
	if (!spec.startsWith('.') && !spec.startsWith('$lib')) return spec;
	const base = spec.startsWith('$lib')
		? join(root, 'src/lib', spec.slice(4))
		: resolve(dirname(join(root, from)), spec);
	const stem = base.replace(/\.js$/, '');
	const tries = ['', '.ts', '.js', '.svelte.ts', '/index.ts', '/index.js'].map((ext) => base + ext);
	for (const p of [`${stem}.ts`, ...tries]) if (CODE.test(p) && existsSync(p)) return rel(p);
	return existsSync(base) ? rel(base) : null;
}
function valueImports(file, text) {
	if (file.endsWith('.css'))
		return [...text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/@import\s+(?:url\(\s*)?(['"])([^'"\n]+)\1/g)].map(
			(m) => m[2]
		);
	let code = file.endsWith('.svelte')
		? [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n')
		: text;
	code = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
	const specs = [];
	const IMPORT_FROM = /\b(import|export)\s+(type\s+)?((?:[\w$*\s,]|\{[^}]*\})*?)\s*from\s*(['"])([^'"\n]+)\4/g;
	for (const m of code.matchAll(IMPORT_FROM)) {
		// `import { type A, type B } from` names nothing at run time; a default or namespace beside the braces does.
		const names = m[3].replace(/\{[^}]*\}/, (b) => b.replace(/\btype\s+[\w$]+(\s+as\s+[\w$]+)?/g, ''));
		if (!m[2] && /[\w$*]/.test(names)) specs.push(m[5]);
	}
	for (const m of code.matchAll(/\bimport\s*(['"])([^'"\n]+)\1/g)) specs.push(m[2]);
	return specs;
}
/** Every module the seeds reach, each mapped to the module that imported it first. */
function walk(seeds) {
	const reached = new Map();
	const queue = [...new Set(seeds)];
	for (const f of queue) reached.set(f, null);
	while (queue.length) {
		const file = queue.shift();
		if (!(CODE.test(file) || file.endsWith('.css')) || !file.startsWith('src/')) continue;
		for (const spec of valueImports(file, readFileSync(join(root, file), 'utf8'))) {
			const id = resolveSpec(file, spec);
			if (id === null || reached.has(id)) continue;
			reached.set(id, file);
			queue.push(id);
		}
	}
	return reached;
}
const hits = [];
function deny(reached, rules) {
	const chain = (id) => {
		const path = [id];
		while (reached.get(path[0])) path.unshift(reached.get(path[0]));
		return path.join(' -> ');
	};
	for (const id of reached.keys()) {
		const rule = rules.find(([re]) => re.test(id));
		if (rule) hits.push({ id, rule: rule[1], chain: chain(id) });
	}
}
const walked = [...nodes].filter(([k]) => !errorNodes.has(k)).flatMap(([, files]) => files);
const reached = walk(walked.filter((f) => f.startsWith('src/') && !ERROR_FILE.test(f)));
deny(reached, DENY);
const errorFiles = [...errorNodes].flatMap((k) => nodes.get(k)).filter((f) => ERROR_FILE.test(f));
deny(walk([...TV_OWN, ...errorFiles].filter((f) => existsSync(join(root, f)))), TV_DENY);
// #3799: a lazy screen, or the chunk that re-exports them, imported statically puts its JS back on the boot path.
const lazyFiles = [...LAZY_SCREEN].filter((f) => existsSync(join(root, f)));
const LAZY_MODULES = new Set([
	...lazyFiles,
	// The screens it re-exports only: anything else there (a helper) may be shared with the boot path.
	...lazyFiles
		.flatMap((f) => valueImports(f, readFileSync(join(root, f), 'utf8')).map((s) => resolveSpec(f, s)))
		.filter((id) => id?.startsWith('src/lib/tv/screens/'))
]);
deny(reached, [[{ test: (id) => LAZY_MODULES.has(id) }, 'a lazy screen, statically imported (#3799)']]);

const sorted = [...rows.values()].sort((a, b) => b.gz - a.gz);
const total = { js: 0, css: 0 };
for (const r of sorted) if (r.counted) total[r.kind] += r.gz;
const kb = (n) => (n / 1000).toFixed(1);
console.log('kind   gz KB  raw KB  file  (source)');
for (const r of sorted) {
	const from = r.from ? `  (${r.from})` : '';
	console.log(`${r.kind.padEnd(4)} ${kb(r.gz).padStart(7)} ${kb(r.raw).padStart(7)}  ${r.file}${from}`);
}
const fails = [];
// Off until the redesign's switch and the old code's deletion (#3143): an over-budget line is printed, not failed.
// `ENCORE_BUDGETS=1` fails it again. The denylist below always fails.
const BUDGETS_ON = process.env.ENCORE_BUDGETS === '1';
const over = (msg) => void (BUDGETS_ON && fails.push(msg));
// Each verdict line, printed and kept for the run summary.
const said = [];
const say = (line) => void (console.log(line), said.push(line));
for (const kind of ['js', 'css']) {
	const ok = total[kind] < BUDGET[kind];
	say(`${kind} total ${kb(total[kind])} KB gz, budget < ${kb(BUDGET[kind])} KB: ${ok ? 'ok' : 'OVER'}`);
	if (!ok) over(`${kind} ${kb(total[kind])} KB gz is over the ${kb(BUDGET[kind])} KB budget`);
}
const lazyJs = sorted.filter((r) => r.lazy).reduce((n, r) => n + r.gz, 0);
if (lazyJs) {
	say(`lazy screens' js ${kb(lazyJs)} KB gz, fetched after the first paint: not counted`);
	say(`js everything /tv loads (counted + lazy screens) ${kb(total.js + lazyJs)} KB gz`);
}
/** A WebP's canvas sides from its header: VP8X (alpha, what Chromium writes), VP8L (lossless) or VP8 (lossy). */
function webpSides(b) {
	const kind = b.toString('ascii', 12, 16);
	if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
	if (kind === 'VP8L') return [(b.readUInt32LE(21) & 0x3fff) + 1, ((b.readUInt32LE(21) >> 14) & 0x3fff) + 1];
	return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}
// 04 §8 (TV-54, DL-BLD-06): the one decorative image, the glow atlas: its bytes and its sides.
const atlas = join(root, 'static/tv/glow/atlas.webp');
if (existsSync(atlas)) {
	const bytes = statSync(atlas).size;
	const [w, h] = webpSides(readFileSync(atlas));
	const ok = bytes <= budgets.bundle.atlasBytes;
	say(`glow atlas ${kb(bytes)} KB, budget ≤ ${kb(budgets.bundle.atlasBytes)} KB: ${ok ? 'ok' : 'OVER'}`);
	if (!ok) over(`glow atlas ${kb(bytes)} KB is over the ${kb(budgets.bundle.atlasBytes)} KB budget`);
	const max = budgets.bundle.atlasMaxPx;
	const fits = w <= max && h <= max;
	say(`glow atlas ${w} × ${h} px, budget ≤ ${max} px a side: ${fits ? 'ok' : 'OVER'}`);
	if (!fits) over(`glow atlas ${w} × ${h} px is over the ${max} px budget`);
} else say('glow atlas: not built yet (DL-BLD-06)');
// TV-72, DL-BLD-24: the atlas is the one decorative image, so /tv's CSS names no other. Always fails, as the denylist.
// Every CSS file /tv can load, an extra's too (each one's render path is still the TV's): an unquoted `url()`, or a
// quoted image anywhere, which covers `url("…")` and `image-set("…" 1x)`.
// shortcut: CSS only, where a decorative image lives; an <img> in markup isn't seen. Scan the JS if one lands.
const IMAGE =
	/url\(\s*([^'")\s]+?\.(?:webp|png|jpe?g|avif|gif|svg))(?:[?#][^'")\s]*)?\s*\)|(['"])([^'"\n]+?\.(?:webp|png|jpe?g|avif|gif|svg))(?:[?#][^'"\n]*)?\2/gi;
const images = new Set();
for (const r of sorted.filter((r) => r.kind === 'css'))
	for (const m of readFileSync(join(client, r.file), 'utf8').matchAll(IMAGE)) {
		const url = m[1] ?? m[3];
		if (url.startsWith('data:')) continue;
		const from = url.startsWith('/') ? url.slice(1) : relative(client, resolve(client, dirname(r.file), url));
		images.add(from.replaceAll('\\', '/'));
	}
const others = [...images].filter((i) => i !== 'tv/glow/atlas.webp');
say(`decorative images in the /tv CSS: ${[...images].join(', ') || 'none'}: ${others.length ? 'OVER' : 'ok'}`);
for (const i of others) fails.push(`decorative image ${i} in the /tv CSS; the glow atlas is the only one (TV-72)`);
for (const h of hits) fails.push(`denylisted module ${h.id} (${h.rule}) reached: ${h.chain}`);
console.log(`modules reached from the /tv route files: ${reached.size}`);

if (process.env.GITHUB_STEP_SUMMARY) {
	const md = [
		'### /tv bundle (ENC-FND-009)',
		'',
		`JS **${kb(total.js)} KB** gz (budget < ${kb(BUDGET.js)}), CSS **${kb(total.css)} KB** gz (budget < ${kb(BUDGET.css)})`,
		'',
		BUDGETS_ON
			? 'Budgets fail the job (`ENCORE_BUDGETS=1`).'
			: 'Budgets are recorded, not failed, until `ENCORE_BUDGETS=1` (#3143); the denylist and the one-image rule fail.',
		'',
		...said.map((l) => `- ${l}`),
		'',
		'| kind | gz KB | raw KB | file | source |',
		'|---|---:|---:|---|---|',
		...sorted.map((r) => `| ${r.kind} | ${kb(r.gz)} | ${kb(r.raw)} | \`${r.file}\` | ${r.from} |`),
		'',
		...(fails.length ? ['**Failures**', '', ...fails.map((f) => `- ${f}`)] : ['No failures.']),
		''
	];
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join('\n'));
}
// The size table for the tv-perf report (ENC-TVP-013).
if (arg('--json'))
	writeFileSync(
		arg('--json'),
		JSON.stringify({
			js: kb(total.js),
			css: kb(total.css),
			lazyJs: kb(lazyJs),
			everythingJs: kb(total.js + lazyJs),
			rows: sorted.map((r) => ({ kind: r.kind, gz: kb(r.gz), raw: kb(r.raw), file: r.file })),
			fails
		})
	);
if (fails.length) {
	for (const f of fails) console.error(`tv-bundle: FAIL ${f}`);
	process.exit(1);
}
console.log('tv-bundle: pass');
