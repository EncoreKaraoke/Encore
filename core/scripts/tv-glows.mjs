#!/usr/bin/env bun
// ENC-TVF-012 (04 §4.1, TV-54, TV-72, DL-BLD-21, DL-BLD-24): the TV's one glow image. Chromium paints each cell once
// from the design tokens: the 12 halos (4 sign colours × pill, plate, circle) with the phone's
// `--enc-glow-lg` shadow, the 3 room glows of PhaseBackdrop (TVS-07), and the 10 singer spills behind T-03. It writes
// static/tv/glow/atlas.webp, src/lib/tv/glow/atlas.json (the cell rects and each group's own encoded size), and
// src/lib/tv/glow/atlas.css (each cell's background-position and -size). The same Chromium writes the same bytes, so
// run it in the Playwright image (docs/E2E.md#running-in-docker); `--check` exits 1 when the checked-in files differ.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium } from '@playwright/test';

const root = join(import.meta.dirname, '..');
const OUT = {
	image: join(root, 'static/tv/glow/atlas.webp'),
	json: join(root, 'src/lib/tv/glow/atlas.json'),
	css: join(root, 'src/lib/tv/glow/atlas.css')
};
// DPR 1, not 04 §4.1's 2: at 2 the halos alone are 100 KB even at quality 0.3 (Chromium keeps the alpha lossless),
// over their 48 KB. Every cell is soft light stretched over its box, so it loses nothing it showed.
const SCALE = 1;
const QUALITY = 0.6;

// The tokens, with each var() chain resolved to the value it ends at.
const tokens = new Map(
	[...readFileSync(join(root, 'src/lib/design/tokens.css'), 'utf8').matchAll(/(--enc-[\w-]+):\s*([^;]+);/g)].map(
		(m) => [m[1], m[2].trim()]
	)
);
function token(name) {
	const v = tokens.get(name);
	if (v === undefined) throw new Error(`tv-glows: no token ${name}`);
	return v.replace(/var\((--enc-[\w-]+)\)/g, (_, n) => token(n));
}

const TONES = ['pink', 'cyan', 'orange', 'lilac'];
const SHAPES = ['pill', 'plate', 'circle'];
const PHASES = ['warmup', 'peak', 'late'];
const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
/** A `glow="phase"` halo takes the phase's lead colour (tokens' `--enc-phase-*-accent`). */
const PHASE_TONE = { warmup: 'orange', peak: 'pink', late: 'lilac' };

// A halo is its shape plus the `--enc-glow-lg` shadow's reach (48 px blur, -4 px spread) on every side, drawn at
// half size: it is stretched over the box it lights anyway. Each shape has the rough aspect of the words it lights
// (a title, a sign plate, a dot). shortcut: stretched, not 9-sliced (one background layer can't be clipped to a
// cell), so the shape's hole lands on the word only roughly; a 9-slice needs an element per slice.
const HALF = 0.5;
const REACH = 44;
const SHAPE = { pill: [120, 20], plate: [96, 32], circle: [32, 32] };
const haloCell = (shape) => SHAPE[shape].map((n) => (n + 2 * REACH) * HALF);
// The room glow and the spill are full-screen soft light, stretched 7.5× over 960 × 540: 16:9, like the screen.
const WASH = [64, 36];
// ENC-NGTV-003 (DL-BLD-331): the You're up splash's white light, for the flood in any singer colour: the pool behind
// the mark and the name (a wash), and the band of the sweep, tall and thin (it is skewed and slid in CSS).
const BAND = [16, 48];

/** Cells in atlas px: a row of the 3 halo shapes per sign colour, then the room glows and spills in one column. */
function layout() {
	const cells = {};
	const rowH = Math.max(...SHAPES.map((s) => haloCell(s)[1] * SCALE));
	TONES.forEach((tone, row) => {
		let x = 0;
		for (const shape of SHAPES) {
			const [w, h] = haloCell(shape).map((n) => n * SCALE);
			cells[`halo-${tone}-${shape}`] = { x, y: row * rowH, w, h };
			x += w;
		}
	});
	const [ww, wh] = WASH.map((n) => n * SCALE);
	const x = Math.max(...Object.values(cells).map((c) => c.x + c.w));
	[...PHASES.map((p) => `room-${p}`), ...SLOTS.map((s) => `spill-${s}`)].forEach(
		(name, i) => (cells[name] = { x, y: i * wh, w: ww, h: wh })
	);
	const [bw, bh] = BAND.map((n) => n * SCALE);
	cells['splash-pool'] = { x: x + ww, y: 0, w: ww, h: wh };
	cells['splash-sweep'] = { x: x + ww, y: wh, w: bw, h: bh };
	const width = Math.max(...Object.values(cells).map((c) => c.x + c.w));
	const height = Math.max(...Object.values(cells).map((c) => c.y + c.h));
	return { width, height, cells };
}

