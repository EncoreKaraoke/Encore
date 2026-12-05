// ENC-DS-004 (DS-19, OPEN-F1, DL-BLD-41): the three phone faces, their budget, their subset and their wiring.
import { test, expect } from 'bun:test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { PRELOADED_FONTS } from '../../../src/lib/design/fonts';

const CORE = resolve(import.meta.dir, '../../..');
const DIR = join(CORE, 'static/fonts');
const CSS = readFileSync(join(CORE, 'src/lib/design/fonts.css'), 'utf8');
const FILES = ['asap-condensed-700.woff2', 'inter-400.woff2', 'inter-600.woff2'];
const faces = [...CSS.matchAll(/@font-face \{([^}]*)\}/g)].map((m) => m[1]!);
const real = faces.filter((f) => f.includes('url('));

/** Base-128 varint from the WOFF2 table directory. */
function base128(b: Uint8Array, at: { i: number }): number {
	let v = 0;
	for (let n = 0; n < 5; n++) {
		const byte = b[at.i++]!;
		v = v * 128 + (byte & 0x7f);
		if (!(byte & 0x80)) return v;
	}
	throw new Error('bad UIntBase128');
}

/** Every code point a WOFF2 file's format-4 cmap maps, read from the file itself (WOFF2 §5, cmap is table index 0). */
function codePoints(file: Buffer): Set<number> {
	expect(file.subarray(0, 4).toString('latin1')).toBe('wOF2');
	const numTables = file.readUInt16BE(12);
	const at = { i: 48 };
	let offset = 0;
	let cmap: { offset: number; length: number } | null = null;
	for (let t = 0; t < numTables; t++) {
		const flags = file[at.i++]!;
		const tag = flags & 0x3f;
		if (tag === 63) at.i += 4;
		const version = flags >> 6;
		const orig = base128(file, at);
		const glyfOrLoca = tag === 10 || tag === 11;
		const length = (glyfOrLoca ? version !== 3 : version !== 0) ? base128(file, at) : orig;
		if (tag === 0) cmap = { offset, length };
		offset += length;
	}
	const data = brotliDecompressSync(file.subarray(at.i, at.i + file.readUInt32BE(20)));
	expect(cmap).not.toBeNull();
	const c = data.subarray(cmap!.offset, cmap!.offset + cmap!.length);
	const out = new Set<number>();
	for (let r = 0; r < c.readUInt16BE(2); r++) {
		const sub = c.subarray(c.readUInt32BE(4 + r * 8 + 4));
		if (sub.readUInt16BE(0) !== 4) continue;
		const segs = sub.readUInt16BE(6) / 2;
		for (let s = 0; s < segs; s++) {
			const end = sub.readUInt16BE(14 + s * 2);
			const start = sub.readUInt16BE(16 + segs * 2 + s * 2);
			for (let cp = start; cp <= end && cp !== 0xffff; cp++) out.add(cp);
		}
	}
	return out;
}

const RANGE = (real[0]!.match(/unicode-range: ([^;]+);/)?.[1] ?? '').split(', ').map((r) => {
	const [lo, hi] = r.slice(2).split('-');
	return [parseInt(lo!, 16), parseInt(hi ?? lo!, 16)] as const;
});

