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

const CATEGORIES: readonly string[] = ['interactive', 'balanced', 'playback'];
const num = (q: URLSearchParams, key: string): number | null => {
	const raw = q.get(key)?.trim() ?? '';
	const n = raw === '' ? Number.NaN : Number(raw);
	return Number.isFinite(n) ? n : null;
};
const oneOf = (n: number | null, values: readonly number[]) => (n !== null && values.includes(n) ? n : undefined);
const within = (n: number | null, lo: number, hi: number, whole = false) =>
	n !== null && n >= lo && n <= hi && (!whole || Number.isInteger(n)) ? n : undefined;

/** Each `dbg.*` param checked against #2204's range; an invalid one is ignored, never clamped into something else. */
export function parseHints(search: string): DebugHints {
	if (!debugOn(search)) return {};
	const q = new URLSearchParams(search);
	const latency = q.get('dbg.latencyHint')?.trim() ?? '';
	const motion = q.get('dbg.reduceMotion');
	const hints: DebugHints = {
		latencyHint: CATEGORIES.includes(latency)
			? (latency as AudioContextLatencyCategory)
			: within(num(q, 'dbg.latencyHint'), 0.01, 0.5),
		vizFps: oneOf(num(q, 'dbg.vizFps'), [0, 15, 30, 60]),
		vizScale: oneOf(num(q, 'dbg.vizScale'), [0.5, 0.75, 1]),
		reduceMotion: motion === '1' ? true : motion === '0' ? false : undefined,
		uiHz: within(num(q, 'dbg.uiHz'), 1, 10, true),
		reactionsCap: within(num(q, 'dbg.reactionsCap'), 0, 20, true)
	};
	for (const k of Object.keys(hints) as (keyof DebugHints)[]) if (hints[k] === undefined) delete hints[k];
	return hints;
}

let read: { on: boolean; hints: DebugHints } | null = null;
const env = (search: () => string) => (read ??= { on: debugOn(search()), hints: Object.freeze(parseHints(search())) });
const pageSearch = () => globalThis.location?.search ?? '';

/** Read once, at load: later changes to the URL don't move them. */
export const tvDebug = (search: () => string = pageSearch): boolean => env(search).on;
export const tvHints = (search: () => string = pageSearch): Readonly<DebugHints> => env(search).hints;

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
