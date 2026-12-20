// #5765: the flow specs a pull request reaches, for ci.yml's core-flow. Playwright's `--only-changed` picks the spec
// files the PR changes and those whose imports reach a changed file (world/ helpers, fixtures, $lib copy and
// contracts). core-fuzz's 5 files are left out when core-fuzz runs on the same head. The nightly still runs them all.
// In CI: `node scripts/flow-select.mjs <base> [--less-fuzz]`, with GITHUB_OUTPUT; it writes `files` and `shards`.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SPECS = 'tests/playwright/specs/';
/** What core-fuzz runs by name (ci.yml). */
const FUZZ_FILES = ['fuzz', 'harness', '01-join', '02-discover', '03-search'].map((f) => `${SPECS}flow/${f}.spec.ts`);

/** The spec files a `--list` run names, less core-fuzz's when it runs too, and the shards to split them over. */
export function selectFlow(listed, { lessFuzz = false } = {}) {
	const named = new Set([...listed.matchAll(/\bflow\/[\w.-]+\.spec\.ts\b/g)].map(([f]) => SPECS + f));
	const files = [...named].filter((f) => !(lessFuzz && FUZZ_FILES.includes(f))).sort();
	// One file is one shard: a second would split a handful of tests for another job's setup.
	const shards = files.length === 0 ? [] : files.length === 1 ? [1] : [1, 2];
	return { files, shards };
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
	const { files, shards } = selectFlow(listed, { lessFuzz: flags.includes('--less-fuzz') });
	console.log(files.length ? files.join('\n') : 'flow-select: no flow spec reaches this change');
	if (process.env.GITHUB_OUTPUT)
		appendFileSync(process.env.GITHUB_OUTPUT, `files=${files.join(' ')}\nshards=${JSON.stringify(shards)}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
