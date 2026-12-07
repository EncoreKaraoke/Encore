#!/usr/bin/env node
// ENC-QA-036 (05 §4.9): which Playwright projects failed in a nightly run, read from its JSON reports, so the nightly
// opens one issue per failing project rather than one per test or one for the whole night.
//
//   node scripts/nightly-failures.mjs <out-dir> <report.json>...
//     Writes <out-dir>/<project>.md, the issue body's list of that project's failures, for every project with a test
//     whose status is `unexpected` (a failure; the nightly runs with --retries=0, so nothing is forgiven as flaky), and
//     prints each project's name on its own line. A report that is missing or unreadable (its step never ran) is
//     skipped: the workflow opens its own issue when the run failed and no project did.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** At most this many failures are listed per issue; the rest are counted. */
const LISTED = 30;

/** Every failing test in a JSON report's suite tree: its project, `file:line` and title. */
function* failuresOf(suite) {
	for (const spec of suite.specs ?? [])
		for (const t of spec.tests ?? [])
			if (t.status === 'unexpected')
				yield { project: t.projectName || 'unnamed', where: `${spec.file}:${spec.line}`, title: spec.title };
	for (const child of suite.suites ?? []) yield* failuresOf(child);
}

const [outDir, ...files] = process.argv.slice(2);
if (!outDir) {
	console.error('usage: nightly-failures.mjs <out-dir> <report.json>...');
	process.exit(2);
}

/** Project name → its failures, over every report, in report order. */
const failing = new Map();
for (const file of files) {
	if (!existsSync(file)) continue;
	let report;
	try {
		report = JSON.parse(readFileSync(file, 'utf8'));
	} catch {
		console.error(`skipped ${file}: not a JSON report`);
		continue;
	}
	for (const suite of report.suites ?? [])
		for (const f of failuresOf(suite)) {
			if (!failing.has(f.project)) failing.set(f.project, []);
			failing.get(f.project).push(f);
		}
}

mkdirSync(outDir, { recursive: true });
for (const [project, failures] of failing) {
	const lines = failures.slice(0, LISTED).map((f) => `- \`${f.where}\` ${f.title}`);
	if (failures.length > LISTED) lines.push(`- and ${failures.length - LISTED} more`);
	writeFileSync(join(outDir, `${project}.md`), `${failures.length} failed:\n\n${lines.join('\n')}\n`);
	console.log(project);
}
