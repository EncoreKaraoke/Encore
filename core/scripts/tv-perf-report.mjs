#!/usr/bin/env bun
// The tv-perf job's verdict and report (ENC-TVP-012, ENC-TVP-013), after `bun run tv:perf`. Reads its Playwright JSON
// report (`tv-perf.json`) and prints each over-budget line with its leg and metric; exit 1 when any trace failed, 2 when
// there is no report. `--html` writes a self-contained `tv-perf-report.html` and `--comment` the PR comment's body, both
// with the delta against `--base` (a main `tv-perf.json`) or, with `--base-nightly`, the last nightly run on main whose
// tv-perf job passed (GITHUB_REPOSITORY, GITHUB_TOKEN with actions: read); `--base-artifact tv-perf-record` takes the
// nightly record's own job and artifact instead (#4251). `--bundle` adds tv-bundle.mjs's `--json`.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (name) => {
	const i = process.argv.indexOf(name);
	return i > 0 ? process.argv[i + 1] : undefined;
};
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const budgets = read(arg('--budgets') ?? join(import.meta.dirname, '../tv-budgets.json'));
const MARKER = '<!-- tv-perf-report -->';
const METRICS = 'tv-perf metrics';
/** The helpers' self-tests seed failing pages on purpose; their numbers aren't the TV's. */
const SELF_TEST = /(harness|seeded)\.perf\.ts$/;

/** A budget line (the helpers' messages, world/tv.ts) → its leg and metric. */
const LINES = [
	[/^fps: median/, 'perf', 'median fps'],
	[/^fps: p5/, 'perf', 'p5 fps'],
	[/^frames: \d+ gaps/, 'perf', 'frames over the gap budget'],
	[/^frames: p95/, 'perf', 'p95 frame time'],
	[/^long task/, 'perf', 'long tasks'],
	[/^layout in rAF/, 'perf', 'layout in rAF'],
	[/^layout shift/, 'perf', 'layout shift'],
	[/^DOM:/, 'perf', 'DOM nodes'],
	[/^layers:/, 'perf', 'promoted layers'],
	[/^animations:/, 'perf', 'animations'],
	[/^frame guard:/, 'perf', 'extra turned off by the frame guard'],
	[/^paint outside/, 'damage', 'paint outside the exempt boxes'],
	[/^exempt box/, 'damage', 'exempt box paint rate'],
	[/^(layout|style recalc) between lines/, 'damage', 'recalc between lines'],
	[/^overdraw/, 'overdraw', 'overdraw'],
	[/^(js )?heap/i, 'memory', 'JS heap'],
	[/^page( memory)?\b/i, 'memory', 'page memory'],
	[/^grew:/, 'memory', 'song 3 over song 1'],
	[/^first lyric/i, 'latency', 'first lyric'],
	[/^(d-pad|focus)/i, 'latency', 'D-pad to focus']
];

function* specs(suites, file = '') {
	for (const s of suites ?? []) {
		const f = s.file ?? file;
		for (const spec of s.specs ?? []) yield { ...spec, file: spec.file ?? f };
		yield* specs(s.suites, f);
	}
}

