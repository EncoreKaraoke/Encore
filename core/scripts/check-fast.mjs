// check:fast — the pre-push check (docs/CONTRIBUTING.md#before-you-push). Run from core/:
//   bun run check:fast [--base <ref>]   compares against the merge base with <ref>, default origin/main
// Prettier and ESLint on the changed files, the unit tests that name a changed file, then the full typecheck.
// Stops at the first failing step. CI still runs every gate in full.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = join(dirname(fileURLToPath(import.meta.url)), '..');

const gitIn = (cwd, ...args) => {
	const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
	if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr.trim()}`);
	return r.stdout.split('\n').filter(Boolean);
};

const CODE = /\.(svelte\.ts|ts|mjs|svelte)$/;
const LINTED = (f) => f === 'server.ts' || (/^(src|tests)\//.test(f) && /\.(ts|mjs|svelte)$/.test(f));
const FORMATTED = (f) =>
	/^src\/.*\.(ts|svelte|mjs)$/.test(f) || /^tests\/.*\.(ts|svelte)$/.test(f) || /^[^/]+\.(json|md)$/.test(f);
const UNIT_TEST = (f) => /^tests\/unit\/.*\.test\.ts$/.test(f);

/** Changed paths relative to core/ (outside core/ they start with `../`): committed, staged and unstaged tracked
 *  files, plus untracked unignored ones under core/ and worker/ only, so a checkout's scratch never selects tests. */
export function changedFiles(base, core = CORE) {
	const git = (...args) => gitIn(core, ...args);
	const root = git('rev-parse', '--show-toplevel')[0];
	const mergeBase = git('merge-base', base, 'HEAD')[0];
	const paths = [
		...git('diff', '--name-only', '--diff-filter=d', mergeBase),
		...git('ls-files', '--others', '--exclude-standard', '--full-name', '--', join(root, 'core'), join(root, 'worker'))
	];
	// git prints the real path; a checkout reached through a symlink would otherwise read as `../../..`.
	return [...new Set(paths.map((p) => relative(realpathSync(core), join(root, p))))].sort();
}

/** Strings a unit test that exercises `file` would contain: its import path, or for non-code its file name. */
export function searchKeys(file) {
	if (!CODE.test(file)) return [basename(file)];
	if (!file.includes('/')) return [file];
	return [file.replace(/^(src|tests)\//, '').replace(CODE, '')];
}

/** The unit tests to run for `changed`: changed tests themselves, and every test whose source names a key. */
export function relatedTests(changed, tests) {
	const keys = changed.filter((f) => !UNIT_TEST(f)).flatMap(searchKeys);
	const picked = new Set(changed.filter((f) => UNIT_TEST(f) && tests.has(f)));
	for (const [path, text] of tests) if (keys.some((k) => text.includes(k))) picked.add(path);
	return [...picked].sort();
}

function unitTests(dir = 'tests/unit', out = new Map()) {
	for (const e of readdirSync(join(CORE, dir), { withFileTypes: true })) {
		const p = `${dir}/${e.name}`;
		if (e.isDirectory()) unitTests(p, out);
		else if (UNIT_TEST(p)) out.set(p, readFileSync(join(CORE, p), 'utf8'));
	}
	return out;
}

function step(name, files, cmd) {
	if (files && files.length === 0) {
		console.log(`\n== ${name}: nothing changed, skipped`);
		return 0;
	}
	console.log(`\n== ${name}${files ? ` (${files.length} files)` : ''}`);
	const t = performance.now();
	const r = spawnSync(cmd[0], [...cmd.slice(1), ...(files ?? [])], { cwd: CORE, stdio: 'inherit' });
	const secs = ((performance.now() - t) / 1000).toFixed(1);
	console.log(`== ${name}: ${r.status === 0 ? 'ok' : 'FAILED'} in ${secs}s`);
	return r.status ?? 1;
}

if (import.meta.main ?? process.argv[1] === fileURLToPath(import.meta.url)) {
	const i = process.argv.indexOf('--base');
	const base = i > 0 ? process.argv[i + 1] : 'origin/main';
	const changed = changedFiles(base);
	const inCore = changed.filter((f) => !f.startsWith('../'));
	const tests = relatedTests(changed, unitTests());
	console.log(`check:fast against ${base}: ${changed.length} changed files, ${tests.length} related unit tests`);
	for (const t of tests) console.log(`  ${t}`);
	const bun = process.execPath;
	const linted = inCore.filter(LINTED);
	// Separate runs, like `bun run lint`: mixing .svelte and .ts in one run rebuilds the type program per file.
	const cacheFlags = ['--cache', '--cache-strategy', 'content'];
	const eslint = (cache) => [bun, 'x', 'eslint', '--no-warn-ignored', ...cacheFlags, '--cache-location', cache];
	const steps = [
		['prettier', inCore.filter(FORMATTED), [bun, 'x', 'prettier', '--check']],
		['eslint ts', linted.filter((f) => !f.endsWith('.svelte')), eslint('.eslintcache')],
		['eslint svelte', linted.filter((f) => f.endsWith('.svelte')), eslint('.eslintcache-svelte')],
		['unit', tests.map((t) => `./${t}`), [bun, 'test']],
		['typecheck', null, [bun, 'run', 'typecheck']]
	];
	const worker = changed.filter((f) => f.startsWith('../worker/')).length;
	const workerNote = `worker NOT checked: ${worker} changed file(s) under worker/; run its gates in worker/ (README Dev notes).`;
	if (worker) console.log(workerNote);
	for (const [name, files, cmd] of steps) if (step(name, files, cmd) !== 0) process.exit(1);
	console.log(worker ? `\ncheck:fast: core green; ${workerNote}` : '\ncheck:fast: all green. CI runs the full gates.');
}
