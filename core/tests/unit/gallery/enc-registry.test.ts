// DS-25, DL-BLD-05, DL-BLD-08, DL-BLD-15: the /components/enc gallery's section list.
import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Component } from 'svelte';
import {
	DUE,
	FRAMES,
	buildSections,
	filesClaiming,
	frameQuery,
	sectionIds,
	parseFrameParams,
	sectionsFor,
	type SectionModule
} from '$lib/gallery/enc/registry';

const CORE = join(import.meta.dir, '../../..');
const stub = (() => {}) as unknown as Component;
const mod = (id: string, surfaces: ('app' | 'tv' | 'admin')[] = ['app']): SectionModule => ({
	default: stub,
	meta: { id, title: id, surfaces }
});

test('DS-25, DL-BLD-05: with no section files, every part due at GATE-2 is a pending section', () => {
	const ids = buildSections({}).map((s) => s.id);
	expect(ids).toEqual(DUE.map((d) => d.id));
	for (const n of Array.from({ length: 16 }, (_, i) => `C${i + 1}`)) expect(ids).toContain(n);
	for (const n of ['SongArt', 'Tag', 'FilterChips', 'SlotPicker', 'EmptyCard', 'MomentShell']) expect(ids).toContain(n);
	for (const n of ['ConnectionBanner', 'Skeletons', 'AlertPlates', 'KeyStepper', 'GuideSwitch'])
		expect(ids).toContain(n);
	expect(buildSections({}).every((s) => s.component === null)).toBe(true);
});

test('DS-25: adding one section file adds its section, with no other edit', () => {
	const before = buildSections({});
	const after = buildSections({ '/src/lib/components/enc/button/C8.gallery.svelte': mod('C8') });
	expect(after.length).toBe(before.length);
	expect(after.find((s) => s.id === 'C8')?.component).toBe(stub);
	const extra = buildSections({ '/src/lib/tv/Recap.gallery.svelte': mod('TvRecapCard', ['tv']) });
	expect(extra.at(-1)).toMatchObject({ id: 'TvRecapCard', surfaces: ['tv'] });
});

test('DS-25: two files for one component are an error', () => {
	expect(() => buildSections({ '/a/C2.gallery.svelte': mod('C2'), '/b/C2.gallery.svelte': mod('C2') })).toThrow(/C2/);
});

test('DS-25, DL-BLD-08: app parts show at 390 / 1280, TV parts only in the 960 × 540 frame', () => {
	expect([FRAMES.phone.width, FRAMES.wide.width]).toEqual([390, 1280]);
	expect([FRAMES.tv.width, FRAMES.tv.height]).toEqual([960, 540]);
	const all = buildSections({ 'a.gallery.svelte': mod('C8'), 'b.gallery.svelte': mod('C11', ['tv']) });
	const at = (frame: string) => sectionsFor(all, parseFrameParams(new URLSearchParams({ frame })));
	for (const f of ['phone', 'wide']) {
		expect(at(f).map((s) => s.id)).toContain('C8');
		expect(at(f).map((s) => s.id)).not.toContain('C11');
	}
	expect(at('tv').map((s) => s.id)).toContain('C11');
	expect(at('tv').map((s) => s.id)).not.toContain('C8');
});

test('ENC-ADMA-004: an admin section shows in an app frame only when asked for by id, never in a guest frame', () => {
	const all = buildSections({ 'a.gallery.svelte': mod('C8'), 'b.gallery.svelte': mod('AdminParts', ['admin']) });
	const at = (q: Record<string, string>) => sectionsFor(all, parseFrameParams(new URLSearchParams(q))).map((s) => s.id);
	for (const frame of ['phone', 'wide']) {
		expect(at({ frame })).toContain('C8');
		expect(at({ frame })).not.toContain('AdminParts');
		expect(at({ frame, section: 'AdminParts' })).toEqual(['AdminParts']);
	}
	expect(at({ frame: 'tv', section: 'AdminParts' })).toEqual([]);
});

test('DS-25: the frame query round-trips every toggle, and unknown values fall back', () => {
	const p = { frame: 'tv', phase: 'late', reduceMotion: true, section: 'C11' } as const;
	expect(parseFrameParams(new URLSearchParams(frameQuery(p)))).toEqual(p);
	expect(frameQuery(p)).not.toContain('text=');
	expect(parseFrameParams(new URLSearchParams('frame=x&text=130&phase=y&motion=z'))).toEqual({
		frame: 'phone',
		phase: 'peak',
		reduceMotion: false,
		section: null
	});
});

test('DS-25: the frame finds section files with one import.meta.glob over src/lib', () => {
	const src = readFileSync(join(CORE, 'src/lib/gallery/enc/Frame.svelte'), 'utf8');
	expect(src).toContain("import.meta.glob<SectionModule>('/src/lib/**/*.gallery.svelte')");
});

test('#2898: each section file is found by its own meta id, so a one-section frame loads only that file', () => {
	const files = [...new Bun.Glob('src/lib/**/*.gallery.svelte').scanSync({ cwd: CORE })];
	const sources = Object.fromEntries(files.map((f) => [`/${f}`, readFileSync(join(CORE, f), 'utf8')]));
	expect(files.length).toBeGreaterThan(0);
	for (const [path, src] of Object.entries(sources)) {
		const id = /\bid: '([^']+)'/.exec(src)?.[1];
		expect(id, path).toBeDefined();
		expect(filesClaiming(sources, id!), path).toEqual([path]);
	}
	expect(filesClaiming(sources, 'C999')).toEqual([]);
});

test('#2898: only the meta line counts, and two files claiming one id are both returned', () => {
	const meta = (id: string) =>
		`<script module>\n\texport const meta: SectionMeta = { id: '${id}', title: 'x', surfaces: ['app'] };\n</script>`;
	const sources = {
		'/a.gallery.svelte': meta('C8'),
		'/b.gallery.svelte': `${meta('C9')}\n<Thing id: 'C8' />`,
		'/c.gallery.svelte': meta('C8')
	};
	expect(filesClaiming(sources, 'C8')).toEqual(['/a.gallery.svelte', '/c.gallery.svelte']);
	expect(filesClaiming(sources, 'C9')).toEqual(['/b.gallery.svelte']);
});

test('#5096: the picker offers every DUE id, then each other claimed id once, admin-only ones included', () => {
	const meta = (id: string, s = 'app') =>
		`<script module>\n\texport const meta: SectionMeta = { id: '${id}', title: 'x', surfaces: ['${s}'] };\n</script>`;
	const ids = sectionIds({
		'/z.gallery.svelte': meta('TV-parts', 'tv'),
		'/a.gallery.svelte': meta('AdminParts', 'admin'),
		'/c8.gallery.svelte': meta('C8'),
		'/twin.gallery.svelte': meta('AdminParts', 'admin')
	});
	expect(ids.slice(0, DUE.length)).toEqual(DUE.map((d) => d.id));
	expect(ids.slice(DUE.length)).toEqual(['AdminParts', 'TV-parts']);
});
