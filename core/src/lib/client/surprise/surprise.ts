// G-11 Surprise me: the pure parts (asking the server for a pick, and the offline pick), unit-tested once.
import type { ApiError, ApiOk, Song } from '$lib/contract';

/** A pick, or why there is none: `empty` is D-36's 404 (fewer than 3 qualify), `error` anything else. */
export type SurprisePick = { song: Song } | { empty: true } | { error: true };

/** D-36: one ready song that isn't on stage, in the line, yours, sung tonight, or `not`. */
export async function fetchPick(not: string | null, signal?: AbortSignal): Promise<SurprisePick> {
	try {
		const res = await fetch(`/api/room/surprise${not ? `?not=${encodeURIComponent(not)}` : ''}`, { signal });
		if (res.status === 404) return { empty: true };
		const body = (await res.json()) as ApiOk<{ song: Song }> | ApiError;
		return body.ok ? { song: body.data.song } : { error: true };
	} catch {
		return { error: true };
	}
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
