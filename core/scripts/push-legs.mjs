// #5393: which Playwright legs a push to main still runs. Each squash commit in the push is one PR. A leg runs when
// any of those PRs' heads did not pass it: its PR trigger missed (a server-only change, `ci.yml` alone for
// core-component, `ws/tv.ts` for all but core-tv), so nothing has run it on that change yet. A batched push (the
// queue merges up to 5 PRs at once) is judged PR by PR, not by its union. Anything it cannot read runs the leg.
// In CI: `node scripts/push-legs.mjs <before> <after>`, with GITHUB_TOKEN, GITHUB_REPOSITORY and GITHUB_OUTPUT.
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Each leg's check-run name, up to its shard number. */
const LEGS = { component: 'core-component (', tv: 'core-tv (', parity: 'core-parity (' };

/** The PR a squash commit's subject names, from its last `(#N)`. */
export const prOf = (message) => /\(#(\d+)\)\s*$/.exec(message.split('\n')[0] ?? '')?.[1] ?? null;

/** `heads`: per PR in the push, its head's check runs, or null when they could not be read. A leg runs unless every
 *  PR head passed every shard of it. */
export function legsToRun(heads) {
	const run = (prefix) =>
		heads.length === 0 ||
		heads.some((runs) => {
			const mine = (runs ?? []).filter((r) => r.name.startsWith(prefix));
			return mine.length === 0 || mine.some((r) => r.conclusion !== 'success');
		});
	return Object.fromEntries(Object.entries(LEGS).map(([leg, prefix]) => [leg, run(prefix)]));
}

async function api(path) {
	const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/${path}`, {
		headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' }
	});
	if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
	return res.json();
}

async function headRuns(message) {
	const pr = prOf(message);
	if (!pr) return null;
	try {
		const { head } = await api(`pulls/${pr}`);
		// shortcut: one page of 100 runs; a head carries about 50. Page on when a head can carry more.
		const { check_runs } = await api(`commits/${head.sha}/check-runs?per_page=100`);
		const runs = check_runs.map((r) => ({ name: r.name, conclusion: r.conclusion }));
		console.log(`#${pr} ${head.sha.slice(0, 9)}: ${JSON.stringify(legsToRun([runs]))}`);
		return runs;
	} catch (e) {
		console.log(`#${pr}: ${e.message}, so it runs every leg`);
		return null;
	}
}

async function main([before, after]) {
	let heads = [];
	try {
		const { commits } = await api(`compare/${before}...${after}`);
		heads = await Promise.all(commits.map((c) => headRuns(c.commit.message)));
	} catch (e) {
		console.log(`${before}...${after}: ${e.message}, so it runs every leg`);
	}
	const legs = legsToRun(heads);
	console.log(`push runs: ${JSON.stringify(legs)}`);
	for (const [leg, on] of Object.entries(legs)) appendFileSync(process.env.GITHUB_OUTPUT, `${leg}=${on}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
