// The Chrome 111 CSS report (ENC-FND-010; DS-15, TV-13, TV-14): docs/FRONTEND.md "Chrome 111 CSS report".
// bun scripts/css-baseline.mjs [--dir <client output>] [--tv <file.css>]... [--src <core root>] [--css111]
import { Features, transform } from 'lightningcss';
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const CHROME_111 = { chrome: 111 << 16 };

// What Lightning CSS cannot lower for Chrome 111 (04 §9). Matched on the masked text, so strings never hit.
const UNLOWERABLE = [
	['@starting-style', /@starting-style\b/g],
	['field-sizing', /\bfield-sizing\s*:/g],
	['anchor-name', /\banchor-name\s*:/g],
	['position-anchor', /\bposition-anchor\s*:/g],
	['@scope', /@scope\b/g],
	['light-dark()', /\blight-dark\(/g],
	['relative colour', /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(\s*from\s/g],
	['@container style()', /@container\b[^{]*\bstyle\(/g],
	['interpolate-size', /\binterpolate-size\s*:/g],
	['nested &', /&/g]
];

// Old-UI uses of an unlowerable feature that may ship until their screen is replaced. Each names its rule, the
// whole selector of the rule it sits in (built file names are hashed) and the PR that deletes it. The selector must
// match end to end, so a rule the minifier merged into the same list, or a longer descendant chain, still fails.
// None is left: the last, the old SettingsScope select's field-sizing (ENC-QA-030), went with /settings/server (#2177).
/** @type {{ rule: string, selector: RegExp, why: string }[]} */
const EXCEPTIONS = [];

// The compositor-only properties the TV may move (TV-13). translate/scale/rotate are transform's own longhands.
const MOTION_OK = new Set(['transform', 'opacity', 'translate', 'scale', 'rotate', 'none']);
const EASING =
	/^(?:ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end|allow-discrete|normal|initial|inherit)$/;

/** Blanks comments, string contents and url() contents to spaces, keeping every offset, so a grep or a split on
 *  `{};` never lands inside one. */
function mask(css) {
	let out = '';
	let i = 0;
	const blank = (s) => s.replace(/[^\n]/g, ' ');
	while (i < css.length) {
		const rest = css.slice(i);
		const m = /^\/\*[\s\S]*?(?:\*\/|$)/.exec(rest) ?? /^url\([^)]*\)?/i.exec(rest);
		if (m) {
			out += m[0].startsWith('/*') ? blank(m[0]) : 'url(' + blank(m[0].slice(4, -1)) + m[0].slice(-1);
			i += m[0].length;
			continue;
		}
		const q = css[i];
		// An escape (`.\[\&_a\]`, `\'`) is part of an identifier, never a quote, a brace or a nesting `&`.
		if (q === '\\') {
			out += 'xx'.slice(0, css.length - i);
			i += 2;
			continue;
		}
		if (q === '"' || q === "'") {
			let j = i + 1;
			while (j < css.length && css[j] !== q && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
			out += q + blank(css.slice(i + 1, j)) + (css[j] ?? '');
			i = j + 1;
			continue;
		}
		out += q;
		i++;
	}
	return out;
}

const lineCol = (text, at) => {
	const before = text.slice(0, at);
	const line = before.split('\n').length;
	return { line, col: at - before.lastIndexOf('\n') };
};

/** Each `{` `}` `;`-separated piece of minified CSS, as a count per piece. */
function pieces(css) {
	const masked = mask(css);
	const counts = new Map();
	let start = 0;
	for (let i = 0; i <= css.length; i++) {
		if (i < css.length && !'{};'.includes(masked[i])) continue;
		const p = css.slice(start, i).trim();
		if (p) counts.set(p, (counts.get(p) ?? 0) + 1);
		start = i + 1;
	}
	return counts;
}

const minus = (a, b) => [...a].filter(([p, n]) => n > (b.get(p) ?? 0)).map(([p]) => p);

// Both passes prefix and polyfill light-dark() alike (a second pass re-adds both), so only syntax lowering differs.
const SYNTAX = Object.values(Features).reduce((a, b) => a | b, 0) & ~Features.VendorPrefixes & ~Features.LightDark;

/** Each shipped piece that lowering for Chrome 111 still rewrites reached the build un-lowered (the measured gate's
 *  method, measured-css-baseline.spec.ts). */
function lowered(file, css) {
	const code = Buffer.from(css);
	const kept = transform({ filename: file, code, minify: true, targets: CHROME_111, exclude: SYNTAX }).code.toString();
	const low = transform({ filename: file, code, minify: true, targets: CHROME_111 }).code.toString();
	if (kept === low) return [];
	const changed = minus(pieces(kept), pieces(low));
	// The minifier re-spaces values (`#000,transparent` -> `#000, transparent`), so look without whitespace.
	const offsets = [];
	for (let i = 0; i < css.length; i++) if (!/\s/.test(css[i])) offsets.push(i);
	const squeezed = css.replace(/\s+/g, '');
	// It also rewrites values (`transparent` -> `#0000`); then a declaration falls back to its property's first use.
	const where = (needle) => {
		const at = squeezed.indexOf(needle.replace(/\s+/g, ''));
		if (at >= 0) return lineCol(css, offsets[at]);
		const prop = /^(-?-?[\w-]+):/.exec(needle)?.[1];
		const m = prop ? new RegExp(`[{;]\\s*(${prop})\\s*:`).exec(css) : null;
		return m ? lineCol(css, m.index + m[0].indexOf(prop)) : { line: 0, col: 0 };
	};
	if (!changed.length) return [{ file, line: 0, col: 0, rule: 'not lowered', text: '(the lowered output differs)' }];
	return changed.map((p) => ({ file, ...where(p), rule: 'not lowered', text: p }));
}

/** The whole selector of the rule whose block holds `at`, trimmed: from the delimiter before the block's `{`. */
function selectorAt(masked, at) {
	const open = masked.lastIndexOf('{', at);
	if (open < 0 || masked.lastIndexOf('}', at) > open) return '';
	const start = Math.max(...['}', '{', ';'].map((c) => masked.lastIndexOf(c, open - 1))) + 1;
	return masked.slice(start, open).trim();
}

function baselineFindings(file, css) {
	// An @supports condition only asks (Tailwind tests `color:rgb(from red r g b)`), so it is not a use.
	const masked = mask(css).replace(/@supports[^{]*/g, (s) => ' '.repeat(s.length));
	const hits = [];
	for (const [rule, re] of UNLOWERABLE)
		for (const m of masked.matchAll(re)) {
			const sel = selectorAt(masked, m.index);
			const excepted = EXCEPTIONS.find((x) => x.rule === rule && x.selector.test(sel))?.why;
			hits.push({ file, ...lineCol(css, m.index), rule, text: snippet(css, m.index), excepted });
		}
	try {
		return [...hits, ...lowered(file, css)];
	} catch (e) {
		return [
			...hits,
			{ file, line: e.loc?.line ?? 0, col: e.loc?.column ?? 0, rule: 'unparseable', text: String(e.message) }
		];
	}
}

const snippet = (css, at) => css.slice(Math.max(0, at - 30), at + 50).replace(/\s+/g, ' ');

function split(value, sep) {
	const out = [];
	let depth = 0;
	let cur = '';
	for (const c of value) {
		if (c === '(') depth++;
		if (c === ')') depth--;
		if (depth === 0 && (sep === ' ' ? /\s/.test(c) : c === sep)) {
			if (cur.trim()) out.push(cur.trim());
			cur = '';
		} else cur += c;
	}
	if (cur.trim()) out.push(cur.trim());
	return out;
}

const isLength = (t) => /^-?(?:\d*\.)?\d+(?:[a-z]+)?$/i.test(t) && !/^-?(?:\d*\.)?\d+%$/.test(t);
const isCalc = (t) => /^(?:calc|min|max|clamp)\(/.test(t);

/** True when some shadow in a box-shadow value has a blur radius that is not 0. */
function blurred(value) {
	return split(value, ',').some((shadow) => {
		const lengths = split(shadow, ' ').filter((t) => isLength(t) || isCalc(t));
		return lengths.length >= 3 && !/^-?0+(?:\.0+)?[a-z]*$/i.test(lengths[2]);
	});
}

/** The transitioned properties the TV may not have: anything but transform/opacity, `all` included. */
function badTransitions(prop, value) {
	return split(value, ',').flatMap((item) => {
		if (prop === 'transition-property') return /^var\(/.test(item) || MOTION_OK.has(item) ? [] : [item];
		const tokens = split(item, ' ');
		if (tokens.some((t) => t.startsWith('var('))) return [];
		const name = tokens.find((t) => /^-?[a-z][\w-]*$/i.test(t) && !EASING.test(t)) ?? 'all';
		return MOTION_OK.has(name) ? [] : [name];
	});
}

const off = (v) => v === undefined || /^(?:none|0[a-z]*)$/i.test(v);

/** The TV denylist (04 §9, TV-13, TV-14, TV-75): blur, filters, masks, clipped text, held animation ends and motion
 *  of anything but transform/opacity; and per rule, a text stroke with a text shadow, or a shadow on lyrics. */
function tvFindings(file, css) {
	const masked = mask(css);
	const hits = [];
	const hit = (at, rule, text) => hits.push({ file, ...lineCol(css, at), rule, text });
	const decl = /(?:^|[{;])\s*(--[\w-]+|-?[a-z][\w-]*)\s*:([^;{}]*)(?=[;}]|$)/gi;
	for (const m of masked.matchAll(decl)) {
		const prop = m[1].toLowerCase();
		const value = m[2].trim();
		const at = m.index + m[0].indexOf(m[1]);
		const text = `${m[1]}:${css.slice(m.index + m[0].length - m[2].length, m.index + m[0].length).trim()}`;
		if (/^(?:-webkit-)?backdrop-filter$/.test(prop) && value !== 'none') hit(at, 'backdrop-filter', text);
		else if (/^(?:-webkit-)?filter$/.test(prop) && value !== 'none') hit(at, 'filter', text);
		else if ((prop === 'box-shadow' || (prop.startsWith('--') && prop.includes('shadow'))) && blurred(value))
			hit(at, 'blurred box-shadow', text);
		else if (prop === 'transition' || prop === 'transition-property') {
			const bad = badTransitions(prop, value);
			if (bad.length) hit(at, `transition of ${bad.join(', ')}`, text);
		} else if (/^(?:-webkit-)?mask(?:-image)?$/.test(prop) && value !== 'none') hit(at, 'mask-image', text);
		else if (/^(?:-webkit-)?background-clip$/.test(prop) && /\btext\b/i.test(value))
			hit(at, 'background-clip: text', text);
		else if (/^(?:-webkit-)?animation(?:-fill-mode)?$/.test(prop) && /(?:^|[\s,])(?:both|forwards)(?=$|[\s,])/i.test(value))
			hit(at, 'animation-fill-mode both/forwards', text);
		// RoT §3.2.3 (TV-54): no gradient on the TV at runtime, in any property; glow comes from the one atlas.
		const gradient = /\b(?:repeating-)?(radial|linear|conic)-gradient\(/i.exec(value);
		if (gradient) hit(at, `${gradient[1].toLowerCase()}-gradient`, text);
	}
	// An animation moves what its @keyframes declare.
	for (const m of masked.matchAll(/@(?:-webkit-)?keyframes\s+([^\s{]+)\s*\{/g)) {
		let depth = 1;
		let j = m.index + m[0].length;
		for (; j < masked.length && depth; j++) depth += masked[j] === '{' ? 1 : masked[j] === '}' ? -1 : 0;
		const body = masked.slice(m.index + m[0].length, j);
		const props = [...body.matchAll(/(?:^|[{;])\s*(-?[a-z][\w-]*)\s*:/gi)].map((d) => d[1].toLowerCase());
		const bad = [...new Set(props.filter((p) => !MOTION_OK.has(p) && !p.startsWith('animation-')))];
		if (bad.length) hit(m.index, `animation of ${bad.join(', ')}`, `@keyframes ${m[1]}`);
	}
	// Per rule (each innermost block): TV-75's stroke with a shadow, and 04 §9's text-shadow on a lyric selector.
	for (const m of masked.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
		const selector = m[1].trim();
		if (!selector || selector.startsWith('@')) continue;
		const props = {};
		for (const d of m[2].matchAll(/(?:^|;)\s*(-?[a-z][\w-]*)\s*:([^;]*)/gi)) props[d[1].toLowerCase()] = d[2].trim();
		const shadow = !off(props['text-shadow']);
		const stroke = !off(props['-webkit-text-stroke']) || !off(props['-webkit-text-stroke-width']);
		const at = m.index + m[0].indexOf(selector);
		if (stroke && shadow) hit(at, 'text stroke with text shadow (TV-75)', selector);
		if (shadow && /lyric/i.test(selector)) hit(at, 'text-shadow on a lyric selector', selector);
	}
	return hits;
}

const walk = (dir) =>
	readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

// RoT §3.2.3 (TV-54): no radial-gradient on the TV at all. The CSS walk sees stylesheets only, so a gradient built in
// code (an inline style string, #2896) is read off the TV's source files too. Unlike the denylist above, it fails.
const TV_CODE = ['src/lib/tv', 'src/routes/tv'];
function tvCodeFindings(root) {
	const hits = [];
	for (const dir of TV_CODE) {
		if (!existsSync(join(root, dir))) continue;
		for (const file of walk(join(root, dir))) {
			const id = relative(root, file).replaceAll('\\', '/');
			if (!/\.(ts|js|svelte)$/.test(id)) continue;
			const src = readFileSync(file, 'utf8');
			// Comments say what the code doesn't do; blank them, keeping offsets, so they never hit.
			const code = src.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(^|[^:'"`\\])\/\/.*$/gm, (m) => m.replace(/[^\n]/g, ' '));
			for (const m of code.matchAll(/\bradial-gradient\(/g))
				hits.push({ file, ...lineCol(src, m.index), rule: 'radial-gradient in TV code', text: src.slice(m.index, m.index + 60) });
		}
	}
	return hits;
}

/** The CSS /tv loads: the root layout's and tv nodes' imports, and the tv nodes' lazy ones. `legacy` is empty since
 *  the TV switch (ENC-TVC-090) deleted the old /tv. shortcut: CSS injected from JS (`css: 'injected'`) is not seen;
 *  it is phone-only today, check it if a TV component opts in. */
function tvCssFiles(clientDir) {
	const manifestPath = join(clientDir, '.vite/manifest.json');
	const flavour = ['client-optimized', 'client'].find((f) =>
		existsSync(join(clientDir, '../../generated', f, 'nodes'))
	);
	if (!existsSync(manifestPath) || !flavour) return { files: [], legacy: new Set() };
	const nodesDir = join(clientDir, '../../generated', flavour, 'nodes');
	const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
	const key = (n) => `.svelte-kit/generated/${flavour}/nodes/${n}`;
	const tvNodes = [];
	const rootNodes = [];
	for (const n of readdirSync(nodesDir)) {
		const src = readFileSync(join(nodesDir, n), 'utf8');
		if (/src\/routes\/tv\//.test(src)) tvNodes.push(key(n));
		else if (/src\/routes\/\+layout\.svelte/.test(src)) rootNodes.push(key(n));
	}
	const seen = new Set();
	const visit = (css, k, lazy) => {
		const entry = manifest[k];
		if (!entry || seen.has(k)) return;
		seen.add(k);
		for (const c of entry.css ?? []) css.add(join(clientDir, c));
		for (const i of entry.imports ?? []) visit(css, i, false);
		if (lazy) for (const i of entry.dynamicImports ?? []) visit(css, i, true);
	};
	const css = new Set();
	for (const k of rootNodes) visit(css, k, false);
	for (const k of tvNodes) visit(css, k, true);
	return { files: [...css], legacy: new Set() };
}

/** In the `gates` leg the TV denylist fails on the new TV's CSS (ENC-TVP-012), except for linear and conic gradients:
 *  04 §9 bans only radial-gradient, and #2896's review ruled linear ones in for now, so those are printed only. */
const PRINT_ONLY = new Set(['linear-gradient', 'conic-gradient']);
const gated = (legacy) => (h) => !legacy.has(h.file) && !PRINT_ONLY.has(h.rule);

function main(argv) {
	let dir = '.svelte-kit/output/client';
	const tv = [];
	// --css111: the `gates` leg (ENC-QA-030, ENC-TVP-012): the Chrome 111 check, the TV code scan and the new TV's
	// denylist decide the exit; the old /tv's CSS and the print-only gradients are printed.
	let css111 = false;
	// The source root the TV code scan reads (core, by default the working directory).
	let src = process.cwd();
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === '--dir') dir = argv[++i];
		else if (argv[i] === '--tv') tv.push(argv[++i]);
		else if (argv[i] === '--src') src = argv[++i];
		else if (argv[i] === '--css111') css111 = true;
		else throw new Error(`css-baseline: unknown argument ${argv[i]}`);
	}
	if (!existsSync(dir)) {
		console.error(`css-baseline: no ${dir}; run \`bun run build\` first`);
		return 2;
	}
	const files = walk(dir).filter((f) => f.endsWith('.css'));
	const found = tv.length ? { files: tv, legacy: new Set() } : tvCssFiles(dir);
	const tvFiles = found.files;
	const read = (f) => readFileSync(f, 'utf8');
	const all = files.flatMap((f) => baselineFindings(f, read(f)));
	const base = all.filter((h) => !h.excepted);
	const excepted = all.filter((h) => h.excepted);
	const tvHits = tvFiles.flatMap((f) => tvFindings(f, read(f)));
	const tvGated = tvHits.filter(gated(found.legacy));
	const codeHits = tvCodeFindings(src);
	const at = (h) => (h.line ? `${h.line}:${h.col}` : '?');
	const path = (f) => (relative(process.cwd(), f).startsWith('..') ? f : relative(process.cwd(), f));
	const show = (h) => `  ${path(h.file)}:${at(h)}  ${h.rule}  ${h.text.slice(0, 160)}`;
	const lines = [
		`CSS Chrome 111 (04 §9): ${base.length} finding(s) in ${files.length} file(s)`,
		...base.map(show),
		...(excepted.length ? [`  excepted (${excepted.length}):`, ...excepted.map((h) => `${show(h)}  [${h.excepted}]`)] : []),
		`TV CSS denylist (04 §9, TV-13/TV-14): ${tvHits.length} finding(s) in ${tvFiles.length} /tv file(s), ${tvGated.length} failing`,
		...tvHits.map((h) => `${show(h)}${tvGated.includes(h) ? '  [FAIL]' : found.legacy.has(h.file) ? '  [old /tv]' : '  [printed]'}`),
		`TV code (RoT §3.2.3, TV-54): ${codeHits.length} radial-gradient(s) in ${TV_CODE.join(', ')}`,
		...codeHits.map(show)
	];
	console.log(lines.join('\n'));
	if (process.env.GITHUB_STEP_SUMMARY)
		appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### css-baseline\n\n\`\`\`\n${lines.join('\n')}\n\`\`\`\n`);
	return base.length || codeHits.length || (css111 ? tvGated.length : tvHits.length) ? 1 : 0;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
