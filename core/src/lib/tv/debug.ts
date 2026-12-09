// #2204: the TV debug contract for the Android shell's debug builds. With `?shell=android&debug=1` the page takes the
// `dbg.*` performance hints and, through `./extras/debug-snapshot/snapshot` (a dynamic import, so the base `/tv`
// chunk carries none of it), defines `window.__encoreDebug`. Without both, `tvHints()` is empty and nothing here changes what the page does:
// the counters below are plain adds the snapshot alone reads. See docs/FRONTEND.md#the-tv-debug-contract-2204.
import { onFrame } from './frame';
import type { LatencyHint } from './audio-latency';

/** The hints as read and validated; a key is absent when its param was missing or out of range. */
export interface DebugHints {
	latencyHint?: LatencyHint;
	vizFps?: number;
	vizScale?: number;
	reduceMotion?: boolean;
	uiHz?: number;
	reactionsCap?: number;
}

/** Both params, or nothing: `debug=1` alone (a desktop browser) changes nothing. */
export const debugOn = (search: string): boolean => {
	const q = new URLSearchParams(search);
	return q.get('shell') === 'android' && q.get('debug') === '1';
};

const pageSearch = () => globalThis.location?.search ?? '';
let on: boolean | null = null;
let hints: Readonly<DebugHints> = Object.freeze({});
let hintsRead = false;

/** Read once, at load: later changes to the URL don't move them. */
export const tvDebug = (search: () => string = pageSearch): boolean => (on ??= debugOn(search()));
/** `{}` until `loadHints`, and with debug off. */
export const tvHints = (): Readonly<DebugHints> => hints;

/** With debug on, parses the hints (`extras/debug-snapshot/hints.ts`); `/tv`'s +page.ts awaits it before TvApp mounts. */
export async function loadHints(search: () => string = pageSearch): Promise<void> {
	if (hintsRead || !debugOn(search())) return;
	hintsRead = true;
	// A chunk that fails to load leaves the hints empty: the page as without debug, never an error page.
	const m = await import('./extras/debug-snapshot/hints').catch(() => null);
	if (m) hints = Object.freeze(m.parseHints(search()));
}

/** The page's own counts, monotonic, for the snapshot; the shell computes rates from them. */
export const probe = {
	lyricRenders: 0,
	msgsIn: 0,
	msgsOut: 0,
	opens: 0,
	uiUpdates: 0,
	/** The visualizer drawing now, or null. */
	viz: null as { fps: number; canvasW: number; canvasH: number } | null,
	/** [at ms, lyric − audio ms] samples, kept for `DRIFT_WINDOW_MS`, and only with debug on. */
	drift: [] as [number, number][]
};

export const DRIFT_WINDOW_MS = 10_000;

/** A lyric row's animation against the song clock, in ms (`lyricsEngine`'s `sync`). */
export function noteDrift(ms: number, at?: number): void {
	if (!tvDebug()) return;
	const now = at ?? performance.now();
	const d = probe.drift;
	d.push([now, ms]);
	while (d.length && d[0]![0] < now - DRIFT_WINDOW_MS) d.shift();
}

/** The TV's socket, counted in and out with debug on; the same socket, untouched, without. */
export function watchSocket<S extends { send(data: string): void; addEventListener?: WebSocket['addEventListener'] }>(
	ws: S
): S {
	if (!tvDebug()) return ws;
	ws.addEventListener?.('message', () => probe.msgsIn++);
	const send = ws.send.bind(ws);
	ws.send = (data: string) => {
		probe.msgsOut++;
		send(data);
	};
	return ws;
}

/** #2204's ready mark, on every load: the frame the first real screen is drawn in. */
export const READY_MARK = 'encore:ready';
let marked = false;
export function markReady(): void {
	if (marked) return;
	marked = true;
	onFrame(() => performance.mark(READY_MARK), { once: true });
}
