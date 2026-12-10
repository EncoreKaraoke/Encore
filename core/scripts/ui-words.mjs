#!/usr/bin/env bun
// `bun run ui:words` (#5410): the visible words on each live phone and TV screen, and their median, as JSON. Information
// only: no count fails it. Each screen's first state is loaded on the parity harness's app side (pairs.spec.ts with
// ENCORE_UI_WORDS=1), phones at 320 x 640 and TVs at the app's TV viewport. Needs an ENCORE_FIXTURES=1 build.
//
//   bun run ui:words [-- <playwright args>]     run it and print the JSON (Playwright's own output goes to stderr)
//   bun scripts/ui-words.mjs --report <file>    summarize a report already written
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ANNOTATION = 'ui-words';

/** Every measured row in a Playwright JSON report, and the app sides that failed before they were measured. */
export function collect(report) {
	const rows = [];
	const failed = [];
	const walk = (suite) => {
		for (const spec of suite.specs ?? [])
			for (const t of spec.tests ?? []) {
				const notes = [...(t.annotations ?? []), ...(t.results ?? []).flatMap((r) => r.annotations ?? [])];
				const row = notes.find((a) => a.type === ANNOTATION);
				if (row) rows.push(JSON.parse(row.description));
				else if (t.status === 'unexpected' || t.status === 'flaky') failed.push(spec.title);
			}
		for (const child of suite.suites ?? []) walk(child);
	};
	for (const suite of report.suites ?? []) walk(suite);
	return { rows, failed };
}

export function median(values) {
	if (!values.length) return null;
	const s = [...values].sort((a, b) => a - b);
	const mid = s.length >> 1;
	return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function summarize({ rows, failed }) {
	const screens = [...rows].sort((a, b) => a.screen.localeCompare(b.screen));
	const of = (surface) => screens.filter((r) => r.surface === surface).map((r) => r.words);
	return {
		median: median(screens.map((r) => r.words)),
		phoneMedian: median(of('phone')),
		tvMedian: median(of('tv')),
		count: screens.length,
		// Counted, but the count still moved after 9 s: read these screens' numbers with care.
		unsettled: screens.filter((r) => r.settled === false).map((r) => r.screen),
		screens,
		failed
	};
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	let file = args[0] === '--report' ? args[1] : null;
	const dir = file ? null : mkdtempSync(join(tmpdir(), 'encore-ui-words-'));
	if (dir) {
		file = join(dir, 'report.json');
		const env = { ...process.env, ENCORE_UI_WORDS: '1', PLAYWRIGHT_JSON_OUTPUT_NAME: file };
		const cmd = ['x', 'playwright', 'test', '--project=parity', 'pairs.spec.ts', '--grep', '@ui-words', ...args];
		spawnSync('bun', cmd, { env, stdio: ['ignore', 2, 2], cwd: join(import.meta.dirname, '..') });
	}
	let out = null;
	try {
		if (existsSync(file)) out = summarize(collect(JSON.parse(readFileSync(file, 'utf8'))));
	} finally {
		if (dir) rmSync(dir, { recursive: true, force: true });
	}
	if (!out) {
		console.error('ui:words: Playwright wrote no report (did it start? a --reporter argument replaces the JSON one)');
		process.exit(2);
	}
	console.log(JSON.stringify(out, null, '\t'));
	if (!out.count) {
		console.error('ui:words: no screen was measured (is the build an ENCORE_FIXTURES=1 one?)');
		process.exit(2);
	}
}
