// A-26 Banned songs (#2282): what the page decides off D-49's data. Pure, so the unit tests pin it.
import { BUILTIN_BAN, banKey, type Song } from '$lib/contract';

/** A search result's end: Ban, the Banned chip, or the locked Built in chip (spec §5). */
export type BanEnd = 'ban' | 'banned' | 'builtin';

export function banEnd(song: Pick<Song, 'banned' | 'shame'>): BanEnd {
	if (!song.banned) return 'ban';
	return song.shame === 'builtin' ? 'builtin' : 'banned';
}

/** §7, §11 (#4905): a ban made, or already there (`duplicate`), marks every hit with its key Banned, so a live and a
 *  studio take of one song both say so. */
export function markBanned(hits: readonly Song[], key: string): Song[] {
	const shame = key === BUILTIN_BAN.key ? 'builtin' : 'custom';
	return hits.map((h) => (banKey(h.title, h.artist) === key ? { ...h, banned: true, shame } : h));
}

/** Add line (§6): trimmed; null when there is nothing to send (empty, or already in the pool). */
export function withLine(lines: readonly string[], typed: string): string[] | null {
	const line = typed.trim();
	if (!line || lines.includes(line)) return null;
	return [...lines, line];
}
