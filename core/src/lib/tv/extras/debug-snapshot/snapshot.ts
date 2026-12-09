// #2204: `window.__encoreDebug`, for the Android shell's debug builds only (`?shell=android&debug=1`). Loaded with a
// dynamic import() by TvApp, so the base `/tv` chunk carries none of it (tv-bundle denies a static one). Read-only: it
// reports the page's own numbers to its own window, no names, codes, titles or ids, and changes nothing.
import { DRIFT_WINDOW_MS, probe, tvHints, type DebugHints } from '../../debug';
import { audioClock, latencyHintNow } from '../../clock';
import { motion } from '$lib/design/motion';

export type DebugState = 'attract' | 'lobby' | 'song' | 'paused' | 'ended' | 'other';

/** What the page knows now: its screen (T-01..) and the song's own state (`tv.now.state`), either null. */
export interface DebugRead {
	screen: string | null;
	nowState: string | null;
	/** The live-update rate in effect, per second. */
	uiHz: number;
}

/** The screen as #2204's six states. */
export function stateOf({ screen, nowState }: Pick<DebugRead, 'screen' | 'nowState'>): DebugState {
	if (screen === 'T-01') return 'attract';
	if (screen === 'T-02') return 'lobby';
	if (screen === 'T-12') return 'ended';
	if (screen === 'T-03' || screen === 'T-04') return nowState === 'paused' ? 'paused' : 'song';
	return 'other';
}

/** The rolling max of |lyric − audio| over the last `DRIFT_WINDOW_MS`, or undefined with no sample in it. */
export function driftMax(samples: readonly (readonly [number, number])[], now: number): number | undefined {
	let max: number | undefined;
	for (const [at, ms] of samples) if (at >= now - DRIFT_WINDOW_MS) max = Math.max(max ?? 0, Math.abs(ms));
	return max === undefined ? undefined : Math.round(max);
}

type Ctx = { state: string; sampleRate?: number; baseLatency?: number; outputLatency?: number } | null;

export interface SnapshotDeps {
	read: () => DebugRead;
	ctx: () => Ctx;
	latencyHint: () => AudioContextLatencyCategory | number;
	hints: () => Readonly<DebugHints>;
	reducedMotion: () => boolean;
	count: (selector: string) => number;
	now: () => number;
}

const browser = (read: () => DebugRead): SnapshotDeps => ({
	read,
	ctx: () => audioClock.peek() as Ctx,
	latencyHint: latencyHintNow,
	hints: tvHints,
	reducedMotion: () => motion.reduced,
	count: (s) => document.querySelectorAll(s).length,
	now: () => performance.now()
});

/** The snapshot, a plain object of numbers and short strings; a field Encore can't fill is left out. */
export function snapshot(d: SnapshotDeps): Record<string, unknown> {
	const r = d.read();
	const ctx = d.ctx();
	const fin = (n: number | undefined) => (typeof n === 'number' && Number.isFinite(n) ? n : undefined);
	const drift = driftMax(probe.drift, d.now());
	return {
		state: stateOf(r),
		audio: {
			state: ctx?.state ?? 'none',
			sampleRate: fin(ctx?.sampleRate),
			baseLatency: fin(ctx?.baseLatency),
			outputLatency: fin(ctx?.outputLatency),
			latencyHint: d.latencyHint(),
			contexts: ctx ? 1 : 0
		},
		...(drift !== undefined && { clockDriftMs: drift }),
		viz: probe.viz ? { enabled: true, ...probe.viz } : { enabled: false },
		lyricRenders: probe.lyricRenders,
		ws: { msgsIn: probe.msgsIn, msgsOut: probe.msgsOut, reconnects: Math.max(0, probe.opens - 1) },
		uiUpdates: probe.uiUpdates,
		// shortcut: inline `will-change` only (the TV's CSS sets none today); a computed-style walk of every element
		// would blow the 0.5 ms budget. Upgrade if a stylesheet starts setting it.
		layers: d.count('[style*="will-change"]'),
		reactionsOnScreen: d.count('[data-cheer]'),
		// The hints in effect, so the shell can confirm one was applied.
		hints: { ...d.hints(), uiHz: r.uiHz, reduceMotion: d.reducedMotion() }
	};
}

/** Defines `window.__encoreDebug`; returns its removal. */
export function installDebug(read: () => DebugRead, deps: SnapshotDeps = browser(read)): () => void {
	const w = globalThis as { __encoreDebug?: unknown };
	w.__encoreDebug = Object.freeze({ version: 1, snapshot: () => snapshot(deps) });
	return () => delete w.__encoreDebug;
}
