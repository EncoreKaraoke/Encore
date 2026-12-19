// The cosmetic ratchet (#5851 phase 0): raw cosmetic values in src/ .svelte and .css outside the token layer
// (src/lib/design/, made from design/tokens/tokens.json), counted per file and category against a committed baseline.
//   bun scripts/cosmetic-raw.mjs            fails if any file's count differs from the baseline, prints per-area counts
//   bun scripts/cosmetic-raw.mjs --update   rewrites the baseline from today's counts (review the diff: it may only fall)
// Raw colours and px are DS-16's (tests/unit/design/tokens.test.ts) and stay at zero; this covers the rest.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = join(dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE_PATH = join(CORE, 'design/tokens/cosmetic-baseline.json');

const tiers = JSON.parse(readFileSync(join(CORE, 'design/tokens/tokens.json'), 'utf8')).$extensions['enc.tiers'];
const PRIMITIVE = tiers.primitive.map((p) => p.replaceAll('.', '-')).join('|');

// Each pattern counts one raw value. A lookahead right after `:` (never after `\s*`) keeps `x: var(...)` out.
// shortcut: regexes over text, not a CSS parser, so a value split across lines can be missed; parse when one is.
/** @type {Record<string, RegExp>} */
export const CATEGORIES = {
	'primitive colour': new RegExp(`--enc-(?:${PRIMITIVE})-[\\w-]+`, 'g'),
	// A radius that names no token at all; 0, inherit and 50 % (a circle) are shapes, not styles.
	radius:
		/\bborder(?:-[a-z]+)*-radius\s*:(?![^;}"']*var\()(?!\s*(?:inherit|0\s*[;"'}]|50%))|(?<![\w-])rounded(?:-[a-z]+)?-\[(?!var\()/g,
	// A shadow with a raw blur or spread; a `0 0 0 var(--enc-border-tube)` ring is made of tokens.
	shadow:
		/\b(?:box|text)-shadow\s*:(?=[^;}"']*?(?<![\w.-])\d*\.?\d+(?:rem|em)\b)|\bdrop-shadow\((?=[^)]*?(?<![\w.-])\d*\.?\d+(?:rem|em)\b)|(?<![\w-])shadow-\[(?!var\()/g,
	// min()/calc() sizes fit text to its box from a token (layout); 0 hides a label's text.
	'font size': /\bfont-size\s*:(?!\s*(?:var\(|inherit|1em\b|100%|0\s*[;"'}]|(?:min|max|calc|clamp)\())/g,
	'font family': /\bfont-family\s*:(?!\s*(?:var\(|inherit))/g,
	'font weight': /\bfont-weight\s*:\s*\d|(?<![\w-])font-\[\d/g,
	'line height':
		/\b(?:line-height|letter-spacing)\s*:(?!\s*(?:var\(|inherit|normal|[01]\s*[;"'}]))|(?<![\w-])(?:leading|tracking)-\[(?!var\()/g,
	// A dim level; 0 and 1 (hidden, shown) are states.
	opacity:
		/\bopacity\s*:\s*(?:0?\.\d|\d{1,2}%)|(?<![\w-])opacity-(?!0\b|100\b)\d|(?<![\w-])(?:bg|text|border|ring|fill|stroke)-[a-z][\w-]*\/\d/g,
	// A CSS time other than 0, a Svelte transition's `duration: 200`, or a Tailwind duration-[..].
	duration:
		/(?<![\w.$-])(?:\d*\.)?\d+m?s\b(?=[\s,;)'"`}])(?<!(?<![\w.])0m?s)|(?<![\w-])(?:duration|delay)\s*:\s*\d+(?![\w.])|(?<![\w-])(?:duration|delay)-\[(?!var\()/g,
	// A curve someone tuned. `linear` (spinners) and `steps()` (the on/off flicker) are no curve, so they stay out.
	easing:
		/\bcubic-bezier\(|['"]svelte\/easing['"]|(?<=[\s:,])(?:ease|ease-in|ease-out|ease-in-out)(?=\s*[,;'"`}]|\s+(?:infinite|both|forwards|alternate|\d))/g,
	// A gradient with raw stops, angles or sizes; a `to bottom, transparent, var(...)` scrim has none.
	gradient: /\b(?:repeating-)?(?:linear|radial|conic)-gradient\((?=[^;}]*?\d(?:%|deg|rem|em)(?![\w-]))/g,
	'glow mix': /\bcolor-mix\(/g
};

/** Which part of the app a file belongs to, for the printed table. */
export function areaOf(file) {
	if (/^src\/(routes\/tv\/|lib\/tv\/|tv\.css$)/.test(file)) return 'tv';
	if (/^src\/(routes\/admin\/|lib\/admin\/)/.test(file)) return 'admin';
	if (/^src\/(routes\/\(client\)\/|routes\/\(moment\)\/|lib\/client\/|lib\/party\/|phone\.css$)/.test(file))
		return 'phone';
	if (/^src\/lib\/(components|ui)\//.test(file)) return 'components';
	return 'other';
}

/** Counts per category in one file's text, comments left out. */
export function countRaw(text) {
	const code = text.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(^|[^:'"`\w])\/\/.*$/gm, '$1');
	/** @type {Record<string, number>} */
	const counts = {};
	for (const [cat, re] of Object.entries(CATEGORIES)) {
		const n = (code.match(re) ?? []).length;
		if (n) counts[cat] = n;
	}
	return counts;
}

/** Every scanned file: .svelte and .css under src/. Left out: the token layer (src/lib/design/) and the dev-only
 *  galleries, whose sample data ("90s bangers") reads as raw values and which ship to nobody. */
export const isScanned = (f) =>
	/\.(svelte|css)$/.test(f) &&
	!f.startsWith('src/lib/design/') &&
	!f.startsWith('src/lib/gallery/') &&
	!f.endsWith('.gallery.svelte');

export function scannedFiles(dir = 'src', core = CORE) {
	return readdirSync(join(core, dir), { withFileTypes: true })
		.flatMap((e) => (e.isDirectory() ? scannedFiles(`${dir}/${e.name}`, core) : [`${dir}/${e.name}`]))
		.filter(isScanned)
		.sort();
}

/** Today's counts: { file: { category: n } }, files with none left out. */
export function measure(core = CORE) {
	/** @type {Record<string, Record<string, number>>} */
	const out = {};
	for (const f of scannedFiles('src', core)) {
		const counts = countRaw(readFileSync(join(core, f), 'utf8'));
		if (Object.keys(counts).length) out[f] = counts;
	}
	return out;
}

/** Each file and category whose count differs from the baseline: `up` is a new raw value, `down` a stale baseline. */
export function compare(now, baseline) {
	const rows = [];
	for (const file of new Set([...Object.keys(now), ...Object.keys(baseline)])) {
		const a = baseline[file] ?? {};
		const b = now[file] ?? {};
		for (const cat of new Set([...Object.keys(a), ...Object.keys(b)])) {
			const was = a[cat] ?? 0;
			const is = b[cat] ?? 0;
			if (is !== was) rows.push({ file, cat, was, is, up: is > was });
		}
	}
	return rows.sort((x, y) => x.file.localeCompare(y.file) || x.cat.localeCompare(y.cat));
}

/** What to do about `compare`'s rows. A rename moves counts between files, so only a category whose total rose
 *  has a really new raw value. */
export function hint(rows) {
	/** @type {Record<string, number>} */
	const net = {};
	for (const r of rows) net[r.cat] = (net[r.cat] ?? 0) + r.is - r.was;
	return Object.values(net).some((n) => n > 0)
		? 'Use a token from design/tokens/tokens.json instead of the raw value.'
		: 'No new raw value (fewer, or moved between files): run `bun run cosmetic --update` and commit it.';
}

/** The per-area table: one row per category, one column per area, plus the total. */
export function table(now) {
	const areas = ['phone', 'tv', 'admin', 'components', 'other'];
	/** @type {Record<string, Record<string, number>>} */
	const by = {};
	for (const [file, counts] of Object.entries(now))
		for (const [cat, n] of Object.entries(counts)) {
			by[cat] ??= {};
			by[cat][areaOf(file)] = (by[cat][areaOf(file)] ?? 0) + n;
		}
	const pad = (s, w) => String(s).padStart(w);
	const lines = [`${'category'.padEnd(17)}${areas.map((a) => pad(a, 11)).join('')}${pad('total', 8)}`];
	let total = 0;
	for (const cat of Object.keys(CATEGORIES)) {
		const row = by[cat] ?? {};
		const sum = areas.reduce((s, a) => s + (row[a] ?? 0), 0);
		total += sum;
		lines.push(`${cat.padEnd(17)}${areas.map((a) => pad(row[a] ?? 0, 11)).join('')}${pad(sum, 8)}`);
	}
	return { text: lines.join('\n'), total };
}

if (import.meta.main ?? process.argv[1] === fileURLToPath(import.meta.url)) {
	const now = measure();
	const { text, total } = table(now);
	console.log(`cosmetic raw values outside tokens (#5851): ${total}, target 0\n${text}`);
	if (process.argv.includes('--update')) {
		writeFileSync(BASELINE_PATH, JSON.stringify(now, null, '\t') + '\n');
		console.log('baseline rewritten: design/tokens/cosmetic-baseline.json');
		process.exit(0);
	}
	const rows = compare(now, JSON.parse(readFileSync(BASELINE_PATH, 'utf8')));
	const up = rows.filter((r) => r.up);
	for (const r of up) console.error(`  NEW  ${r.file}: ${r.cat} ${r.was} -> ${r.is}`);
	for (const r of rows.filter((x) => !x.up)) console.error(`  DOWN ${r.file}: ${r.cat} ${r.was} -> ${r.is}`);
	if (rows.length) {
		console.error(hint(rows));
		process.exit(1);
	}
	console.log('cosmetic: matches the baseline');
}
