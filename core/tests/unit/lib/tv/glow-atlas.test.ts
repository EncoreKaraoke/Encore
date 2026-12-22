// ENC-TVF-012 (04 §4.1, TV-54, TV-72, DL-BLD-21, DL-BLD-24): the TV's one glow image, as scripts/tv-glows.mjs wrote
// it. Every cell is named and inside the atlas, each group keeps to its share of the 64 KB, the atlas.css cells say
// what atlas.json does, and it is the only glow image the TV names. The script's own `--check` proves the bytes are
// what it writes (run in the Playwright image).
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { at } from '$test';

type Cell = { x: number; y: number; w: number; h: number };
const atlas = JSON.parse(readFileSync(at('src/lib/tv/glow/atlas.json'), 'utf8')) as {
	image: string;
	width: number;
	height: number;
	cells: Record<string, Cell>;
	groupBytes: { halo: number; room: number; spill: number; splash: number };
};
const webp = readFileSync(at('static/tv/glow/atlas.webp'));
const KB = 1024;

const NAMES = [
	...['pink', 'cyan', 'orange', 'lilac'].flatMap((t) => ['pill', 'plate', 'circle'].map((s) => `halo-${t}-${s}`)),
	'room-warmup',
	'room-peak',
	'room-late',
	...Array.from({ length: 10 }, (_, i) => `spill-${i + 1}`),
	'splash-pool',
	'splash-sweep'
];

/** The canvas size from a WebP's header: VP8X (alpha), VP8L (lossless) or VP8 (lossy). */
function size(b: Buffer): { width: number; height: number } {
	expect(b.toString('ascii', 0, 4)).toBe('RIFF');
	expect(b.toString('ascii', 8, 12)).toBe('WEBP');
	const kind = b.toString('ascii', 12, 16);
	if (kind === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
	if (kind === 'VP8L') {
		const bits = b.readUInt32LE(21);
		return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
	}
	return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
}

test('TV-54, TV-72: the one atlas names all 27 cells, each inside it and none over another', () => {
	expect(Object.keys(atlas.cells).sort()).toEqual([...NAMES].sort());
	const cells = Object.values(atlas.cells);
	for (const c of cells) {
		expect(c.x).toBeGreaterThanOrEqual(0);
		expect(c.y).toBeGreaterThanOrEqual(0);
		expect(c.x + c.w).toBeLessThanOrEqual(atlas.width);
		expect(c.y + c.h).toBeLessThanOrEqual(atlas.height);
	}
	for (const a of cells)
		for (const b of cells)
			if (a !== b) expect(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h).toBe(true);
});

// ENC-NGTV-003 gives the splash's light 4 KB of the halos' 48 (they use about 19).
test('DL-BLD-21, DL-BLD-24: at most 64 KB and 1024 × 1024; halos 44 KB, rooms 8, spills 8, splash 4', () => {
	expect(webp.length).toBeLessThanOrEqual(64 * KB);
	expect(size(webp)).toEqual({ width: atlas.width, height: atlas.height });
	expect(atlas.width).toBeLessThanOrEqual(1024);
	expect(atlas.height).toBeLessThanOrEqual(1024);
	expect(atlas.groupBytes.halo).toBeLessThanOrEqual(44 * KB);
	expect(atlas.groupBytes.room).toBeLessThanOrEqual(8 * KB);
	expect(atlas.groupBytes.spill).toBeLessThanOrEqual(8 * KB);
	expect(atlas.groupBytes.splash).toBeLessThanOrEqual(4 * KB);
});

test('atlas.css gives each cell the background-position and -size that show exactly that cell', () => {
	const css = readFileSync(at('src/lib/tv/glow/atlas.css'), 'utf8');
	const prop = (name: string) => {
		const m = css.match(new RegExp(`${name}: ([\\d.]+)% ([\\d.]+)%;`));
		if (!m) throw new Error(`no ${name}`);
		return [Number(m[1]), Number(m[2])];
	};
	for (const [name, c] of Object.entries(atlas.cells)) {
		const [sx, sy] = prop(`--enc-tv-glow-${name}-size`);
		const [px, py] = prop(`--enc-tv-glow-${name}-pos`);
		// A box B wide shows the atlas at B × sx / 100; position p% puts the cell's left edge at the box's.
		const scaleX = sx / 100 / atlas.width;
		const scaleY = sy / 100 / atlas.height;
		expect(c.w * scaleX).toBeCloseTo(1, 4);
		expect(c.h * scaleY).toBeCloseTo(1, 4);
		expect((px / 100) * (atlas.width * scaleX - 1)).toBeCloseTo(c.x * scaleX, 4);
		expect((py / 100) * (atlas.height * scaleY - 1)).toBeCloseTo(c.y * scaleY, 4);
	}
});

function files(dir: string): string[] {
	return readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? files(p) : /\.(css|svelte|ts)$/.test(f) ? [p] : [];
	});
}
const tvSource = [...files(at('src/lib/tv')), at('src/tv.css')].map((f) => [f, readFileSync(f, 'utf8')] as const);

test('TV-54, TV-62: the atlas is the only glow image there is, and the only one the TV names', () => {
	expect(readdirSync(at('static/tv/glow'))).toEqual(['atlas.webp']);
	expect(atlas.image).toBe('/tv/glow/atlas.webp');
	for (const [f, src] of tvSource)
		for (const m of src.matchAll(/\/tv\/glow\/[\w.-]+/g)) expect(m[0], f).toBe('/tv/glow/atlas.webp');
});

test('TV-17, TV-72, DS-23a: no radial-gradient and no blur anywhere in the TV source', () => {
	for (const [f, src] of tvSource) {
		expect(src.includes('radial-gradient'), f).toBe(false);
		expect(/\bblur\(/.test(src), f).toBe(false);
	}
});
