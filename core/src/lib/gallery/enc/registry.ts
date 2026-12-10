// The /components/enc gallery's section list (A-03, DS-25). Section files are found by `import.meta.glob` in
// Frame.svelte; this module stays glob-free so the unit tests and the component tests (DS-010) can read it.
import type { Component } from 'svelte';

/** `admin`: an admin part (00-shell §6), shown in the app frames only when asked for by id, so a guest frame never
 *  carries admin copy (AR-37a). */
export type Surface = 'app' | 'tv' | 'admin';
export interface SectionMeta {
	/** The anchor, e.g. `C8` or `SongArt`: one file per id. */
	id: string;
	title: string;
	/** `app` renders at 390 / 1280; `tv` only in the 960 × 540 frame (DL-BLD-08). */
	surfaces: Surface[];
}
export interface SectionModule {
	default: Component;
	meta: SectionMeta;
}
export interface Section extends SectionMeta {
	component: Component | null;
}

/** Due at GATE-2 (DL-BLD-05): C1–C16 with their C-sections, plus the sub-parts DS-25 names. */
export const DUE: readonly { id: string; title: string }[] = [
	{ id: 'C1', title: 'Now bar' },
	{ id: 'C1b', title: 'Drawer and side panel' },
	{ id: 'C1c', title: 'NowCard' },
	{ id: 'C1d', title: 'PlaybackRow' },
	{ id: 'C1f', title: 'RoomRow and RoomSheet' },
	{ id: 'C2', title: 'Song card' },
	{ id: 'C3', title: 'Shelf' },
	{ id: 'C4', title: 'Browse tile' },
	{ id: 'C5', title: 'Search field and code input' },
	{ id: 'C6', title: 'Line row' },
	{ id: 'C7', title: 'Singer chip and bubbles' },
	{ id: 'C8', title: 'Buttons' },
	{ id: 'C9', title: 'Sheet, Confirm, Toast' },
	{ id: 'C10', title: 'Cheer control' },
	{ id: 'C11', title: 'TV lyric stage' },
	{ id: 'C12', title: 'Host control strip' },
	{ id: 'C13', title: 'Settings row' },
	{ id: 'C14', title: 'QR block' },
	{ id: 'C15', title: 'Chips and tags' },
	{ id: 'C16', title: 'Shared states' },
	{ id: 'SongArt', title: 'SongArt' },
	{ id: 'Tag', title: 'Tag' },
	{ id: 'FilterChips', title: 'FilterChips' },
	{ id: 'SlotPicker', title: 'SlotPicker' },
	{ id: 'EmptyCard', title: 'EmptyCard' },
	{ id: 'MomentShell', title: 'MomentShell' },
	{ id: 'ConnectionBanner', title: 'ConnectionBanner' },
	{ id: 'Skeletons', title: 'Skeletons' },
	{ id: 'AlertPlates', title: 'Alert plates' },
	{ id: 'KeyStepper', title: 'KeyStepper' },
	{ id: 'GuideSwitch', title: 'GuideSwitch' }
];

/** Frame sizes in CSS px (DS-25): phone and wide for app parts, the one TV frame for TV parts. */
export const FRAMES = {
	phone: { surface: 'app', width: 390, height: 844 },
	wide: { surface: 'app', width: 1280, height: 800 },
	tv: { surface: 'tv', width: 960, height: 540 }
} as const satisfies Record<string, { surface: Surface; width: number; height: number }>;
export type FrameName = keyof typeof FRAMES;

export const PHASES = ['warmup', 'peak', 'late'] as const;
export type Phase = (typeof PHASES)[number];
/** Text 100 / 130 % on app frames, font scale 1.0 / 1.3 on the TV frame: both reach the page as `html[data-text]`. */
export const TEXT_SIZES = [100, 130] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/**
 * The gallery's sections: one per glob entry, DUE ids first in DUE order, then any other registry part by id.
 * A DUE id with no file yet is a pending section (`component: null`), so adding the file needs no other edit.
 */
export function buildSections(modules: Record<string, SectionModule>): Section[] {
	const byId = new Map<string, Section>();
	for (const [path, mod] of Object.entries(modules)) {
		const { id } = mod.meta;
		if (byId.has(id)) throw new Error(`gallery: two section files claim ${id} (${path})`);
		byId.set(id, { ...mod.meta, component: mod.default });
	}
	// A pending section shows in every frame: its surface is not known until its file lands.
	const due = DUE.map((d): Section => byId.get(d.id) ?? { ...d, surfaces: ['app', 'tv'], component: null });
	const dueIds = new Set(DUE.map((d) => d.id));
	const extra = [...byId.values()].filter((s) => !dueIds.has(s.id)).sort((a, b) => a.id.localeCompare(b.id));
	return [...due, ...extra];
}

export interface FrameParams {
	frame: FrameName;
	text: TextSize;
	phase: Phase;
	reduceMotion: boolean;
	section: string | null;
}

/** Reads the frame route's query; anything unknown falls back to phone, 100 %, peak, motion on. */
export function parseFrameParams(q: URLSearchParams): FrameParams {
	const frame = q.get('frame');
	const phase = q.get('phase');
	return {
		frame: frame === 'wide' || frame === 'tv' ? frame : 'phone',
		text: q.get('text') === '130' ? 130 : 100,
		phase: PHASES.find((p) => p === phase) ?? 'peak',
		reduceMotion: q.get('motion') === 'reduce',
		section: q.get('section')
	};
}

export function frameQuery(p: FrameParams): string {
	const q = new URLSearchParams({ frame: p.frame, text: String(p.text), phase: p.phase });
	if (p.reduceMotion) q.set('motion', 'reduce');
	if (p.section) q.set('section', p.section);
	return q.toString();
}

/** The section files whose `meta` names `id`, read from their source: a frame asked for one section loads only those,
 *  not every file and its imports. Each file states its meta on one line (`export const meta … = { id: '…', …`). */
export function filesClaiming(sources: Record<string, string>, id: string): string[] {
	return Object.entries(sources)
		.filter(([, src]) => metaId(src) === id)
		.map(([path]) => path);
}
const metaId = (src: string) => /export const meta\b[^\n]*\bid: '([^']+)'/.exec(src)?.[1];

/** Every section id the picker offers, in the gallery's order (DUE first, then the rest by id), read from the
 *  sources so a non-DUE or admin-only section can be asked for by name (#5096). */
export function sectionIds(sources: Record<string, string>): string[] {
	const dueIds = new Set(DUE.map((d) => d.id));
	const extra = Object.values(sources)
		.map(metaId)
		.filter((id): id is string => !!id && !dueIds.has(id))
		.sort((a, b) => a.localeCompare(b));
	return [...DUE.map((d) => d.id), ...new Set(extra)];
}

/** The sections a frame shows: those for its surface, or the one asked for when it has that surface. */
export function sectionsFor(all: Section[], p: FrameParams): Section[] {
	const surface = FRAMES[p.frame].surface;
	return all.filter(
		(s) =>
			(s.surfaces.includes(surface) && (p.section === null || s.id === p.section)) ||
			(surface === 'app' && s.surfaces.includes('admin') && s.id === p.section)
	);
}
