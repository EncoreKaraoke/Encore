// T-04's read of a turn's LyricDoc (#3837). A blip, a core restart or a 5xx at a song's start must not cost the song
// its lyrics, so every answer but a 404 is tried again, with backoff, for as long as the turn is on stage.
import type { LyricDoc } from '$lib/contract';

/** The waits before each retry, in ms; past the last, it keeps that one. */
export const LYRICS_RETRY_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;

export interface ReadLyrics {
	/** The turn left the stage (or the stage unmounted): stop, and answer nothing. */
	gone: () => boolean;
	/** Waits `ms`, or less when the stage asks for a retry now (the socket came back). */
	wait: (ms: number) => Promise<void>;
	fetch?: typeof fetch;
}

/** The doc; `'none'` when the song has none (a 404, or a doc that isn't JSON); `null` once `gone`. */
export async function readLyricDoc(src: string, { gone, wait, fetch: get = fetch }: ReadLyrics) {
	for (let attempt = 0; !gone(); attempt++) {
		const res = await get(src).catch(() => null);
		if (gone()) return null;
		if (res?.status === 404) return 'none';
		if (res?.ok) return ((await res.json().catch(() => null)) as LyricDoc | null) ?? 'none';
		await wait(LYRICS_RETRY_MS[Math.min(attempt, LYRICS_RETRY_MS.length - 1)]!);
	}
	return null;
}
