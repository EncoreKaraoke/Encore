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

/** The doc; `'none'` when the song has none (a 404); `null` once `gone`. A 200 whose body can't be read or parsed (a
 *  connection cut mid-body, a proxy's error page) is a blip like any other, and is tried again. */
export async function readLyricDoc(src: string, { gone, wait, fetch: get = fetch }: ReadLyrics) {
	for (let attempt = 0; !gone(); attempt++) {
		const res = await get(src).catch(() => null);
		if (gone()) return null;
		if (res?.status === 404) return 'none';
		const doc = res?.ok ? ((await res.json().catch(() => null)) as LyricDoc | null) : null;
		if (gone()) return null;
		if (doc) return doc;
		await wait(LYRICS_RETRY_MS[Math.min(attempt, LYRICS_RETRY_MS.length - 1)]!);
	}
	return null;
}

/** The wait between retries, which `now()` cuts short (the socket came back, the page went online, the turn left).
 *  One pending wait at a time, since one read runs per turn. */
export function retryWaiter() {
	let wake: (() => void) | null = null;
	const wait = (ms: number) =>
		new Promise<void>((done) => {
			const timer = setTimeout(end, ms);
			function end() {
				clearTimeout(timer);
				wake = null;
				done();
			}
			wake = end;
		});
	return { wait, now: () => wake?.() };
}
