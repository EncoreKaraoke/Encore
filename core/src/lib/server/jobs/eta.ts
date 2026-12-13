// How long a song still has to cook, from this room's own history. Pure — the hub reads the
// ledger and hands the rows in. AN ETA IS A CLAIM, so every gap returns null
// rather than a guess: a box with no finished run of a step says nothing about that step, and the card says
// nothing at all.

import type { JobType } from '../../contract';

/** One finished attempt, as the ledger keeps it. */
export interface FinishedRun {
	startedAt: number | null;
	finishedAt: number | null;
	audioSec: number | null;
	engine?: string | null;
	model?: string | null;
}

/** The runs that measure a step on `engine` + `model`: same engine family and the same model. Null-engine steps
 *  (fetch, align) match each other. Nothing matching is no ETA, never another engine's speed. */
export function sameEngine(runs: readonly FinishedRun[], engine: string | null, model: string | null): FinishedRun[] {
	const family = engineFamily(engine);
	return runs.filter((r) => engineFamily(r.engine) === family && (r.model ?? null) === (model ?? null));
}

/** How many recent runs the median is taken over: enough to shrug off one slow song, few enough to follow a
 *  box whose load changed tonight. */
export const ETA_SAMPLE = 10;

/** How many recent runs of a step are read before matching them to the running engine and model. */
export const ETA_WINDOW = 200;

/** The steps a process still has to run after `jobType`, in order. `stems-upgrade` is its own process. */
export function laterSteps(jobType: JobType): JobType[] {
	if (jobType === 'fetch') return ['stems', 'align'];
	if (jobType === 'stems') return ['align'];
	return [];
}

/** Seconds of work per second of audio: the median over `runs`, or null when none is usable. */
export function workPerAudioSec(runs: readonly FinishedRun[]): number | null {
	const rates = runs
		.filter((r) => r.startedAt != null && r.finishedAt != null && r.audioSec != null && r.audioSec > 0)
		.map((r) => (r.finishedAt! - r.startedAt!) / 1000 / r.audioSec!)
		.filter((rate) => Number.isFinite(rate) && rate >= 0)
		.sort((a, b) => a - b);
	if (rates.length === 0) return null;
	const mid = rates.length >> 1;
	return rates.length % 2 ? rates[mid]! : (rates[mid - 1]! + rates[mid]!) / 2;
}

/** Seconds of work per second of audio for a FRESH pick (proposal 45): the median of each step it runs, summed. Null
 *  when any step has no usable run, so a box with no history says nothing rather than a guess. */
export function makeRate(steps: readonly (readonly FinishedRun[])[]): number | null {
	let sum = 0;
	for (const runs of steps) {
		const rate = workPerAudioSec(runs.slice(0, ETA_SAMPLE));
		if (rate == null) return null;
		sum += rate;
	}
	return sum;
}

/** `etaSec` once the running step is past its estimate: the card says "Taking longer than usual" rather than
 *  "under a minute" for as long as it runs. The one negative value, so the wire needs no new field. */
export const ETA_OVERDUE = -1;

/** The minute an overrun may say "under a minute" for: no longer, or the room watches the claim fail. */
const OVERDUE_GRACE_SEC = 60;

/** When a step whose estimate is `expectedSec` becomes OVERDUE: one minute past it, however long the step. */
export function overdueAfterSec(expectedSec: number): number {
	return expectedSec + OVERDUE_GRACE_SEC;
}

/** No step is called hung sooner than this, however quick its history: a short song on a warm box. */
export const OVERRUN_FLOOR_SEC = 600;

/** When a step whose estimate is `expectedSec` is HUNG, not slow: three times its estimate, never under ten
 *  minutes. An engine with no silence limit (demucs-mlx, roformer, the zoo) is stopped here, not at its 1 h
 *  wall clock three attempts over, or the 6 h ceiling. */
export function overrunAfterSec(expectedSec: number): number {
	return Math.max(OVERRUN_FLOOR_SEC, 3 * expectedSec);
}