/** The page Chromium paints, one absolutely placed box per cell, in CSS px. */
function page({ width, height, cells }) {
	const px = (n) => `${n / SCALE}px`;
	const box = (c, style, inner = '') =>
		`<div style="position:absolute;left:${px(c.x)};top:${px(c.y)};width:${px(c.w)};height:${px(c.h)};${style}">${inner}</div>`;
	// `0px 0px 48px -4px` at half size, without its colour: each halo gives its own.
	const shadow = tokens
		.get('--enc-glow-lg')
		.replace(/\s*var\([^)]*\)\s*$/, '')
		.replace(/-?[\d.]+px/g, (n) => `${parseFloat(n) * HALF}px`);
	const radius = { pill: '9999px', plate: `${parseFloat(token('--enc-radius-sm')) * HALF}px`, circle: '50%' };
	const out = [];
	for (const tone of TONES)
		for (const shape of SHAPES) {
			const [w, h] = SHAPE[shape].map((n) => n * HALF);
			const colour = token(`--enc-color-sign-${tone}-glow`);
			// #3854: the shape is lit too, at about the shadow's own strength at its edge, so the light runs on
			// under the word; a shadow alone leaves the shape a dark hole, which read as a slab behind the word.
			const fill = `color-mix(in srgb, ${colour} 45%, transparent)`;
			out.push(
				box(
					cells[`halo-${tone}-${shape}`],
					'display:grid;place-items:center',
					`<div style="width:${w}px;height:${h}px;border-radius:${radius[shape]};background:${fill};box-shadow:${shadow} ${colour}"></div>`
				)
			);
		}
	// TVS-07: the prototype's room glow (tv.css:78-79); T-03: its spill (tv.css:247).
	for (const p of PHASES)
		out.push(
			box(
				cells[`room-${p}`],
				`background:radial-gradient(70% 70% at 30% 40%, ${token(`--enc-phase-${p}-room-glow`)}, transparent 70%)`
			)
		);
	for (const s of SLOTS)
		out.push(
			box(
				cells[`spill-${s}`],
				`background:radial-gradient(45% 55% at 50% 38%, color-mix(in oklch, ${token(`--enc-color-singer-${s}`)} 22%, transparent), transparent 70%)`
			)
		);
	// The handoff's a3 page (tv.css `.c-a3[data-phase="flood"] .pool`, `.sweep::before`), in white.
	const white = (n) => `color-mix(in oklch, white ${n}%, transparent)`;
	out.push(
		box(
			cells['splash-pool'],
			`background:radial-gradient(closest-side, ${white(34)}, ${white(12)} 60%, transparent)`
		),
		box(cells['splash-sweep'], `background:linear-gradient(90deg, transparent, ${white(26)}, transparent)`)
	);
	return `<!doctype html><html><body style="margin:0;width:${px(width)};height:${px(height)};position:relative;background:transparent">${out.join('')}</body></html>`;
}

