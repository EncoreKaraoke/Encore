// ENC-DS-003 (DS-17): every DESIGN.md › Measured pairs entry, and the focus rings, resolved from tokens.json in
// each phase of the night. Body text needs 4.5:1; large sign text, dim lyric lines and focus rings need 3:1.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { collect, JSON_PATH } from '../../../design/tokens/build.mjs';

const tree = JSON.parse(readFileSync(JSON_PATH, 'utf8'));
const PHASES = ['warmup', 'peak', 'late'] as const;
type Phase = (typeof PHASES)[number];

/** A token resolved through its aliases to a #rrggbb colour. */
function hexOf(tokens: ReturnType<typeof collect>, key: string, seen: string[] = []): string {
	const tok = tokens.get(key);
	if (!tok || seen.includes(key)) throw new Error(`cannot resolve {${key}}`);
	const value = String(tok.value);
	const alias = value.match(/^\{(.+)\}$/);
	if (alias) return hexOf(tokens, alias[1]!, [...seen, key]);
	if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`{${key}} is not an opaque #rrggbb colour: ${value}`);
	return value;
}

/** WCAG 2 relative luminance and contrast ratio. */
function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const ratio = (a: string, b: string) => {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi! + 0.05) / (lo! + 0.05);
};

interface Pair {
	name: string;
	fg: string;
	bg: string;
	min: 4.5 | 3;
	/** DESIGN.md's published ratio, measured at peak on the page background. */
	published?: number;
}

/** DESIGN.md › Measured pairs plus the focus rings, for one phase: the page background is that phase's `bg`. */
function pairsFor(phase: Phase): Pair[] {
	const page = `phase.${phase}.bg`;
	const on = (fg: string, bg: string, min: 4.5 | 3, name: string, published?: number): Pair => ({
		name,
		fg,
		bg,
		min,
		published
	});
	return [
		on('color.text.primary', page, 4.5, 'rice paper on ink', 15.8),
		on('color.text.primary', 'color.surface.base', 4.5, 'rice paper on booth', 13.4),
		on('color.text.primary', 'color.surface.raised', 4.5, 'rice paper on booth light', 11.4),
		on('color.text.secondary', page, 4.5, 'smoke on ink', 9.8),
		on('color.text.secondary', 'color.surface.base', 4.5, 'smoke on booth', 8.3),
		on('color.text.secondary', 'color.surface.raised', 4.5, 'smoke on booth light', 7.1),
		on('color.text.dim', page, 3, 'haze on ink (large)', 5.8),
		on('color.text.dim', 'color.surface.base', 3, 'haze on booth (large)', 4.9),
		on('color.text.on-neon', 'color.accent.primary', 4.5, 'ink on pink', 5.4),
		on('color.text.on-neon', 'color.accent.add', 4.5, 'ink on cyan', 11.3),
		on('color.text.on-neon', 'color.accent.cheer', 4.5, 'ink on orange', 8.6),
		on('color.text.on-neon', 'color.accent.late', 4.5, 'ink on lilac', 8.4),
		on('color.text.on-neon', `phase.${phase}.accent`, 4.5, "ink on the phase's lead colour"),
		on('color.status.error.text', 'color.status.error.plate', 4.5, 'blush on error plate', 8.7),
		on('color.status.info.fg', 'color.status.info.plate', 4.5, 'info on info plate', 6.1),
		// Focus rings: cyan on the phone's surfaces, rice paper on the TV's.
		on('color.accent.focus', page, 3, 'cyan focus ring on bg'),
		on('color.accent.focus', 'color.surface.base', 3, 'cyan focus ring on surface.base'),
		on('color.accent.focus', 'color.surface.raised', 3, 'cyan focus ring on surface.raised'),
		on('color.accent.focus-tv', page, 3, 'TV focus ring on the TV page'),
		on('color.accent.focus-tv', 'color.surface.base', 3, 'TV focus ring on a TV card'),
		on('color.accent.focus-tv', 'color.surface.raised', 3, 'TV focus ring on a raised TV card'),
		on('color.accent.focus-tv', 'color.room.tv-bezel', 3, 'TV focus ring on the bezel'),
		// A control's own edge (SC 1.4.11, #3596): a field, a select and a switch's off track, on every surface they sit on.
		...['surface.sunken', 'surface.base', 'surface.raised'].map((s) =>
			on('color.border.control', `color.${s}`, 3, `control edge on ${s}`)
		),
		on('color.border.control', page, 3, 'control edge on the page'),
		// The singer slots (ENC-CLN-002, in place of the old palette's colors and palette-registry tests): each is a
		// dot visible on the page and both surfaces (3:1, non-text), and carries ink text on its own fill (4.5:1).
		...SINGERS.flatMap((s) => [
			on(s, page, 3, `${s} dot on the page`),
			on(s, 'color.surface.base', 3, `${s} dot on surface.base`),
			on(s, 'color.surface.raised', 3, `${s} dot on surface.raised`),
			on('color.text.on-neon', s, 4.5, `ink on ${s}`)
		])
	];
}

