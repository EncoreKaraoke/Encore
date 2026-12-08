// The old thumbnail cache's names. Nothing writes `derived/thumbs/` now that `/api/thumb` is gone (#3838);
// retention and a song's delete still resolve these refs, so a box upgraded with cached covers clears them.

import { derivedDir } from './paths';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

// The thumb cache is DERIVED — regenerable, and therefore the first thing safe to evict.
export const THUMB_DIR = () => join(derivedDir(), 'thumbs');

/** Stable, collision-resistant, filesystem-safe cache filename for a remote thumbnail URL. */
export function thumbKey(url: string): string {
	// SHA-256 hex: deterministic across restarts + collision-resistant, unlike the 64-bit seeded
	// Bun.hash, which could map two videos' thumbnails to the same cache file.
	const h = createHash('sha256').update(url).digest('hex').slice(0, 32);
	const ext = url.match(/\.(jpg|jpeg|png|webp)(\?|$)/i)?.[1]?.toLowerCase() ?? 'jpg';
	return `${h}.${ext}`;
}

/** The cached image as a media ref, so retention can count and evict it and a delete removes it (XR-MED-03). */
export function thumbRef(url: string): string {
	return `derived/thumbs/${thumbKey(url)}`;
}

const THUMB_REF = /^derived\/thumbs\/([0-9a-f]{32}\.(?:jpg|jpeg|png|webp))$/;
/** A `thumbRef`'s file on disk, else null. The public media route refuses this folder (`safeMediaPath`), so
 *  retention resolves its own refs here, by the key's exact shape. */
export function thumbFileOf(ref: string): string | null {
	const name = THUMB_REF.exec(ref)?.[1];
	return name ? join(THUMB_DIR(), name) : null;
}
