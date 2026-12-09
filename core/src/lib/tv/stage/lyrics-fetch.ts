// T-04's read of a turn's LyricDoc (#3837). A blip, a core restart or a 5xx at a song's start must not cost the song
// its lyrics, so every answer but a 404 is tried again, with backoff, for as long as the turn is on stage.
import type { LyricDoc } from '$lib/contract';

/** The waits before each retry, in ms; past the last, it keeps that one. */
export const LYRICS_RETRY_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;

/** How the doc is fetched: `fetch`, or a stand-in (a test, T-03's read ahead). */
export type GetDoc = (src: string, init?: RequestInit) => Promise<Response>;

export interface ReadLyrics {
	/** The turn left the stage (or the stage unmounted): stop, and answer nothing. */
	gone: () => boolean;
	/** Waits `ms`, or less when the stage asks for a retry now (the socket came back). */
	wait: (ms: number) => Promise<void>;
	fetch?: GetDoc;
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

/** A turn's on-stage identity: its id, its song, and the doc's URL (its `?v=`). */
export interface LyricsFor {
	turnId: string;
	songId: string;
	src: string;
}
const keyOf = (f: LyricsFor) => `${f.turnId}\n${f.songId}\n${f.src}`;

/** The one read started ahead (T-03, for the turn it introduces), until T-04 takes it or it is dropped. */
let ahead: { key: string; res: Promise<Response>; stop: AbortController } | null = null;

/** Starts `f`'s read now (T-03's idle time), so T-04's arrival doesn't make the call and the doc may already be in;
 *  it replaces any other. The returned drop ends it unless T-04 took it: the turn changed, or T-03 left for any
 *  screen but T-04 (a skip). */
export function readAhead(f: LyricsFor, get: GetDoc = fetch): () => void {
	dropAhead();
	const stop = new AbortController();
	const res = get(f.src, { signal: stop.signal });
	res.catch(() => {}); // a read nobody takes, or a dropped one, rejects unseen
	const mine = (ahead = { key: keyOf(f), res, stop });
	return () => {
		if (ahead === mine) dropAhead();
	};
}

function dropAhead() {
	ahead?.stop.abort();
	ahead = null;
}

/** The fetch T-04 reads `f`'s doc with: the read started ahead when it is this same turn, song and URL (once), else
 *  `get`. Any other read ahead is dropped. */
export function takeAhead(f: LyricsFor, get: GetDoc = fetch): GetDoc {
	let first = ahead?.key === keyOf(f) ? ahead.res : null;
	if (first) ahead = null;
	else dropAhead();
	return (src, init) => {
		const r = first ?? get(src, init);
		first = null;
		return r;
	};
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
