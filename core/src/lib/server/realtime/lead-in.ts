// DL-OWN-22 (04 TV-78): a song's lead-in, the start of its first sung line in its lyrics file. Read once per file and
// kept in memory, so the intro (`player.ts`) and `Now.firstLineSec` read it at once, never waiting on the store.
// Relative imports only: server.ts reaches this.
import type { Media } from '../../contract/core/types';
import { parseLyricsDoc } from '../../tv/lyrics';
import type { MediaStore } from '../media/store';

type Timed = Pick<Media, 'lyricsRef' | 'lyricsOffsetMs'>;

/** Each lyrics file's first line start in seconds, null while it is read or when it has no timed line. On globalThis,
 *  as the player's stage is: server.ts and the SvelteKit bundle each load their own copy of this module.
 *  shortcut: never evicted; one number per lyrics file, so a night's worth is small. Evict by LRU if a box ever keeps
 *  tens of thousands of songs. */
const firstLines = ((globalThis as Record<symbol, unknown>)[Symbol.for('encore.leadIns')] ??= new Map()) as Map<
	string,
	number | null
>;

/** The first sung line's start for `m` on the song's clock (its own offset applied), or null: no lyrics, no timed
 *  line, or the file not read yet (`warmLeadIn`). */
export function firstLineSec(m: Timed | undefined): number | null {
	const raw = m?.lyricsRef ? firstLines.get(m.lyricsRef) : undefined;
	if (raw == null) return null;
	return Math.max(0, raw + (m!.lyricsOffsetMs ?? 0) / 1000);
}

/** The first line start in a stored lyrics file: the earliest timed line. */
export function firstLineOf(raw: unknown): number | null {
	const starts = (parseLyricsDoc(raw)?.lines ?? []).map((l) => l.start).filter((s) => s !== null);
	return starts.length ? Math.min(...starts) : null;
}

/** Reads `m`'s lyrics file once, so its lead-in is known before its turn's intro. Never throws. */
export async function warmLeadIn(store: Pick<MediaStore, 'get'>, m: Timed | undefined): Promise<void> {
	const ref = m?.lyricsRef;
	if (!ref || firstLines.has(ref)) return;
	firstLines.set(ref, null);
	try {
		const body = await store.get(ref);
		const raw = body ? await new Response(body).json().catch(() => null) : null;
		firstLines.set(ref, firstLineOf(raw));
	} catch {
		// An unreadable file has no lead-in: its turn keeps the count.
	}
}