/**
 * Whole seconds until the song is ready: what is left of the running step, plus every later step in full.
 * Null when the song's length, or any step's rate, is unknown. A small overrun reads 0 ("under a minute") and
 * never stretches the steps after it; past `overdueAfterSec` it is `ETA_OVERDUE`.
 */
export function etaSec(opts: {
	audioSec: number | null | undefined;
	elapsedSec: number;
	current: number | null;
	later: readonly (number | null)[];
}): number | null {
	const { audioSec, elapsedSec, current, later } = opts;
	if (audioSec == null || !(audioSec > 0) || current == null || later.some((r) => r == null)) return null;
	const expected = current * audioSec;
	const elapsed = Math.max(0, elapsedSec);
	if (elapsed > overdueAfterSec(expected)) return ETA_OVERDUE;
	const left = Math.max(0, expected - elapsed);
	return Math.round(left + later.reduce<number>((sum, r) => sum + r! * audioSec, 0));
}

/** One song the box is making, in dispatch order: a running one carries its `etaSec` (`leftSec`, `ETA_OVERDUE` or
 *  null), a queued one the work its steps still take (`makeSec`, null when any step's rate or its length is unknown). */
export type BoxSong = { songId: string; leftSec: number | null } | { songId: string; makeSec: number | null };

/** #5160: seconds until each song is ready, the jobs ahead of it on the box's `slots` included. A slot whose end is
 *  unknown (no history, a song past its estimate) takes no song while a known slot frees; with none left, the rest
 *  are null. A figure is a ceiling: an unknown slot freeing sooner only starts a song sooner.
 *  shortcut: fetch's own lane isn't counted apart; upgrade if laned boxes' queued figures run long. */
export function readyInSec(songs: readonly BoxSong[], slots: number): Map<string, number | null> {
	const out = new Map<string, number | null>();
	const free: number[] = [];
	for (const s of songs) {
		if (!('leftSec' in s)) continue;
		const left = s.leftSec != null && s.leftSec >= 0 ? s.leftSec : Infinity;
		out.set(s.songId, Number.isFinite(left) ? left : null);
		free.push(left);
	}
	while (free.length < slots) free.push(0);
	if (free.length === 0) free.push(Infinity); // no slot at all: nothing queued can say when
	for (const s of songs) {
		if (!('makeSec' in s)) continue;
		free.sort((a, b) => a - b);
		const at = s.makeSec == null ? Infinity : free[0]! + s.makeSec;
		free[0] = at;
		out.set(s.songId, Number.isFinite(at) ? Math.round(at) : null);
	}
	return out;
}

/** #5160: a ready time in whole minutes, at least 1: the phone's line and T-05 say the same number, and a turn's
 *  delta goes out only when its minute changes. */
export const readyMinutes = (sec: number): number => Math.max(1, Math.round(sec / 60));

/** A queued song's promised ready time, and how many songs were ahead of it when it was made. */
export interface ReadyPromise {
	at: number;
	ahead: number;
}

/** #5160: a QUEUED song is overdue a minute past the time it was given. The promise only moves earlier, so a slowing
 *  box can't hide the miss; it starts over when more songs are ahead than when it was made (the line moved it back). */
export function promiseOf(
	prev: ReadyPromise | undefined,
	figure: { sec: number | null; ahead: number },
	now: number
): { promise: ReadyPromise | undefined; overdue: boolean } {
	const fresh = figure.sec == null ? undefined : { at: now + figure.sec * 1000, ahead: figure.ahead };
	const keep = prev && figure.ahead <= prev.ahead;
	const promise = !keep ? fresh : fresh && fresh.at < prev.at ? fresh : { at: prev.at, ahead: figure.ahead };
	return { promise, overdue: !!promise && now > promise.at + OVERDUE_GRACE_SEC * 1000 };
}

/** The engine FAMILY a run belongs to, so a box's history survives the request and the report naming it
 *  differently: `demucs` asked, `demucs-mlx` reported; `audiosep` asked, `audiosep:<token>` reported. */
export function engineFamily(engine: string | null | undefined): string | null {
	return engine ? engine.split(':')[0]!.replace(/-mlx$/, '') : null;
}