const pct = (n) => `${Number(n.toFixed(4))}%`;
/** Each cell's background-position and -size, as percentages, so a cell fills any box it is stretched over. */
function css({ width, height, cells }) {
	const lines = [];
	for (const [name, c] of Object.entries(cells)) {
		const x = width === c.w ? 0 : (c.x / (width - c.w)) * 100;
		const y = height === c.h ? 0 : (c.y / (height - c.h)) * 100;
		lines.push(`\t--enc-tv-glow-${name}-pos: ${pct(x)} ${pct(y)};`);
		lines.push(`\t--enc-tv-glow-${name}-size: ${pct((width / c.w) * 100)} ${pct((height / c.h) * 100)};`);
	}
	// A halo's box reaches past the box it lights by the shadow's own reach, in frame rem, whatever the word's size:
	// a percentage of the box would grow with a 2-line sign and spill its halo into the next box and the fit (T-10).
	lines.push(`\t--enc-tv-glow-halo-inset: ${-REACH / 16}rem;`);
	const phase = (p) =>
		[
			`\t--enc-tv-glow-room-pos: var(--enc-tv-glow-room-${p}-pos);`,
			`\t--enc-tv-glow-room-size: var(--enc-tv-glow-room-${p}-size);`,
			...SHAPES.flatMap((s) => [
				`\t--enc-tv-glow-halo-phase-${s}-pos: var(--enc-tv-glow-halo-${PHASE_TONE[p]}-${s}-pos);`,
				`\t--enc-tv-glow-halo-phase-${s}-size: var(--enc-tv-glow-halo-${PHASE_TONE[p]}-${s}-size);`
			])
		].join('\n');
	return [
		'/* Generated by scripts/tv-glows.mjs from atlas.json; do not edit. Each cell of the one glow atlas (TV-54) as a',
		"   background-position and -size, and the phase's own room glow and phase-coloured halos (TV-72). */",
		`:root {\n${lines.join('\n')}\n}`,
		`:root,\n[data-phase='peak'] {\n${phase('peak')}\n}`,
		...['warmup', 'late'].map((p) => `[data-phase='${p}'] {\n${phase(p)}\n}`),
		''
	].join('\n');
}

async function render(atlas) {
	const browser = await chromium.launch();
	try {
		const tab = await browser.newPage({
			viewport: { width: atlas.width / SCALE, height: atlas.height / SCALE },
			deviceScaleFactor: SCALE
		});
		await tab.setContent(page(atlas));
		const png = await tab.screenshot({ omitBackground: true, fullPage: true });
		// Chromium's own WebP encoder: the whole atlas, then each group alone for its share of the budget.
		const groups = {
			halo: bounds(atlas.cells, 'halo-'),
			room: bounds(atlas.cells, 'room-'),
			spill: bounds(atlas.cells, 'spill-'),
			splash: bounds(atlas.cells, 'splash-')
		};
		const out = await tab.evaluate(
			async ({ src, groups, q }) => {
				const img = new Image();
				img.src = src;
				await img.decode();
				const encode = (r) => {
					const c = document.createElement('canvas');
					c.width = r.w;
					c.height = r.h;
					c.getContext('2d').drawImage(img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
					return c.toDataURL('image/webp', q);
				};
				const all = encode({ x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight });
				const bytes = Object.fromEntries(
					Object.entries(groups).map(([k, r]) => [
						k,
						Math.ceil((encode(r).length - 'data:image/webp;base64,'.length) * 0.75)
					])
				);
				return { all, bytes };
			},
			{ src: `data:image/png;base64,${png.toString('base64')}`, groups, q: QUALITY }
		);
		return { image: Buffer.from(out.all.split(',')[1], 'base64'), bytes: out.bytes };
	} finally {
		await browser.close();
	}
}

function bounds(cells, prefix) {
	const cs = Object.entries(cells)
		.filter(([n]) => n.startsWith(prefix))
		.map(([, c]) => c);
	const x = Math.min(...cs.map((c) => c.x));
	const y = Math.min(...cs.map((c) => c.y));
	return { x, y, w: Math.max(...cs.map((c) => c.x + c.w)) - x, h: Math.max(...cs.map((c) => c.y + c.h)) - y };
}

if (import.meta.main) {
	const atlas = layout();
	const { image, bytes } = await render(atlas);
	const json = `${JSON.stringify({ image: '/tv/glow/atlas.webp', scale: SCALE, ...atlas, groupBytes: bytes }, null, '\t')}\n`;
	const files = [
		[OUT.image, image],
		[OUT.json, json],
		[OUT.css, css(atlas)]
	];
	if (process.argv.includes('--check')) {
		const stale = files.filter(([f, b]) => !existsSync(f) || !readFileSync(f).equals(Buffer.from(b)));
		for (const [f] of stale) console.log(`tv-glows: ${f.slice(root.length + 1)} differs from what the script writes`);
		process.exit(stale.length ? 1 : 0);
	}
	for (const [f, b] of files) {
		mkdirSync(dirname(f), { recursive: true });
		writeFileSync(f, b);
	}
	console.log(`tv-glows: ${atlas.width} × ${atlas.height}, ${image.length} bytes (${JSON.stringify(bytes)})`);
}
