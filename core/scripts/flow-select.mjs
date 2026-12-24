// #5765: the flow specs a pull request reaches, for ci.yml's core-flow. Playwright's `--only-changed` picks the spec
// files the PR changes and those whose imports reach a changed file (world/ helpers, fixtures, $lib copy and
// contracts). core-fuzz's 5 files are left out when core-fuzz runs on the same head. The nightly still runs them all.
// A spec opens a page by its URL, not by import, so `--only-changed` misses app code (#6175): the route walk adds the
// specs that open a page whose imports reach a changed file (`routeReach`).
// In CI: `node scripts/flow-select.mjs <base> [--less-fuzz]`, with GITHUB_OUTPUT; it writes `files` and `shards`.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SPECS = 'tests/playwright/specs/';
/** What core-fuzz runs by name (ci.yml). */
const FUZZ_FILES = ['fuzz', 'harness', '01-join', '02-discover', '03-search'].map((f) => `${SPECS}flow/${f}.spec.ts`);

/** The spec files a `--list` run names plus `extra`, less core-fuzz's when it runs too, and the shards to split them over. */
export function selectFlow(listed, { lessFuzz = false, extra = [] } = {}) {
	const named = new Set([...listed.matchAll(/\bflow\/[\w.-]+\.spec\.ts\b/g)].map(([f]) => SPECS + f));
	for (const f of extra) named.add(f);
	const files = [...named].filter((f) => !(lessFuzz && FUZZ_FILES.includes(f))).sort();
	// One file is one shard: a second would split a handful of tests for another job's setup.
	const shards = files.length === 0 ? [] : files.length === 1 ? [1] : [1, 2];
	return { files, shards };
}

const SOURCE = /\.(ts|js|svelte)$/;
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

/** Every app source file under `dir`, relative to `root`. */
function sources(root, dir) {
	const out = [];
	for (const name of readdirSync(join(root, dir))) {
		const p = join(dir, name);
		if (statSync(join(root, p)).isDirectory()) out.push(...sources(root, p));
		else if (SOURCE.test(name)) out.push(p);
	}
	return out;
}

/** `spec` as imported from `from`, as a file under `src/`, or null for a package or `$app`. */
function resolveImport(root, from, spec) {
	const base =
		spec.startsWith('$lib/') || spec === '$lib'
			? join('src/lib', spec.slice(4))
			: spec.startsWith('.')
				? join(dirname(from), spec)
				: null;
	if (!base) return null;
	// TS's `.js` spelling of a `.ts` file (`$lib/utils.js` is utils.ts, `toggle/index.js` is index.ts).
	const ts = base.endsWith('.js') ? [`${base.slice(0, -3)}.ts`] : [];
	for (const p of [
		base,
		...ts,
		`${base}.ts`,
		`${base}.js`,
		`${base}.svelte`,
		join(base, 'index.ts'),
		join(base, 'index.js')
	])
		if (existsSync(join(root, p)) && statSync(join(root, p)).isFile()) return p;
	return null;
}

/** A page route's URL up to its first parameter (`(client)/playlists/[id]` is `/playlists`); null for the root page. */
function routeUrl(page) {
	const segs = dirname(relative('src/routes', page))
		.split('/')
		.filter((s) => s !== '.' && !/^\(.*\)$/.test(s));
	const param = segs.findIndex((s) => s.includes('['));
	const fixed = param === -1 ? segs : segs.slice(0, param);
	return fixed.length ? `/${fixed.join('/')}` : null;
}

/**
 * #6175: the flow specs that open a page reaching a changed app file. Paths are relative to `root` (core/). A page
 * reaches what its imports reach, lazy `import()` included; a spec opens the page when its source names the URL
 * (`'/playlists'`, `"/playlists/…"`, a template string).
 * shortcut: layouts, the root page and server code are left to the import walk, core-fuzz and the nightly, since
 * through them nearly every spec is reached; an API route is reached by no spec's URL. Revisit if a red slips past.
 */
export function routeReach(changed, root) {
	const app = changed.filter((f) => f.startsWith('src/') && SOURCE.test(f));
	if (!app.length) return [];
	const users = new Map();
	for (const file of sources(root, 'src'))
		for (const [, spec] of readFileSync(join(root, file), 'utf8').matchAll(IMPORT)) {
			const dep = resolveImport(root, file, spec);
			if (dep) users.set(dep, [...(users.get(dep) ?? []), file]);
		}
	// Client code only: through server modules every page reaches nearly everything (the app, the db), which would
	// select all 60 files for any server change.
	const server = (f) => f.startsWith('src/lib/server/') || /\.server\.(ts|js)$/.test(f);
	const reached = new Set(app.filter((f) => !server(f)));
	for (const f of reached) for (const u of users.get(f) ?? []) if (!server(u)) reached.add(u);
	const urls = new Set(
		[...reached]
			.filter((f) => f.startsWith('src/routes/') && /\/\+page\.(svelte|ts)$/.test(f))
			.map(routeUrl)
			.filter(Boolean)
	);
	if (!urls.size) return [];
	const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const opens = [...urls].map((u) => new RegExp(`['"\`]${esc(u)}(?=[/?#'"\`])`));
	return sources(root, `${SPECS}flow`)
		.filter((f) => f.endsWith('.spec.ts'))
		.filter((f) => {
			const text = readFileSync(join(root, f), 'utf8');
			return opens.some((re) => re.test(text));
		})
		.sort();
}

function main(args) {
	const [base, ...flags] = args;
	// A shallow checkout without the base would select nothing and pass: fail instead.
	try {
		execFileSync('git', ['rev-parse', '--verify', '--quiet', `${base}^{commit}`], { stdio: 'ignore' });
	} catch {
		console.error(`flow-select: the base ${base} is not in this checkout (fetch it first)`);
		process.exit(1);
	}
	const listed = execFileSync(
		'node_modules/.bin/playwright',
		['test', '--project=flow', `--only-changed=${base}`, '--list', '--pass-with-no-tests'],
		{ encoding: 'utf8', maxBuffer: 64 << 20 }
	);
	// Run from core/: `--relative` gives the paths `routeReach` reads.
	const changed = execFileSync('git', ['diff', '--name-only', '--relative', base, 'HEAD'], { encoding: 'utf8' })
		.split('\n')
		.filter(Boolean);
	const extra = routeReach(changed, '.');
	const { files, shards } = selectFlow(listed, { lessFuzz: flags.includes('--less-fuzz'), extra });
	console.log(files.length ? files.join('\n') : 'flow-select: no flow spec reaches this change');
	if (process.env.GITHUB_OUTPUT)
		appendFileSync(process.env.GITHUB_OUTPUT, `files=${files.join(' ')}\nshards=${JSON.stringify(shards)}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
