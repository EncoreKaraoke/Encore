// G-11 Surprise me: the pure parts (asking the server for a pick, and the offline pick), unit-tested once.
import type { Song } from '$lib/contract';
import { request } from '$lib/party/api';

/** A pick, or why there is none: `empty` is D-36's `song: null` (fewer than 3 qualify), `error` anything else. */
export type SurprisePick = { song: Song } | { empty: true } | { error: true };

/** D-36: one ready song that isn't on stage, in the line, yours, sung tonight, or `not`. */
export async function fetchPick(not: string | null, signal?: AbortSignal): Promise<SurprisePick> {
	const res = await request<{ song: Song | null }>(
		`/api/room/surprise${not ? `?not=${encodeURIComponent(not)}` : ''}`,
		{
			method: 'GET',
			signal
		}
	);
	if (!res.ok) return { error: true };
	return res.data.song ? { song: res.data.song } : { empty: true };
}

/** What Another shows: the new pick, except that "too few" while a card shows keeps that card. D-36 counts the
 *  showing song out of the pool, so in a library of exactly 3 the server's `song: null` means "no other", not "none". */
export const afterAnother = (shown: SurprisePick | null, got: SurprisePick): SurprisePick =>
	'empty' in got && shown && 'song' in shown ? shown : got;

/** Offline (§7): the same rules over the cached ready songs, never `not`. Null when nothing qualifies. */
export function pickOffline(
	candidates: Song[],
	busy: ReadonlySet<string>,
	not: string | null,
	random: () => number = Math.random
): Song | null {
	const ok = candidates.filter((s) => s.state === 'ready' && !busy.has(s.id) && s.id !== not);
	return ok.length ? ok[Math.floor(random() * ok.length)]! : null;
}