test('DS-19: only the three phone faces ship, 90 KB or less together, with their licences', () => {
	const woff2 = readdirSync(DIR).filter((f) => f.endsWith('.woff2'));
	expect(woff2.sort()).toEqual(FILES);
	const total = FILES.reduce((sum, f) => sum + readFileSync(join(DIR, f)).length, 0);
	expect(total).toBeLessThanOrEqual(90_000);
	for (const f of ['OFL-asap-condensed.txt', 'OFL-inter.txt'])
		expect(readFileSync(join(DIR, f), 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1');
});

test('DS-19: each face is subset to its unicode-range and still covers the stress names (ł, ö, é)', () => {
	expect(RANGE.length).toBeGreaterThan(1);
	for (const f of FILES) {
		const cps = codePoints(readFileSync(join(DIR, f)));
		const outside = [...cps].filter((cp) => !RANGE.some(([lo, hi]) => cp >= lo && cp <= hi));
		expect(outside, `${f}: code points beyond the subset`).toEqual([]);
		for (const ch of 'Aaz09łöé€…’') expect(cps.has(ch.codePointAt(0)!), `${f} maps ${ch}`).toBe(true);
	}
});

test('DS-19, DL-BLD-41: fonts.css wires every file once, optional display, one metric-adjusted fallback per weight', () => {
	expect(real.map((f) => f.match(/url\('\/fonts\/([^']+)'\)/)?.[1]).sort()).toEqual(FILES);
	for (const f of real) {
		expect(f).toContain('font-display: optional;');
		expect(f.match(/unicode-range: [^;]+;/)?.[0]).toBe(real[0]!.match(/unicode-range: [^;]+;/)?.[0]);
	}
	const key = (f: string) => `${f.match(/font-family: '([^']+)'/)?.[1]} ${f.match(/font-weight: (\d+)/)?.[1]}`;
	const fallbacks = faces.filter((f) => f.includes('local('));
	expect(fallbacks.map(key).sort()).toEqual(real.map((f) => key(f).replace(/ (\d+)$/, ' Fallback $1')).sort());
	for (const f of fallbacks)
		for (const d of ['size-adjust', 'ascent-override', 'descent-override', 'line-gap-override'])
			expect(f, `${key(f)} ${d}`).toMatch(new RegExp(`${d}: [\\d.]+%;`));
});

test('#2701: the (client) shell has the sign face inlined under its own name, otherwise as fonts.css has it', () => {
	const face = (css: string, family: string) =>
		css.match(new RegExp(`@font-face \\{\\s*font-family: '${family}';[^}]*\\}`))?.[0] ?? '';
	const own = readFileSync(join(CORE, 'src/routes/(client)/sign-face.css'), 'utf8');
	const client = face(own, 'Encore Sign Inline');
	expect(client).toContain("src: url('../../../static/fonts/asap-condensed-700.woff2') format('woff2');");
	// The same face, still `optional`: only the name and the src differ, and Vite inlines that one file.
	const rest = (f: string) => f.replace(/\s*src: [^;]*;/, '').replace(/font-family: '[^']+';/, '');
	expect(rest(client)).toBe(rest(face(CSS, 'Encore Sign')));
	// The token names it in fonts.css's place, so fonts.css's copy (and its file) is never asked for here.
	expect(own).toContain("--enc-font-family-sign: 'Encore Sign Inline', 'Encore Sign Fallback', system-ui, sans-serif;");
	expect(readFileSync(join(CORE, 'vite.config.ts'), 'utf8')).toContain("file.endsWith('asap-condensed-700.woff2')");
	const layout = readFileSync(join(CORE, 'src/routes/(client)/+layout.svelte'), 'utf8');
	expect(layout.indexOf("import './sign-face.css';")).toBeGreaterThan(layout.indexOf("import '../../phone.css';"));
	expect(layout).toContain('<EncShell toaster="dock" signInline>');
});

test('DL-BLD-41: the preload list is the sign 700 and body 400 files, and the tokens name the faces first', () => {
	expect([...PRELOADED_FONTS]).toEqual(['/fonts/asap-condensed-700.woff2', '/fonts/inter-400.woff2']);
	for (const href of PRELOADED_FONTS) expect(existsSync(join(CORE, 'static', href))).toBe(true);
	const tokens = readFileSync(join(CORE, 'src/lib/design/tokens.css'), 'utf8');
	expect(tokens).toContain('--enc-font-family-sign: "Encore Sign", "Encore Sign Fallback",');
	expect(tokens).toContain('--enc-font-family-body: "Encore Body", "Encore Body Fallback",');
});
