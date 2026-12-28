// Between's after-song cheers (next-gen tv.md §2, DL-BLD-330, AT-TV-07): for ~3 s after a song the visual box shows the
// song's cheer total and a burst of `min(32, 8 + total ÷ 10)` icons, wider and brighter from 100.

/** How long the count holds the visual box after the song ends, before the QR settles back. */
export const AFTER_SONG_MS = 3_000;
/** From this total the burst spreads further and the count glows twice (`.cheers.big`). */
export const BIG_FROM = 100;

export type BurstKind = 'clap' | 'love' | 'fire' | 'star';
const KINDS: readonly BurstKind[] = ['clap', 'love', 'fire', 'star'];

export interface BurstIcon {
	kind: BurstKind;
	/** Where its centre lands, in rem from the count's centre; the animation only brings it there. */
	x: number;
	y: number;
	/** Its start, so the icons don't leave as one. */
	delayMs: number;
}

/** #6277: the burst lands between the count and the visual box's edge, so no icon covers the words or crosses the
 *  divider. Half sizes in rem (the TV has one text size, #5857): the 15 rem box (its 24.6 rem height less a little), a
 *  2.5 rem icon and a quarter rem clear of anything, the count's digits at the sign size, the "cheers" label, and the
 *  two of them stacked. */
const BOX_HALF = { x: 7.5, y: 12 };
const ICON_HALF = 1.25;
const CLEAR = 0.25;
const DIGIT_HALF = 1.41;
const LABEL_HALF = 2.45;
const TEXT_HALF_Y = 4.55;
/** The least run a ray needs between the words and the box edge to hold its icon. */
const ROOM = 1.5;

/** How many icons a total throws: 23 → 10, 312 → 32. */
export const burstCount = (total: number): number => Math.min(32, 8 + Math.floor(Math.max(0, total) / 10));

/** A small fixed hash per index, so a reload draws the same burst (the prototype's md5 bytes, in spirit). */
function bytes(i: number): [number, number, number] {
	let h = Math.imul(i + 1, 0x9e3779b1) >>> 0;
	h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
	h = (h ^ (h >>> 13)) >>> 0;
	return [h & 0xff, (h >>> 8) & 0xff, (h >>> 16) & 0xff];
}

/** How far a ray from the centre at `deg` runs before it leaves a `hx` by `hy` half-size box. */
const exit = (deg: number, hx: number, hy: number): number => {
	const rad = (deg * Math.PI) / 180;
	return Math.min(hx / Math.abs(Math.cos(rad)), hy / Math.abs(Math.sin(rad)));
};

/** The burst for a total: icons spread round the count, each on its own ray, at its own distance and start, past the
 *  words and inside the box. A big total reaches further out. Empty with no cheers. */
export function burstOf(total: number): BurstIcon[] {
	if (total <= 0) return [];
	const n = burstCount(total);
	const pad = ICON_HALF + CLEAR;
	const words = { x: Math.max(String(Math.floor(total)).length * DIGIT_HALF, LABEL_HALF) + pad, y: TEXT_HALF_Y + pad };
	const box = { x: BOX_HALF.x - pad, y: BOX_HALF.y - pad };
	const [lo, hi] = total >= BIG_FROM ? [0.3, 0.9] : [0.1, 0.6];
	// The whole degrees whose ray has ROOM between the words and the box edge: the icons share them out evenly, so a wide
	// count's burst spreads above and below it rather than stacking in the thin side strips.
	const open = Array.from({ length: 360 }, (_, deg) => deg).filter(
		(deg) => exit(deg, box.x, box.y) - exit(deg, words.x, words.y) >= ROOM
	);
	const rays = open.length ? open : [90, 270];
	const slot = rays.length / n;
	return Array.from({ length: n }, (_, i) => {
		const [a, r, d] = bytes(i);
		const deg = rays[Math.floor(i * slot + ((a % 10) / 10) * 0.6 * slot) % rays.length]!;
		const inner = exit(deg, words.x, words.y);
		const dist = inner + (lo + ((r % 11) / 10) * (hi - lo)) * Math.max(0, exit(deg, box.x, box.y) - inner);
		const rad = (deg * Math.PI) / 180;
		const at = (v: number) => Math.round(v * 100) / 100;
		return {
			kind: KINDS[i % KINDS.length]!,
			x: at(Math.cos(rad) * dist),
			y: at(Math.sin(rad) * dist),
			delayMs: d % 300
		};
	});
}

/** How long the after-song moment has left at `now`, in ms; null once it's over, or for a song that didn't end sung. */
export function afterSongLeft(
	last: { endedAt: string; skipped: boolean } | undefined,
	now: number,
	ms = AFTER_SONG_MS
): number | null {
	if (!last || last.skipped) return null;
	const left = Date.parse(last.endedAt) + ms - now;
	return Number.isFinite(left) && left > 0 ? left : null;
}