/** What a report says: the traces' numbers, and every failure as `{ leg, metric, line, where }`. */
function readReport(report) {
	const traces = [];
	const fails = [];
	for (const spec of specs(report.suites)) {
		if (SELF_TEST.test(spec.file)) {
			if (!spec.ok) fails.push({ leg: 'harness', metric: 'self-test', line: spec.title, where: spec.file });
			continue;
		}
		for (const t of spec.tests ?? []) {
			const notes = [...(t.annotations ?? []), ...(t.results ?? []).flatMap((r) => r.annotations ?? [])];
			// Playwright lists a test's annotations on the test and again on its result: each trace once.
			const seen = new Set();
			for (const a of notes) {
				if (a.type !== METRICS || seen.has(a.description)) continue;
				seen.add(a.description);
				traces.push({ file: spec.file, title: spec.title, ...JSON.parse(a.description) });
			}
		}
		if (spec.ok) continue;
		const text = spec.tests
			.flatMap((t) => (t.results ?? []).flatMap((r) => [r.error?.message, ...(r.errors ?? []).map((e) => e.message)]))
			.filter(Boolean)
			.join('\n');
		const lines = [
			...new Set(
				text
					.split('\n')
					.map((l) => l.replace(/^[\s+\-"]+|[",]+$/g, '').replace(/\u001b\[[0-9;]*m/g, ''))
					.filter((l) => LINES.some(([re]) => re.test(l)))
			)
		];
		if (!lines.length)
			fails.push({
				leg: 'tv-perf',
				metric: 'test failed',
				line: text.split('\n')[0] || 'not passed',
				where: spec.title
			});
		for (const line of lines) {
			const [, leg, metric] = LINES.find(([re]) => re.test(line));
			fails.push({ leg, metric, line, where: spec.title });
		}
	}
	return { traces, fails };
}

const key = (t) => `${t.file}|${t.leg}|${t.state}|${t.rate}`;
/** The numbers compared against main, and which way is worse. */
const COMPARED = {
	perf: { medianFps: -1, p5Fps: -1, p95GapMs: 1, worstGapMs: 1, gapsOver: 1, longTasks: 1 },
	damage: { paintsOutside: 1, peakPx2: 1 },
	memory: { song3HeapMb: 1, pageMb: 1 },
	latency: { firstLyricMs: 1, worstFocusMs: 1 },
	extra: { heapAddedMb: 1 }
};
const flat = (t) =>
	t.leg === 'damage'
		? { ...t, peakPx2: t.frames?.[0]?.px2 ?? 0 }
		: t.leg === 'memory'
			? { ...t, song3HeapMb: t.heapMb?.at(-1) }
			: t.leg === 'latency' && t.focusMs?.length
				? { ...t, worstFocusMs: Math.max(...t.focusMs) }
				: t;

/** Each trace's numbers with `{ metric: [now, delta, worse] }` against the base's same trace, when it has one. */
function deltas(traces, baseTraces) {
	const base = new Map((baseTraces ?? []).map((t) => [key(t), flat(t)]));
	return traces.map((t) => {
		const now = flat(t);
		const was = base.get(key(t));
		const d = {};
		for (const [m, worse] of Object.entries(COMPARED[t.leg] ?? {})) {
			if (typeof now[m] !== 'number') continue;
			const delta = was && typeof was[m] === 'number' ? +(now[m] - was[m]).toFixed(1) : null;
			d[m] = [now[m], delta, delta !== null && delta * worse > 0];
		}
		return { trace: t, d };
	});
}

const esc = (s) =>
	String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const signed = (n) => (n === null ? 'new' : n === 0 ? '±0' : n > 0 ? `+${n}` : String(n));
const where = (t) => `${t.state} at ${t.rate}×`;
/** A memory trace's song 1 → song 3 counts, as `rows 4 → 4, nodes 310 → 318`. */
const grew = (a = {}, b = {}) =>
	Object.keys(a)
		.map((k) => `${k} ${a[k]} → ${b[k] ?? '?'}`)
		.join(', ');

/** The one-line summary the PR comment leads with. */
function summary({ traces, fails }, baseNote) {
	const n = traces.length;
	if (!fails.length) return `tv-perf: pass, ${n} trace(s) within budget; ${baseNote}.`;
	const legs = [...new Set(fails.map((f) => `${f.leg} · ${f.metric}`))];
	return `tv-perf: FAIL, ${fails.length} over budget (${legs.join(', ')}); ${baseNote}.`;
}

function comment(read, rows, baseNote, runUrl) {
	const out = [MARKER, `**${summary(read, baseNote)}**`, ''];
	if (runUrl) out.push(`The full report (\`tv-perf-report.html\`) is in [the run's artifacts](${runUrl}).`, '');
	if (read.fails.length) {
		out.push('**Over budget**', '');
		for (const f of read.fails) out.push(`- ${f.leg} · ${f.metric}: ${f.line} (${f.where})`);
		out.push('');
	}
	const c = (d, m) => (d[m] ? `${d[m][0]} (${signed(d[m][1])}${d[m][2] ? ', worse' : ''})` : '–');
	// The memory and latency legs first (#4251's deltas, in the nightly record's run summary): a few rows, kept by the cap.
	const memory = rows.filter((r) => r.trace.leg === 'memory');
	if (memory.length)
		out.push(
			'| memory | JS heap per song, MB | song 3 heap MB | page MB |',
			'|---|---|---:|---:|',
			...memory.map(
				({ trace: t, d }) =>
					`| ${where(t)} | ${(t.heapMb ?? []).join(', ') || '–'} | ${c(d, 'song3HeapMb')} | ${c(d, 'pageMb')} |`
			),
			''
		);
	const latency = rows.filter((r) => r.trace.leg === 'latency');
	if (latency.length)
		out.push(
			'| latency | ms | first lyric / slowest press ms |',
			'|---|---|---:|',
			...latency.map(
				({ trace: t, d }) =>
					`| ${where(t)} | ${t.firstLyricMs ?? ((t.focusMs ?? []).join(', ') || '–')} | ${c(d, d.firstLyricMs ? 'firstLyricMs' : 'worstFocusMs')} |`
			),
			''
		);
	out.push(
		'| trace | median fps | p5 fps | worst gap ms | long tasks |',
		'|---|---:|---:|---:|---:|',
		...rows
			.filter((r) => r.trace.leg === 'perf')
			.map(
				({ trace: t, d }) =>
					`| ${t.file.split('/').pop()} ${where(t)} | ${c(d, 'medianFps')} | ${c(d, 'p5Fps')} | ${c(d, 'worstGapMs')} | ${c(d, 'longTasks')} |`
			),
		''
	);
	// GitHub refuses a comment over 65536 characters. Capped in bytes at a line end, as tv-perf-comment.yml caps it.
	const body = Buffer.from(out.join('\n'));
	if (body.length <= 60000) return body.toString();
	const cut = body.subarray(0, 60000);
	return cut.subarray(0, cut.lastIndexOf(10) + 1).toString();
}

const BUCKETS = ['≤ 17 ms', '≤ 25 ms', '≤ 34 ms', '≤ 50 ms', '> 50 ms'];
const SHADES = ['var(--ok)', 'var(--ok2)', 'var(--warn)', 'var(--warn2)', 'var(--bad)'];

/** The frame-time chart: one bar per trace, each frame-time bucket's share of the frames. */
function chart(perf) {
	const W = 640;
	const H = 18;
	const bars = perf.map((t, i) => {
		const counts = t.gapBuckets ?? [];
		const total = counts.reduce((a, b) => a + b, 0) || 1;
		let x = 220;
		const cells = counts.map((c, b) => {
			const w = ((W - 220) * c) / total;
			const r = `<rect x="${x.toFixed(1)}" y="${i * (H + 6)}" width="${w.toFixed(1)}" height="${H}" fill="${SHADES[b]}"><title>${esc(`${BUCKETS[b]}: ${c} frames`)}</title></rect>`;
			x += w;
			return r;
		});
		return `<text x="0" y="${i * (H + 6) + 13}">${esc(`${t.file.split('/').pop()} ${where(t)}`)}</text>${cells.join('')}`;
	});
	const legend = BUCKETS.map((b, i) => `<span class="key" style="background:${SHADES[i]}"></span>${esc(b)}`).join(' ');
	return `<svg role="img" aria-label="Frame times per trace" viewBox="0 0 ${W} ${perf.length * (H + 6)}" width="100%">${bars.join('')}</svg><p>${legend}</p>`;
}

function html(read, rows, baseNote, bundle) {
	const { fails } = read;
	const perfRows = rows.filter((r) => r.trace.leg === 'perf');
	const t04 = rows.filter((r) => r.trace.leg === 'damage' && /t04|T-04/i.test(`${r.trace.file} ${r.trace.title}`));
	const overdraw = rows.map((r) => r.trace).filter((t) => t.leg === 'overdraw');
	const memory = rows.filter((r) => r.trace.leg === 'memory');
	const latency = rows.filter((r) => r.trace.leg === 'latency');
	const extras = rows.filter((r) => r.trace.leg === 'extra');
	/** A number's change against the base, as `<small>+1.2 <b>worse</b></small>`; '' when it isn't compared. */
	const change = (d, m) => (d[m] ? ` <small>${esc(signed(d[m][1]))}${d[m][2] ? ' <b>worse</b>' : ''}</small>` : '');
	const cell = (d, m) => (d[m] ? `${esc(d[m][0])}${change(d, m)}` : '–');
	const p = budgets.perf;
	const pending = (leg) => (budgets[leg]?.pending ? `not measured yet (${esc(budgets[leg].pending)})` : '');
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>tv-perf report</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{--ok:#2e7d32;--ok2:#81c784;--warn:#f9a825;--warn2:#ef6c00;--bad:#c62828;color-scheme:light dark}
body{font:14px/1.45 system-ui,sans-serif;margin:24px;max-width:1000px}
table{border-collapse:collapse;width:100%;margin:8px 0 20px}th,td{border:1px solid #8884;padding:4px 8px;text-align:left}
td.n{text-align:right}.key{display:inline-block;width:12px;height:12px;margin:0 4px 0 12px;vertical-align:middle}
svg text{font:12px system-ui,sans-serif;fill:currentColor}small{opacity:.75}
</style></head><body>
<h1>tv-perf report</h1>
<p><strong>${esc(summary(read, baseNote))}</strong></p>
<h2>Over budget</h2>
${fails.length ? `<ol>${fails.map((f) => `<li><strong>FAIL ${esc(f.leg)} · ${esc(f.metric)}</strong>: ${esc(f.line)} <small>(${esc(f.where)})</small></li>`).join('')}</ol>` : '<p>Nothing is over budget.</p>'}
<h2>Frame timing against tv-budgets.json</h2>
<p>Budgets: median ≥ ${p.medianFps} fps, p5 ≥ ${p.p5Fps} fps, ${p.framesOverGap} frame gaps over ${p.frameGapMs} ms, ${p.longTasks} long tasks over ${p.longTaskMs} ms. Each number shows its change against main; <b>worse</b> marks a step the wrong way.</p>
<table><thead><tr><th>trace</th><th>median fps</th><th>p5 fps</th><th>p95 gap ms</th><th>worst gap ms</th><th>gaps over</th><th>long tasks</th></tr></thead><tbody>
${perfRows.map(({ trace: t, d }) => `<tr><td>${esc(`${t.file.split('/').pop()} ${where(t)}`)}</td>${['medianFps', 'p5Fps', 'p95GapMs', 'worstGapMs', 'gapsOver', 'longTasks'].map((m) => `<td class="n">${cell(d, m)}</td>`).join('')}</tr>`).join('\n')}
</tbody></table>
<h2>Frame-time chart</h2>
${perfRows.length ? chart(perfRows.map((r) => r.trace)) : '<p>No traces.</p>'}
<h2>T-04 damage per frame (largest first, by layer)</h2>
${
	t04.length
		? t04
				.map(
					({ trace: t, d }) =>
						`<h3>${esc(where(t))}: ${esc(t.paintsOutside)} paint(s) outside the exempt boxes, peak ${cell(d, 'peakPx2')} px²</h3><table><thead><tr><th>frame</th><th>px²</th><th>by layer</th></tr></thead><tbody>${(t.frames ?? []).map((f) => `<tr><td>${esc(f.frame)}</td><td class="n">${esc(f.px2)}</td><td>${f.layers.map((l) => `${esc(l.layer || '?')}: ${esc(l.px2)}`).join(', ')}</td></tr>`).join('')}</tbody></table>`
				)
				.join('\n')
		: '<p>No T-04 damage trace in this run.</p>'
}
<h2>Overdraw per screen</h2><p>Peak full-screen overdraw, budget ≤ ${budgets.overdraw.maxViewports}×${pending('overdraw') ? `: ${pending('overdraw')}` : ''}.</p>
${overdraw.length ? `<table><thead><tr><th>screen</th><th>rate</th><th>peak screens of layers</th></tr></thead><tbody>${overdraw.map((t) => `<tr><td>${esc(t.state)}</td><td>${esc(t.rate)}×</td><td class="n">${esc(t.peakViewports)}</td></tr>`).join('')}</tbody></table>` : '<p>No overdraw sample in this run.</p>'}
<h2>Heap per song</h2><p>JS heap &lt; ${budgets.memory.heapMb} MB, song 3 ≤ song 1 + ${budgets.memory.heapGrowthMb} MB, page &lt; ${budgets.memory.pageMb} MB${pending('memory') ? `: ${pending('memory')}` : ''}.</p>
<p>Song 3's heap and the page's memory show their change against the base; <b>worse</b> marks a step up. Recorded, never failed (#2148).</p>
${memory.length ? `<table><thead><tr><th>rate</th><th>JS heap per song, MB</th><th>page MB</th><th>song 1 → song 3</th><th>over</th></tr></thead><tbody>${memory.map(({ trace: t, d }) => `<tr><td>${esc(t.rate)}×</td><td class="n">${esc((t.heapMb ?? []).join(', '))}${change(d, 'song3HeapMb')}</td><td class="n">${cell(d, 'pageMb')}</td><td>${esc(grew(t.song1, t.song3))}</td><td class="n">${esc(t.over)}</td></tr>`).join('')}</tbody></table>` : '<p>No memory trace in this run.</p>'}
<h2>Latency</h2><p>First lyric warm &lt; ${budgets.latency.firstLyricMs} ms from navigation; D-pad to focus &lt; ${budgets.latency.dpadFocusMs} ms per press. The first lyric and the slowest press show their change against the base.</p>
${latency.length ? `<table><thead><tr><th>row</th><th>rate</th><th>ms</th><th>over</th></tr></thead><tbody>${latency.map(({ trace: t, d }) => `<tr><td>${esc(t.state)}</td><td>${esc(t.rate)}×</td><td class="n">${esc(t.firstLyricMs ?? (t.focusMs ?? []).join(', '))}${change(d, 'firstLyricMs') || change(d, 'worstFocusMs')}</td><td class="n">${esc(t.over)}</td></tr>`).join('')}</tbody></table>` : '<p>No latency trace in this run.</p>'}
<h2>Extras</h2><p>Each TV extra over its screen's base, against its own <code>TvExtraDef.budget</code>; the JS heap it adds shows its change against the base. Its frame timing is in the table above. Recorded, never failed (#2148).</p>
${extras.length ? `<table><thead><tr><th>extra</th><th>trace</th><th>rate</th><th>heap added, MB</th><th>over</th></tr></thead><tbody>${extras.map(({ trace: t, d }) => `<tr><td>${esc(t.extra)}</td><td>${esc(t.state)}</td><td>${esc(t.rate)}×</td><td class="n">${cell(d, 'heapAddedMb')}</td><td class="n">${esc(t.over)}</td></tr>`).join('')}</tbody></table>` : '<p>No extras trace in this run.</p>'}
<h2>/tv bundle</h2>
${
	bundle
		? `<p>JS ${esc(bundle.js)} KB gz (budget &lt; ${budgets.bundle.jsGzBytes / 1000}), CSS ${esc(bundle.css)} KB gz (budget &lt; ${budgets.bundle.cssGzBytes / 1000}). Gated by core-gate's tv-bundle job.</p><table><thead><tr><th>kind</th><th>gz KB</th><th>raw KB</th><th>file</th></tr></thead><tbody>${bundle.rows.map((r) => `<tr><td>${esc(r.kind)}</td><td class="n">${esc(r.gz)}</td><td class="n">${esc(r.raw)}</td><td>${esc(r.file)}</td></tr>`).join('')}</tbody></table>`
		: '<p>No bundle table in this run.</p>'
}
</body></html>
`;
}

/** The last nightly run on main whose `name` job passed, and its `name` artifact's `name.json` (`tv-perf`, or the
 *  record's `tv-perf-record`, #4251). Null, with why, when there is none. */
async function nightlyBase(name = 'tv-perf') {
	const repo = process.env.GITHUB_REPOSITORY;
	const token = process.env.GITHUB_TOKEN;
	if (!repo || !token) return { base: null, note: 'no delta (no token to read the nightly runs)' };
	const root = process.env.GITHUB_API_URL ?? 'https://api.github.com';
	const api = async (path) => {
		const r = await fetch(`${root}/repos/${repo}/${path}`, {
			headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' }
		});
		if (!r.ok) throw new Error(`GET ${path}: ${r.status}`);
		return r;
	};
	try {
		const { workflow_runs: runs } = await (
			await api('actions/workflows/nightly.yml/runs?branch=main&status=completed&per_page=30')
		).json();
		for (const run of runs) {
			const { jobs } = await (await api(`actions/runs/${run.id}/jobs?per_page=100`)).json();
			// The job's name is `name ·` and its title: `tv-perf` must not match `tv-perf-record`.
			if (!jobs.some((j) => j.name.startsWith(`${name} `) && j.conclusion === 'success')) continue;
			const { artifacts } = await (await api(`actions/runs/${run.id}/artifacts?name=${name}`)).json();
			const art = artifacts.find((a) => !a.expired);
			if (!art) continue;
			const zip = join(mkdtempSync(join(tmpdir(), 'tv-perf-base-')), 'a.zip');
			writeFileSync(zip, Buffer.from(await (await api(`actions/artifacts/${art.id}/zip`)).arrayBuffer()));
			const json = execFileSync('unzip', ['-p', zip, `${name}.json`], { encoding: 'utf8', maxBuffer: 1 << 28 });
			return {
				base: JSON.parse(json),
				note: `delta against nightly run ${run.id} (${run.head_sha.slice(0, 8)}) on main`
			};
		}
		return { base: null, note: `no delta (no green nightly ${name} on main yet)` };
	} catch (e) {
		return { base: null, note: `no delta (${e.message})` };
	}
}

if (import.meta.main) {
	const file = arg('--report') ?? 'tv-perf.json';
	if (!existsSync(file)) {
		console.error(`tv-perf: FAIL no report at ${file}; did \`bun run tv:perf\` run?`);
		process.exit(2);
	}
	const now = readReport(read(file));
	const { base, note } = arg('--base')
		? { base: read(arg('--base')), note: `delta against ${arg('--base')}` }
		: process.argv.includes('--base-nightly')
			? await nightlyBase(arg('--base-artifact'))
			: { base: null, note: 'no delta (no base given)' };
	const rows = deltas(now.traces, base ? readReport(base).traces : []);
	const bundle = arg('--bundle') && existsSync(arg('--bundle')) ? read(arg('--bundle')) : null;
	if (arg('--html')) writeFileSync(arg('--html'), html(now, rows, note, bundle));
	if (arg('--comment')) writeFileSync(arg('--comment'), comment(now, rows, note, process.env.RUN_URL));
	if (process.env.GITHUB_STEP_SUMMARY)
		writeFileSync(process.env.GITHUB_STEP_SUMMARY, comment(now, rows, note).replace(MARKER, ''), { flag: 'a' });
	for (const f of now.fails) console.error(`tv-perf: FAIL leg ${f.leg} · ${f.metric}: ${f.line} (${f.where})`);
	console.log(summary(now, note));
	process.exit(now.fails.length ? 1 : 0);
}
