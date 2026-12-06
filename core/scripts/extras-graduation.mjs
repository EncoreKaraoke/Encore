#!/usr/bin/env bun
// ENC-TVX-004 (TV-67, PH-06): a TV extra graduates (its `TvExtraDef.default` turns on) only in a PR that changes
// nothing else, and only when its trace (`specs/tv-perf/extras/<key>.perf.ts`) passed at every CPU rate on each of the
// last 3 nightly runs on main that kept a `tv-perf` artifact. It loads the head catalogue, and the extras that are on
// must be exactly the rows that say `default: true`. Exit 0 when nothing graduates or every graduate is
// green, 1 naming the extra, the run and the metric otherwise, 2 when it can't read what it needs.
//
//   bun scripts/extras-graduation.mjs --base <sha>    in CI: the base's catalogue and the PR's files from git, the
//                                                     nightly reports from the Actions API (GITHUB_TOKEN)
//   --base-src <file> [--head-src <file>] --changed <a,b> --reports <dir>
//                                                     the same from files, for the tests (reports newest first by name)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CATALOGUE = 'core/src/lib/server/tv-extras.ts';
const RATES = ['6×', '4×'];
const RUNS = 3;

const arg = (name) => {
	const i = process.argv.indexOf(name);
	return i > 0 ? process.argv[i + 1] : undefined;
};
const fail = (code, msg) => {
	console.error(`extras-graduation: ${msg}`);
	process.exit(code);
};

/** The keys whose own catalogue row says `default: true`, from the source text. */
function flagged(src) {
	const block = /export const TV_EXTRA_DEFS[^=]*=\s*\[([\s\S]*?)\n\];/.exec(src)?.[1];
	if (!block) fail(2, 'no TV_EXTRA_DEFS array in the catalogue');
	const rows = block.split(/\bdef\(/).slice(1);
	return new Set(rows.filter((row) => /\bdefault:\s*true\b/.test(row)).map((row) => /^\s*'([a-z-]+)'/.exec(row)?.[1]));
}

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
const base = arg('--base');
const root = join(import.meta.dirname, '../..');
const headPath = arg('--head-src') ?? join(root, CATALOGUE);
const headSrc = readFileSync(headPath, 'utf8');
const baseSrc = arg('--base-src') ? readFileSync(arg('--base-src'), 'utf8') : base ? git('show', `${base}:${CATALOGUE}`) : null;
if (baseSrc === null) fail(2, 'needs --base <sha> or --base-src <file>');

// What the head catalogue actually turns on, loaded, so a default changed anywhere else (the row helper's own, a
// spread) can't pass as "nothing graduates": it must be exactly the rows that say so.
let loaded;
try {
	loaded = (await import(headPath)).TV_EXTRA_DEFS;
} catch (e) {
	fail(2, `can't load the catalogue ${headPath}: ${e.message}`);
}
if (!Array.isArray(loaded)) fail(2, `${headPath} exports no TV_EXTRA_DEFS`);
const on = new Set(loaded.filter((d) => d.default !== false).map((d) => d.key));
const rows = flagged(headSrc);
const fails = [];
for (const key of on)
	if (!rows.has(key)) fails.push(`${key} is on by default, but its own row doesn't say \`default: true\``);
for (const key of rows) if (!on.has(key)) fails.push(`${key}'s row says \`default: true\`, but it loads off`);

const before = flagged(baseSrc);
const graduates = [...rows].filter((key) => on.has(key) && !before.has(key));
if (!graduates.length && !fails.length) {
	console.log('extras-graduation: no extra turns on by default in this change: pass');
	process.exit(0);
}

const changed = (arg('--changed')?.split(',') ?? git('diff', '--name-only', `${base}...HEAD`).split('\n')).filter(Boolean);
const others = changed.filter((f) => f !== CATALOGUE);
if (graduates.length && others.length)
	fails.push(`a graduation changes ${CATALOGUE} and nothing else; this one also changes ${others.join(', ')}`);

/** The last RUNS nightly reports, newest first, each `{ run, report }`. */
async function reports() {
	const dir = arg('--reports');
	if (dir)
		return readdirSync(dir)
			.filter((f) => f.endsWith('.json'))
			.sort()
			.reverse()
			.slice(0, RUNS)
			.map((f) => ({ run: f.replace(/\.json$/, ''), report: JSON.parse(readFileSync(join(dir, f), 'utf8')) }));
	const repo = process.env.GITHUB_REPOSITORY;
	const token = process.env.GITHUB_TOKEN;
	if (!repo || !token) fail(2, 'needs GITHUB_REPOSITORY and GITHUB_TOKEN (actions: read) to read the nightly runs');
	const api = async (path) => {
		const r = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
			headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' }
		});
		if (!r.ok) fail(2, `GET ${path}: ${r.status}`);
		return r;
	};
	const { workflow_runs: runs } = await (
		await api('actions/workflows/nightly.yml/runs?branch=main&status=completed&per_page=30')
	).json();
	const out = [];
	const tmp = mkdtempSync(join(tmpdir(), 'extras-graduation-'));
	for (const run of runs) {
		if (out.length === RUNS) break;
		const { artifacts } = await (await api(`actions/runs/${run.id}/artifacts?name=tv-perf`)).json();
		const art = artifacts.find((a) => !a.expired);
		if (!art) continue;
		const zip = join(tmp, `${run.id}.zip`);
		writeFileSync(zip, Buffer.from(await (await api(`actions/artifacts/${art.id}/zip`)).arrayBuffer()));
		const json = execFileSync('unzip', ['-p', zip, 'tv-perf.json'], { encoding: 'utf8', maxBuffer: 1 << 28 });
		out.push({ run: `nightly run ${run.id} (${run.head_sha.slice(0, 8)})`, report: JSON.parse(json) });
	}
	return out;
}