const SINGERS = Object.keys(tree.color.singer)
	.filter((k) => !k.startsWith('$'))
	.map((k) => `color.singer.${k}`);

const failures = (source: unknown, phase: Phase) => {
	const tokens = collect(source);
	return pairsFor(phase)
		.map((p) => ({ ...p, got: ratio(hexOf(tokens, p.fg), hexOf(tokens, p.bg)) }))
		.filter((p) => p.got < p.min)
		.map((p) => `${phase}: ${p.name} is ${p.got.toFixed(2)}, needs ${p.min}`);
};

describe('DS-17 measured pairs', () => {
	test.each(PHASES)('every measured pair and focus ring passes in %s', (phase) => {
		expect(failures(tree, phase)).toEqual([]);
	});

	test("at peak on the page background the ratios match DESIGN.md's measured values", () => {
		const tokens = collect(tree);
		const measured = pairsFor('peak')
			.filter((p) => p.published !== undefined)
			.map((p) => [p.name, Math.round(ratio(hexOf(tokens, p.fg), hexOf(tokens, p.bg)) * 10) / 10]);
		expect(Object.fromEntries(measured)).toEqual(
			Object.fromEntries(pairsFor('peak').flatMap((p) => (p.published ? [[p.name, p.published]] : [])))
		);
	});

	test('a pair that drops under its floor fails, in the phase that breaks it', () => {
		const dimmer = structuredClone(tree);
		dimmer.color.text.secondary.$value = '{color.ink.5}';
		expect(failures(dimmer, 'peak')).toEqual([
			'peak: smoke on ink is 1.65, needs 4.5',
			'peak: smoke on booth is 1.40, needs 4.5',
			expect.stringMatching(/^peak: smoke on booth light is \d\.\d\d, needs 4\.5$/)
		]);
		// Late night drops the page to the back wall, so a pair that only fails there is caught there.
		const late = structuredClone(tree);
		late.phase.late.bg.$value = '{color.paper.haze}';
		expect(failures(late, 'late').some((f) => f.startsWith('late: haze on ink (large)'))).toBe(true);
		expect(failures(late, 'peak')).toEqual([]);
	});

	test('every singer slot is measured, and a dim one fails as a dot', () => {
		expect(SINGERS).toHaveLength(10);
		const dim = structuredClone(tree);
		dim.color.singer['1'].$value = '{color.ink.5}';
		expect(failures(dim, 'peak')).toContain('peak: color.singer.1 dot on the page is 1.65, needs 3');
	});

	test('the control edge is its own token: border.strong in its place fails 3:1 on the raised surface', () => {
		const strong = structuredClone(tree);
		strong.color.border.control.$value = '{color.line.2}';
		expect(failures(strong, 'peak')).toContain('peak: control edge on surface.raised is 1.82, needs 3');
	});

	test('the contrast maths is WCAG 2: black on white is 21, a colour on itself is 1', () => {
		expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 5);
		expect(ratio('#ff3d8b', '#ff3d8b')).toBeCloseTo(1, 5);
	});
});
