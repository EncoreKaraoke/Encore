#!/usr/bin/env bun
// QA-17 (05 §4.6): per surface, how many of the 107 P0 + P1 screens in docs/screens.md have a passing parity test and
// a passing behaviour path, read from Playwright JSON reports, and which ones are missing, by ID. A-25 TV extras is
// an owner-added screen outside the 107, so it is its own row, behaviour path only.
//
//   bun scripts/screen-coverage.mjs <report.json>...
//     Reports from `PLAYWRIGHT_JSON_OUTPUT_NAME=<file> bun x playwright test --project=parity --project=flow` (the
//     config adds the JSON reporter when that is set). A screen's parity passes when the app side of one of its pairs
//     (the `parity-pair` annotation) passed and no side of any failed; its behaviour path passes when a test that
//     asserted it (`expectScreen`, the `flow-screen` annotation) passed and none failed. A flaky result fails the
//     screen; a skipped one counts for nothing.
//   bun scripts/screen-coverage.mjs --screens <EncoreUI-Assets checkout>
//     Rewrites tests/parity/screens.json from that checkout's docs/screens.md (check out handoff-ids.json's commit).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SCREENS_JSON = join(import.meta.dirname, '../tests/parity/screens.json');
const EXTRAS = [{ id: 'A-25', name: 'TV extras' }];
const PAIR = 'parity-pair';
const FLOW_SCREEN = 'flow-screen';

/** docs/screens.md → each `## Surface (N)` section's screen rows, with their priority (the last cell). */
export function parseScreens(md) {
	const surfaces = [];
	let current = null;
	for (const line of md.split('\n')) {
		const head = /^## (.+?) \((\d+)\)$/.exec(line);
		if (head) surfaces.push((current = { name: head[1], screens: [] }));
		else if (line.startsWith('## ')) current = null;
		const row = /^\| ([A-Z]-\d+) \|/.exec(line);
		if (!row || !current) continue;
		const priority = line
			.replace(/\|\s*$/, '')
			.split('|')
			.at(-1)
			.trim();
		if (/^P[012]$/.test(priority)) current.screens.push({ id: row[1], priority });
	}
	return surfaces;
}

/** Every test in a Playwright JSON report: its screens by annotation type, and whether it passed or failed. */
function* testsOf(suite) {
	for (const spec of suite.specs ?? [])
		for (const t of spec.tests ?? []) {
			const notes = [...(t.annotations ?? []), ...(t.results ?? []).flatMap((r) => r.annotations ?? [])];
			const ids = (type) =>
				notes
					.filter((a) => a.type === type)
					.map((a) => (type === PAIR ? JSON.parse(a.description).screen : a.description));
			// pairs.spec.ts runs each pair as `proto …` then `app …`: only the app side compares the new screen.
			yield { parity: ids(PAIR), flow: ids(FLOW_SCREEN), status: t.status, app: /^app /.test(spec.title) };
		}
	for (const child of suite.suites ?? []) yield* testsOf(child);
}

/** Screen ID → 'passed' | 'failed', per kind, over every report. A failure anywhere wins. */
export function outcomes(reports) {
	const out = { parity: new Map(), flow: new Map() };
	for (const report of reports)
		for (const suite of report.suites ?? [])
			for (const t of testsOf(suite))
				for (const kind of ['parity', 'flow'])
					for (const id of t[kind]) {
						const counts = kind === 'flow' || t.app;
						if (t.status === 'expected' && counts && !out[kind].has(id)) out[kind].set(id, 'passed');
						else if (t.status === 'unexpected' || t.status === 'flaky') out[kind].set(id, 'failed');
					}
	return out;
}

export function report(surfaces, results, commit) {
	const passed = (kind, id) => results[kind].get(id) === 'passed';
	const rows = surfaces.map((s) => {
		const ids = s.screens.filter((x) => x.priority !== 'P2').map((x) => x.id);
		return {
			name: s.name,
			ids,
			noParity: ids.filter((id) => !passed('parity', id)),
			noFlow: ids.filter((id) => !passed('flow', id))
		};
	});
	const total = rows.reduce((n, r) => n + r.ids.length, 0);
	const pad = (v, w) => String(v).padStart(w);
	const width = Math.max(...rows.map((r) => r.name.length), 'Total'.length);
	const line = (name, n, p, b) => `${name.padEnd(width)}  ${pad(n, 7)}  ${pad(p, 6)}  ${pad(b, 9)}`;
	const out = [
		`Screen coverage (QA-17): ${total} P0 + P1 screens, docs/screens.md at ${commit}`,
		'',
		line('Surface', 'Screens', 'Parity', 'Behaviour')
	];
	for (const r of rows)
		out.push(line(r.name, r.ids.length, r.ids.length - r.noParity.length, r.ids.length - r.noFlow.length));
	const sum = (k) => rows.reduce((n, r) => n + r.ids.length - r[k].length, 0);
	out.push(line('Total', total, sum('noParity'), sum('noFlow')), '');
	for (const r of rows) {
		if (!r.noParity.length && !r.noFlow.length) continue;
		out.push(`${r.name}:`);
		if (r.noParity.length) out.push(`  no passing parity: ${r.noParity.join(' ')}`);
		if (r.noFlow.length) out.push(`  no passing behaviour: ${r.noFlow.join(' ')}`);
	}
	out.push('', 'Extras (not one of the 107; behaviour path only):');
	for (const x of EXTRAS) out.push(`  ${x.id} ${x.name}: behaviour ${passed('flow', x.id) ? 'passing' : 'missing'}`);
	return out.join('\n');
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	if (args[0] === '--screens') {
		const md = readFileSync(join(args[1], 'docs/screens.md'), 'utf8');
		// The handoff the rest of tests/parity is pinned to: regenerate from a checkout of that commit.
		const handoff = JSON.parse(readFileSync(join(import.meta.dirname, '../tests/parity/handoff-ids.json'), 'utf8'));
		const commit = handoff.source.commit.slice(0, 7);
		writeFileSync(SCREENS_JSON, `${JSON.stringify({ commit, surfaces: parseScreens(md) }, null, '\t')}\n`);
	} else {
		if (!args.length) {
			console.error('usage: bun scripts/screen-coverage.mjs <playwright-report.json>...');
			process.exit(2);
		}
		const { commit, surfaces } = JSON.parse(readFileSync(SCREENS_JSON, 'utf8'));
		const reports = args.map((f) => JSON.parse(readFileSync(f, 'utf8')));
		console.log(report(surfaces, outcomes(reports), commit));
	}
}