/** Every spec in a Playwright JSON report, with its file. */
function* specs(suites, file = '') {
	for (const s of suites ?? []) {
		const f = s.file ?? file;
		for (const spec of s.specs ?? []) yield { ...spec, file: spec.file ?? f };
		yield* specs(s.suites, f);
	}
}

/** The budget lines the TV helpers fail with (`fps: median …`), else the error's first line. */
function metrics(spec) {
	const text = spec.tests
		.flatMap((t) => t.results.flatMap((r) => [r.error?.message, ...(r.errors ?? []).map((e) => e.message)]))
		.filter(Boolean)
		.join('\n');
	const lines = [...text.matchAll(/"((?:fps|frames|long task|layout in rAF|layers|DOM|animations)[^"]*)"/g)].map(
		(m) => m[1]
	);
	return lines.length ? [...new Set(lines)].join('; ') : (text.split('\n')[0] || spec.tests[0]?.status || 'not passed');
}

// The nightly traces are off with the other screen budgets until the switch and old-code deletion (#3143);
// `ENCORE_BUDGETS=1` requires them again. The one-file and default-row checks above always run.
const BUDGETS_ON = process.env.ENCORE_BUDGETS === '1';
const nightly = graduates.length && BUDGETS_ON ? await reports() : [];
if (graduates.length && BUDGETS_ON && nightly.length < RUNS)
	fails.push(`only ${nightly.length} nightly run(s) on main kept a tv-perf report; graduation needs the last ${RUNS}`);
for (const key of graduates)
	for (const { run, report } of nightly) {
		const mine = [...specs(report.suites)].filter((s) => s.file.endsWith(`extras/${key}.perf.ts`));
		if (!mine.length) {
			fails.push(`${key}: ${run} has no ${key}.perf.ts trace`);
			continue;
		}
		for (const rate of RATES)
			if (!mine.some((s) => s.title.includes(`${rate} CPU`)))
				fails.push(`${key}: ${run} has no trace at ${rate} CPU`);
		for (const s of mine.filter((s) => !s.ok)) fails.push(`${key}: ${run}: ${s.title}: ${metrics(s)}`);
	}

if (fails.length) {
	for (const f of fails) console.error(`extras-graduation: FAIL ${f}`);
	process.exit(1);
}
console.log(
	BUDGETS_ON
		? `extras-graduation: ${graduates.join(', ')} green on the last ${RUNS} nightly runs: pass`
		: `extras-graduation: ${graduates.join(', ')} changes nothing else; nightly traces not required (#3143): pass`
);
