// T-14's copy clock (screens/tv/T-14 §4, D-21): the words follow the main TV's relayed position (`tv:clock`) over the
// room's playhead, and the "Catching up..." chip shows while the two stay more than 300 ms apart.
// See docs/FRONTEND.md#t-14-copy-words-only.
import type { TvClock } from '../copy-clock';
import { SEEK_OVER_SEC, TRIM_OVER_SEC } from '../copy-clock';
import type { SongClock } from './lyricsEngine';

/** An error under `SEEK_OVER_SEC` but over `TRIM_OVER_SEC` that holds one sign this long is the clock's own, and the
 *  words take it: the room's playhead runs from the song's start a beat before the TV's audio does, so a copy on it
 *  was 40 to 100 ms early all through the opening (#4226). A frame's jitter changes sign, so it never gets there. */
export const SETTLE_MS = 500;

/** Drift over this, held for `DRIFT_ON_MS`, shows the chip; under it for `DRIFT_OFF_MS` takes it away. Shorter than
 *  §4's "1 s" so §11's budgets (on within 1.2 s, off within 1 s) hold with a relayed frame (~250 ms) and a check
 *  (100 ms) of latency on top. */
export const DRIFT_SHOW_MS = 300;
export const DRIFT_ON_MS = 800;
export const DRIFT_OFF_MS = 600;
/** With no new `tv:clock` for this long (the main TV went), the copy holds its line. */
export const CLOCK_HOLD_MS = 5000;

export interface Relayed {
	clock: TvClock;
	/** This page's clock when it came. */
	at: number;
}

export interface FollowDeps {
	/** The room's playhead (T-04's `playheadClock`). */
	base: SongClock;
	relayed: () => Relayed | null;
	turnId: () => string | null;
	/** Core's monotonic clock now, ms (`serverClock.core`). */
	core: () => number;
	/** This page's clock now, ms. */
	page: () => number;
}

export type FollowClock = SongClock & {
	/** The room's playhead minus the TV's, ms; null with no fresh clock for this turn. */
	driftMs(): number | null;
	/** Re-reads the relayed clock; true when the words jumped to it (more than 100 ms), so the engine re-anchors. */
	take(): boolean;
};

export function createFollowClock(d: FollowDeps): FollowClock {
	let offset = 0;
	let held: number | null = null;
	// A small error's sign, and since when (this page's clock) it has held.
	let small: { sign: number; since: number } | null = null;

	const fresh = (): Relayed | null => {
		const r = d.relayed();
		return r && r.clock.entryId === d.turnId() && d.page() - r.at <= CLOCK_HOLD_MS ? r : null;
	};
	const tvSec = (r: Relayed) => r.clock.positionSec + (d.core() - r.clock.serverAt) / 1000;
	const stale = () => {
		const r = d.relayed();
		return !!r && r.clock.entryId === d.turnId() && d.page() - r.at > CLOCK_HOLD_MS;
	};

	return {
		songSec() {
			if (held !== null) return held;
			return d.base.songSec() + offset;
		},
		get playing() {
			return held === null && d.base.playing;
		},
		driftMs() {
			const r = d.base.playing ? fresh() : null;
			return r ? (d.base.songSec() - tvSec(r)) * 1000 : null;
		},
		take() {
			if (stale()) {
				held ??= d.base.songSec() + offset;
				return false;
			}
			const wasHeld = held !== null;
			held = null;
			const r = fresh();
			const target = r && d.base.playing ? tvSec(r) - d.base.songSec() : 0;
			const error = target - offset;
			if (!wasHeld && Math.abs(error) <= SEEK_OVER_SEC) {
				if (Math.abs(error) <= TRIM_OVER_SEC) {
					small = null;
					return false;
				}
				const sign = Math.sign(error);
				if (small?.sign !== sign) small = { sign, since: d.page() };
				if (d.page() - small.since < SETTLE_MS) return false;
			}
			small = null;
			offset = target;
			return true;
		}
	};
}

/** The chip's state from the drift, read at each check: on after `DRIFT_ON_MS` over, off after `DRIFT_OFF_MS` under or
 *  at once when the drift is unknown. Calls `onChange` only when it flips. */
export function createDriftWatch(onChange: (on: boolean) => void) {
	let on = false;
	let since: number | null = null;
	return (driftMs: number | null, now: number) => {
		const over = driftMs !== null && Math.abs(driftMs) > DRIFT_SHOW_MS;
		if (driftMs === null) {
			since = null;
			if (on) onChange((on = false));
			return;
		}
		if (over === on) return void (since = null);
		since ??= now;
		if (now - since >= (over ? DRIFT_ON_MS : DRIFT_OFF_MS)) {
			since = null;
			onChange((on = over));
		}
	};
}
