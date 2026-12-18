// scripts/cosmetic-raw.mjs (#5851 phase 0): the raw-value ratchet. CI runs this; check:fast runs the script.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '$test';

const { BASELINE_PATH, areaOf, compare, countRaw, hint, isScanned, measure, table } = await import(
	join(repoRoot, 'scripts/cosmetic-raw.mjs')
);

test('src/ matches the committed baseline: no new raw cosmetic value, and no stale count', () => {
	const rows = compare(measure(), JSON.parse(readFileSync(BASELINE_PATH, 'utf8')));
	expect(rows).toEqual([]);
});

test('each category counts its raw value and leaves the token or state form alone', () => {
	const css = (body: string) => countRaw(`<style>.x { ${body} }</style>`);
	expect(css('color: var(--enc-color-ink-0);')).toEqual({ 'primitive colour': 1 });
	expect(css('color: var(--enc-color-text-primary);')).toEqual({});
	expect(css('border-radius: 0.4rem;')).toEqual({ radius: 1 });
	expect(css('border-radius: var(--enc-radius-md); border-radius: 50%; border-radius: 0;')).toEqual({});
	expect(css('box-shadow: 0 0 0.25rem var(--glow);')).toEqual({ shadow: 1 });
	expect(css('box-shadow: 0 0 0 var(--enc-border-tube) var(--c); box-shadow: var(--enc-glow-sm);')).toEqual({});
	expect(css('font-size: 0.5em; font-size: min(1em, 22cqi); font-size: 0;')).toEqual({ 'font size': 1 });
	expect(css('font-family: Inter;')).toEqual({ 'font family': 1 });
	expect(css('font-weight: 700; font-weight: var(--enc-font-weight-bold);')).toEqual({ 'font weight': 1 });
	expect(css('line-height: 1.15; letter-spacing: 0.08em; line-height: 1; letter-spacing: normal;')).toEqual({
		'line height': 2
	});
	expect(css('opacity: 0.55; opacity: 0; opacity: 1;')).toEqual({ opacity: 1 });
	expect(css('transition: opacity 200ms; animation: spin 0s;')).toEqual({ duration: 1 });
	expect(css('transition: x var(--enc-motion-duration-ui) var(--enc-motion-easing-out);')).toEqual({});
	expect(css('animation: beat 1s ease-out infinite;')).toEqual({ duration: 1, easing: 1 });
	expect(css('animation: spin var(--d) linear infinite, f var(--d) steps(1) both;')).toEqual({});
	expect(css('background: radial-gradient(70% 90% at 20% 30%, var(--a), transparent 70%);')).toEqual({ gradient: 1 });
	expect(css('background: linear-gradient(to bottom, transparent, var(--enc-color-bg));')).toEqual({});
	expect(css('color: color-mix(in srgb, var(--c) 40%, transparent);')).toEqual({ 'glow mix': 1 });
});

test('Tailwind classes and script values count too; comments do not', () => {
	expect(countRaw('<div class="leading-[1.1] opacity-50 bg-surface-base/60 opacity-0 opacity-100">')).toEqual({
		'line height': 1,
		opacity: 2
	});
	expect(countRaw("<script>const E = 'cubic-bezier(0.16, 1, 0.3, 1)';</script>")).toEqual({ easing: 1 });
	expect(countRaw("<script>import { cubicOut } from 'svelte/easing'; fade(n, { duration: 200 });</script>")).toEqual({
		easing: 1,
		duration: 1
	});
	expect(countRaw('<style>/* opacity: 0.5 */ .x { color: red }</style><!-- line-height: 1.2 -->')).toEqual({});
});

test('scope and areas: the token layer and galleries are out; files land in their area', () => {
	expect(isScanned('src/lib/tv/stage/BottomBand.svelte')).toBe(true);
	expect(isScanned('src/app.css')).toBe(true);
	expect(isScanned('src/lib/design/motion.css')).toBe(false);
	expect(isScanned('src/lib/gallery/PrimitivesStory.svelte')).toBe(false);
	expect(isScanned('src/lib/components/enc/sheet/C9.gallery.svelte')).toBe(false);
	expect(isScanned('src/lib/tv/fit.ts')).toBe(false);
	expect(areaOf('src/routes/tv/+page.svelte')).toBe('tv');
	expect(areaOf('src/lib/admin/shell/BoxDrawer.svelte')).toBe('admin');
	expect(areaOf('src/routes/(client)/room/+page.svelte')).toBe('phone');
	expect(areaOf('src/lib/components/ui/button/button.svelte')).toBe('components');
	expect(areaOf('src/routes/+error.svelte')).toBe('other');
});

test('compare flags a new value as up and a removed one as a stale baseline; table sums per area', () => {
	const base = { 'src/a.svelte': { opacity: 1 } };
	expect(compare({ 'src/a.svelte': { opacity: 2 } }, base)).toEqual([
		{ file: 'src/a.svelte', cat: 'opacity', was: 1, is: 2, up: true }
	]);
	expect(compare({}, base)).toEqual([{ file: 'src/a.svelte', cat: 'opacity', was: 1, is: 0, up: false }]);
	expect(hint(compare({ 'src/a.svelte': { opacity: 2 } }, base))).toMatch(/^Use a token/);
	// A rename: the count leaves one file and arrives in another, so no token hint.
	expect(hint(compare({ 'src/b.svelte': { opacity: 1 } }, base))).toMatch(/^No new raw value/);
	const t = table({ 'src/lib/tv/x.svelte': { opacity: 2 }, 'src/lib/admin/y.svelte': { opacity: 1 } });
	expect(t.total).toBe(3);
	expect(t.text).toMatch(/^opacity\s+0\s+2\s+1\s+0\s+0\s+3$/m);
});
