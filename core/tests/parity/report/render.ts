// QA-07: the parity report's HTML. Pure, so the unit test checks the page without a browser run.

export type PairStatus = 'passed' | 'failed' | 'flaky' | 'skipped';

/** One test of a pair (the prototype side, the app side). */
export interface PairPart {
	title: string;
	status: PairStatus;
	/** The error, or the skip reason. */
	note?: string;
}

export interface PairSection {
	/** The screen ID, or the test title for a test that names no pair. */
	heading: string;
	name?: string;
	viewport?: string;
	mode?: string;
	proto?: string | null;
	app?: string | null;
	status: PairStatus;
	parts: PairPart[];
	/** Paths relative to the report's index.html. */
	images: { proto?: string; app?: string; diff?: string };
	semantic?: { proto: unknown; app: unknown };
}

export interface SemanticRow {
	path: string;
	proto?: string;
	app?: string;
}

const esc = (s: string) =>
	s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function flatten(value: unknown, path: string, out: Map<string, string>): void {
	if (value !== null && typeof value === 'object') {
		const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value);
		if (entries.length === 0) out.set(path || '(root)', JSON.stringify(value));
		for (const [k, v] of entries) flatten(v, Array.isArray(value) ? `${path}[${k}]` : path ? `${path}.${k}` : k, out);
	} else out.set(path || '(root)', JSON.stringify(value));
}

/** Every leaf path whose value differs between the two snapshots, in the prototype's order then the app's. */
export function semanticDiff(proto: unknown, app: unknown): SemanticRow[] {
	const a = new Map<string, string>();
	const b = new Map<string, string>();
	flatten(proto, '', a);
	flatten(app, '', b);
	return [...new Set([...a.keys(), ...b.keys()])]
		.filter((p) => a.get(p) !== b.get(p))
		.map((path) => ({ path, proto: a.get(path), app: b.get(path) }));
}

/** Worst first: a pair is as bad as its worst part, and a skipped part never hides a passing one. */
export const STATUS_ORDER: Record<PairStatus, number> = { failed: 0, flaky: 1, passed: 2, skipped: 3 };

function figure(label: string, src: string | undefined): string {
	if (!src) return '';
	return `<figure><figcaption>${label}</figcaption><a href="${esc(src)}"><img src="${esc(src)}" alt="${label}" loading="lazy"></a></figure>`;
}

function semanticBlock(s: PairSection['semantic']): string {
	if (!s) return '';
	const rows = semanticDiff(s.proto, s.app);
	const body = rows.length
		? `<table><thead><tr><th>Path</th><th>Prototype</th><th>App</th></tr></thead><tbody>${rows
				.map((r) => `<tr><td>${esc(r.path)}</td><td>${esc(r.proto ?? '—')}</td><td>${esc(r.app ?? '—')}</td></tr>`)
				.join('')}</tbody></table>`
		: '<p>Semantic snapshots match.</p>';
	return `<div class="semantic"><h3>Semantic diff</h3>${body}</div>`;
}

const badge = (s: PairStatus) => `<span class="badge ${s}">${s}</span>`;

function section(s: PairSection, i: number): string {
	const meta = [s.name, s.viewport, s.mode].filter(Boolean).map((m) => esc(m!));
	const routes = [s.proto && `prototype <code>${esc(s.proto)}</code>`, s.app && `app <code>${esc(s.app)}</code>`]
		.filter(Boolean)
		.join(' · ');
	const parts = s.parts
		.map(
			(p) =>
				`<li>${badge(p.status)} ${esc(p.title)}${p.note ? `<pre class="${p.status === 'skipped' ? 'note' : 'error'}">${esc(p.note)}</pre>` : ''}</li>`
		)
		.join('');
	const shots = figure('Prototype', s.images.proto) + figure('App', s.images.app) + figure('Diff', s.images.diff);
	return `<section id="pair-${i}" class="pair ${s.status}" data-pair="${esc(s.heading)}" data-status="${s.status}">
<h2>${badge(s.status)} ${esc(s.heading)}${meta.length ? ` <small>${meta.join(' · ')}</small>` : ''}</h2>
${routes ? `<p class="routes">${routes}</p>` : ''}<ul class="parts">${parts}</ul>
${shots ? `<div class="shots">${shots}</div>` : ''}${semanticBlock(s.semantic)}
</section>`;
}

// A standalone CI page, never inside the app, so it carries its own colours rather than the app's tokens.
const CSS = `body{font:14px/1.4 system-ui,sans-serif;margin:0 auto;padding:16px;max-width:1600px;color:#111;background:#fff}
h1{margin:0 0 8px}.counts span{margin-right:12px}.pair{border:1px solid #ccc;border-radius:8px;padding:12px;margin:12px 0}
.pair h2{margin:0;font-size:16px}.pair small{color:#555;font-weight:normal}.badge{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;text-transform:uppercase;background:#ddd;color:#111}
.badge.failed{background:#c62828;color:#fff}.badge.flaky{background:#ef6c00;color:#fff}.badge.passed{background:#2e7d32;color:#fff}
.pair.failed{border-color:#c62828}.parts{list-style:none;padding:0;margin:6px 0}.parts li{margin:4px 0}
.shots{display:flex;gap:12px;flex-wrap:wrap;margin-top:8px}figure{margin:0;max-width:32%}
figure img{max-width:100%;border:1px solid #ddd}figcaption{font-weight:600}pre{white-space:pre-wrap;padding:8px;margin:4px 0;overflow:auto;max-height:240px}
.error{background:#fff3f3}.note{background:#f4f4f4}
table{border-collapse:collapse;margin-top:4px}td,th{border:1px solid #ddd;padding:2px 6px;text-align:left;vertical-align:top;font-family:ui-monospace,monospace;font-size:12px}
.routes{margin:4px 0;color:#444}nav a{margin-right:8px}`;

export function renderReport(sections: PairSection[], meta: { title?: string; generated?: string } = {}): string {
	const ordered = sections
		.map((s, i) => ({ s, i }))
		.sort((x, y) => STATUS_ORDER[x.s.status] - STATUS_ORDER[y.s.status] || x.i - y.i);
	const counts = (Object.keys(STATUS_ORDER) as PairStatus[])
		.map((k) => [k, sections.filter((s) => s.status === k).length] as const)
		.filter(([, n]) => n > 0)
		.map(([k, n]) => `<span class="${k}">${n} ${k}</span>`)
		.join('');
	const failing = ordered.filter(({ s }) => s.status === 'failed' || s.status === 'flaky');
	const nav = failing.length
		? `<nav>Not passing: ${failing.map(({ s, i }) => `<a href="#pair-${i}">${esc(s.heading)}</a>`).join('')}</nav>`
		: '';
	const title = meta.title ?? 'Parity report';
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head>
<body><h1>${esc(title)}</h1><p class="counts">${sections.length} pairs ${counts}</p>${meta.generated ? `<p>${esc(meta.generated)}</p>` : ''}${nav}
${ordered.map(({ s, i }) => section(s, i)).join('\n')}
</body></html>
`;
}
