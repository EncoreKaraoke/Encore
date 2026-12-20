// G-11 Surprise me: the pure parts (asking the server for a pick, and the offline pick), unit-tested once.
import type { Song } from '$lib/contract';
import { request } from '$lib/party/api';
import type { Connection } from '$lib/party/store.svelte';

/** A pick, or why there is none: `empty` is D-36's `song: null` (fewer than 3 qualify), `error` anything else. */
export type SurprisePick = { song: Song } | { empty: true } | { error: true };

/** D-36: one ready song that isn't on stage, in the line, yours, sung tonight, or `not`. `seed`, the page's own
 *  `?seed=` (the parity suite's, honoured only by a fixture build), makes it repeatable (G-11 §6, #4961). */
export async function fetchPick(not: string | null, signal?: AbortSignal, seed?: string | null): Promise<SurprisePick> {
	const q = Object.entries({ not, seed })
		.filter(([, v]) => v)
		.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
		.join('&');
	const res = await request<{ song: Song | null }>(`/api/room/surprise${q ? `?${q}` : ''}`, {
		method: 'GET',
		signal
	});
	if (!res.ok) return { error: true };
	return res.data.song ? { song: res.data.song } : { empty: true };
}

/** What Another shows: the new pick, except that "too few" while a card shows keeps that card. D-36 counts the
 *  showing song out of the pool, so in a library of exactly 3 the server's `song: null` means "no other", not "none". */
export const afterAnother = (shown: SurprisePick | null, got: SurprisePick): SurprisePick =>
	'empty' in got && shown && 'song' in shown ? shown : got;

/** Whether the sheet asks for a pick now (#5968): never while the phone is still connecting (the cached shelf may not
 *  be in yet), its first pick once past that, and once more when it comes online holding only an offline "too few". */
export function shouldAsk(pick: SurprisePick | null, fromServer: boolean, connection: Connection): boolean {
	if (connection === 'connecting') return false;
	if (pick === null) return true;
	return connection === 'online' && !fromServer && 'empty' in pick;
}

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
