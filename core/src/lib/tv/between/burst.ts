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
	/** Where it lands: the angle in degrees and the radius in rem; the animation only brings it there. */
	angle: number;
	radius: number;
	/** Its start, so the icons don't leave as one. */
	delayMs: number;
}

/** How many icons a total throws: 23 → 10, 312 → 32. */
export const burstCount = (total: number): number => Math.min(32, 8 + Math.floor(Math.max(0, total) / 10));

/** A small fixed hash per index, so a reload draws the same burst (the prototype's md5 bytes, in spirit). */
function bytes(i: number): [number, number, number] {
	let h = Math.imul(i + 1, 0x9e3779b1) >>> 0;
	h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
	h = (h ^ (h >>> 13)) >>> 0;
	return [h & 0xff, (h >>> 8) & 0xff, (h >>> 16) & 0xff];
}

/** The burst for a total: icons spread round the count, each at its own radius and start. Empty with no cheers. */
export function burstOf(total: number): BurstIcon[] {
	if (total <= 0) return [];
	const n = burstCount(total);
	return Array.from({ length: n }, (_, i) => {
		const [a, r, d] = bytes(i);
		return {
			kind: KINDS[i % KINDS.length]!,
			angle: (i * 360) / n + (a % 14),
			radius: 6 + (r % 3),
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
