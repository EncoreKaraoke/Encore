// D-48 (TV-66, AR-48): what this screen turned off for its session. The feed's map (`TvSnapshot.extras`) says what the
// box allows; an extra this screen measured too heavy stays off here at once, before the server's `tv.extras` agrees,
// and until a reload or the admin's switch turns it on again. Screens read an extra through `extraOn`.
import { SvelteSet, createSubscriber } from 'svelte/reactivity';
import type { TvExtraKey, TvExtrasMap } from '$lib/contract';
import type { FrameVerdict, FrameWindow } from './frame-guard';

/** This session's own auto-offs. */
const off = new SvelteSet<TvExtraKey>();
/** The keys in the order this session saw them turn on, newest last (D-48: the most recently enabled goes first). */
let order: TvExtraKey[] = [];
let seen: TvExtrasMap = {};

/** The feed's map moved: a key that turned on goes to the end of the order, and one the box turned on again (after
 *  this screen's auto-off made the server say off) is this screen's to try again. */
export function seeMap(map: TvExtrasMap): void {
	for (const [k, on] of Object.entries(map) as [TvExtraKey, boolean][]) {
		if (on && !seen[k]) {
			order = [...order.filter((x) => x !== k), k];
			off.delete(k);
		}
	}
	seen = { ...map };
}

/** Is `key` on for this screen: the box's map, less this session's auto-offs. */
export function extraOn(map: TvExtrasMap, key: TvExtraKey): boolean {
	return !!map[key] && !off.has(key);
}

/** Whether any extra is on, so the frame guard runs. */
export function anyOn(map: TvExtrasMap): boolean {
	return (Object.keys(map) as TvExtraKey[]).some((k) => extraOn(map, k));
}

/** D-48: the extras that draw in bursts (a flicker, a fade), not all the time they are on. A slow frame between bursts
 *  is not theirs, and turning one off then saves nothing, so the guard blames one only while it draws. */
const BURSTS: ReadonlySet<TvExtraKey> = new Set(['glow-flicker', 'phase-crossfade']);
const drawingNow = new Map<TvExtraKey, number>();

/** A burst extra starts drawing; the returned stop ends it (once). */
export function drawing(key: TvExtraKey): () => void {
	drawingNow.set(key, (drawingNow.get(key) ?? 0) + 1);
	let done = false;
	return () => {
		if (done) return;
		done = true;
		drawingNow.set(key, drawingNow.get(key)! - 1);
	};
}

/** The extra to turn off next: the most recently enabled one still on, else any on; a burst extra only while it draws. */
export function nextOff(map: TvExtrasMap): TvExtraKey | null {
	const on = (k: TvExtraKey) => extraOn(map, k) && (!BURSTS.has(k) || (drawingNow.get(k) ?? 0) > 0);
	return order.findLast(on) ?? (Object.keys(map) as TvExtraKey[]).find(on) ?? null;
}

/** D-48: the frame guard's step after a frame lands. Any verdict is spent (the window clears), blamed or not, so an
 *  old slow frame is never pinned on the next burst; the extra to turn off comes with it, if one is to blame. */
export function blame(frames: FrameWindow, map: TvExtrasMap): { key: TvExtraKey; verdict: FrameVerdict } | null {
	const verdict = frames.verdict();
	if (!verdict) return null;
	frames.clear();
	const key = nextOff(map);
	return key ? { key, verdict } : null;
}

let mounts = 0;
let bump = () => {};
const subscribe = createSubscriber((update) => {
	bump = update;
	return () => (bump = () => {});
});
/** An extra mounted again on the same screen (a notice going, the page back in view, #3579): its mount is not its
 *  frame cost either, so the frame guard settles again. */
export function extraMounted(): void {
	mounts++;
	bump();
}
/** Read by the frame guard, so each `extraMounted` re-arms it. */
export function extraMounts(): number {
	subscribe();
	return mounts;
}

/** This screen gives up on `key` for the session. */
export function turnOff(key: TvExtraKey): void {
	off.add(key);
}

/** Tests only: a fresh session. */
export function resetExtrasGuard(): void {
	off.clear();
	drawingNow.clear();
	order = [];
	seen = {};
}
