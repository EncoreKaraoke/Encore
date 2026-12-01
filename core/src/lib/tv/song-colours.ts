// Song colours (proposal 31): the worker's `derived/visual/{id}.json` record, read on the lyrics' own clock.
// docs/FRONTEND.md#the-visualizer-stage, docs/arch/05-worker.md §3.2.

export interface SongVisual {
	binMs: number;
	/** 0..255 per bin, the song's loud passages at 255. */
	energy: number[];
	/** Ascending onset times in ms. */
	onsetsMs: number[];
	/** Three stage-tier hex colours, or null for a song with no picture. */
	palette: string[] | null;
}

/** How long an onset's kick takes to fade. */
const KICK_MS = 220;
const HEX = /^#[0-9a-f]{6}$/i;
const numbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => Number.isFinite(n));

/** The record, or null for anything else: it comes off disk, so a bad one degrades to the room's hue, never a throw. */
export function parseSongVisual(v: unknown): SongVisual | null {
	if (!v || typeof v !== 'object') return null;
	const r = v as Record<string, unknown>;
	if (typeof r.binMs !== 'number' || !(r.binMs > 0) || !numbers(r.energy) || !numbers(r.onsetsMs)) return null;
	const palette =
		Array.isArray(r.palette) && r.palette.length === 3 && r.palette.every((c) => typeof c === 'string' && HEX.test(c))
			? (r.palette as string[])
			: null;
	return { binMs: r.binMs, energy: r.energy, onsetsMs: r.onsetsMs, palette };
}

/** The last index with `xs[i] <= x`, or -1. */
function lastAtOrBefore(xs: number[], x: number): number {
	let lo = 0;
	let hi = xs.length - 1;
	let found = -1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (xs[mid]! <= x) {
			found = mid;
			lo = mid + 1;
		} else hi = mid - 1;
	}
	return found;
}

/** 0..1 at `tSec` of the song: the energy between bins, lifted by a kick that peaks on each onset and fades. */
export function swellAt(v: SongVisual | null, tSec: number): number {
	if (!v || v.energy.length === 0) return 0;
	const ms = tSec * 1000;
	const at = ms / v.binMs;
	const i = Math.min(v.energy.length - 1, Math.max(0, Math.floor(at)));
	const j = Math.min(v.energy.length - 1, i + 1);
	const frac = Math.min(1, Math.max(0, at - i));
	const energy = (v.energy[i]! * (1 - frac) + v.energy[j]! * frac) / 255;
	const onset = lastAtOrBefore(v.onsetsMs, ms);
	const since = onset < 0 ? Infinity : ms - v.onsetsMs[onset]!;
	const kick = since < KICK_MS ? (1 - since / KICK_MS) ** 2 : 0;
	return Math.min(1, 0.65 * energy + 0.45 * kick);
}
