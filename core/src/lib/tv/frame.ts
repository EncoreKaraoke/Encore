// TV-29, TVS-25: the new TV's one `requestAnimationFrame` chain; nothing else on /tv calls rAF (ESLint, eslint-surfaces).
// TV-31: a callback writes the DOM (`style.transform`, a canvas) or a WAAPI `currentTime`, never `$state`.

export type FrameFn = (now: number) => void;

export interface FrameOptions {
	/** At most this many calls a second, throttled off the one chain; omitted = every frame. */
	fps?: number;
	/** Called on the next frame only, then dropped (a fit pass). */
	once?: boolean;
}

interface Sub {
	fn: FrameFn;
	every: number;
	once: boolean;
	last: number | null;
}

// A frame's timestamp jitters by a millisecond or two, so a 30 fps user on a 60 Hz screen is due every second frame,
// not every third: a call is due up to 4 ms early, and never more than a tenth of its own period early.
const SLACK_MS = 4;

// #3921: a sleep shorter than a frame isn't worth a timer; the next frame is as soon.
const FRAME_MS = 1000 / 60;

const subs = new Set<Sub>();
let pending: number | null = null;
/** #3921: while every user is capped (held T-04: 10, 10 and 1 fps), the chain sleeps until the first is due instead of
 *  waking every frame to skip them; the timer then asks for the frame the call runs in. */
let sleep: ReturnType<typeof setTimeout> | null = null;
let stopped = false;
/** D-48 (TV-66): the frame guard's feed, set only while an extra is on (`sampleFrames`). Not a frame user (no
 *  `frameStats().users`), but while it is set the one chain keeps running with nothing registered, so a screen with no
 *  frame callbacks (T-09, 0 rAF users) is sampled too (the ruling on #3062). Extras off, nothing changes. */
let sampler: ((at: number, ms: number) => void) | null = null;
/** When the last tick of an unbroken run began, wall clock, so a frame's time is never measured across a stop or an
 *  idle chain. The wall clock, not the rAF timestamp: a browser backdates that to the frame's vsync, so a 60 ms block
 *  reads as about 50 between timestamps. */
let lastTick: number | null = null;

/** TV-36 (#3785): the registry's size, as a User Timing mark whose `detail` is the count, set each time it changes.
 *  tv-perf and the T-04 checks read it from the page's performance timeline or a PerformanceObserver, so they measure
 *  the bundle a TV loads, with no global of a fixtures build. Only the newest is kept: a night's TV holds one entry. */
export const FRAME_USERS_MARK = 'enc:frame-users';
let markedUsers = -1;
function markUsers(): void {
	if (subs.size === markedUsers) return;
	markedUsers = subs.size;
	const p = globalThis.performance;
	p?.clearMarks?.(FRAME_USERS_MARK);
	p?.mark?.(FRAME_USERS_MARK, { detail: markedUsers });
}
// The count from the start, 0, so a screen that never registers a callback (T-09) still reads 0 and a page with no
// mark at all is a broken mark.
markUsers();

function tick(now: number): void {
	pending = null;
	const wall = performance.now();
	if (sampler && lastTick !== null) sampler(wall, wall - lastTick);
	lastTick = wall;
	for (const s of [...subs]) {
		if (!subs.has(s)) continue; // unsubscribed by an earlier callback in this frame
		if (s.last !== null && now - s.last < s.every - Math.min(SLACK_MS, s.every / 10)) continue;
		s.last = now;
		if (s.once) {
			subs.delete(s);
			markUsers();
		}
		try {
			s.fn(now);
		} catch (e) {
			// One bad callback stops neither the chain nor the others.
			console.error('frame callback failed', e);
		}
	}
	schedule(now);
}

/** How long after the frame at `now` the first user is due: 0 while any runs every frame (or once, or not yet). */
function idleMs(now: number): number {
	let due = Infinity;
	for (const s of subs) {
		if (s.every === 0 || s.once || s.last === null) return 0;
		due = Math.min(due, s.last + s.every - Math.min(SLACK_MS, s.every / 10));
	}
	return due - now;
}

/** The next frame, or with `now` (a tick's end) and no sampler, a sleep until a user is due. Anything else that
 *  schedules (a new user, a resume, the sampler) ends a sleep for the next frame. */
function schedule(now?: number): void {
	if (pending !== null) return;
	if (sleep !== null) clearTimeout(sleep);
	sleep = null;
	if (stopped || (subs.size === 0 && !sampler)) {
		lastTick = null;
		return;
	}
	const wait = now === undefined || sampler ? 0 : idleMs(now);
	if (wait <= FRAME_MS) {
		pending = requestAnimationFrame(tick);
		return;
	}
	lastTick = null; // a sleep is no frame time (D-48)
	// A frame early: the frame it asks for is then the one the user is due in, not the next, so a 10 fps check keeps
	// 10 a second (waking at the due time ran it a frame late each time, ~9.3 a second).
	sleep = setTimeout(() => {
		sleep = null;
		schedule();
	}, wait - FRAME_MS);
}

function cancel(): void {
	if (pending !== null) cancelAnimationFrame(pending);
	if (sleep !== null) clearTimeout(sleep);
	pending = null;
	sleep = null;
	lastTick = null;
}

/** D-48: hand every frame's time (ms) to `fn` while it is set, off the chain's own ticks (which it keeps running);
 *  null stops it, and the chain too when nothing is registered. */
export function sampleFrames(fn: ((at: number, ms: number) => void) | null): void {
	sampler = fn;
	if (fn) schedule();
	else if (subs.size === 0) cancel();
}

/** Resume the chain after `stopLoop()` (visible again, TV-43). The loop starts running, so this is only a resume. */
export function startLoop(): void {
	stopped = false;
	schedule();
}

/** Hold every callback, registered or not, until `startLoop()` (hidden or `pagehide`, TV-43). */
export function stopLoop(): void {
	stopped = true;
	cancel();
}

/** Register `fn` on the one chain; returns its unsubscribe. The chain stops when the last one leaves (TVS-25), unless
 *  the TV-66 guard is sampling (`sampleFrames`). */
export function onFrame(fn: FrameFn, { fps, once = false }: FrameOptions = {}): () => void {
	const s: Sub = { fn, every: fps && fps > 0 ? 1000 / fps : 0, once, last: null };
	subs.add(s);
	markUsers();
	schedule();
	return () => {
		subs.delete(s);
		markUsers();
		if (subs.size === 0 && !sampler) cancel();
	};
}

/** TVS-28a/b: the one flourish layer a screen may run at a time (T-04: a cheer chip in flight, Get ready's brighten
 *  or the hype-meter's flare). A must-show flourish (the brighten) `take`s it, ending whatever holds it; a flourish
 *  that outranks a chip but yields to a must-show one (the flare) `take`s it with an `end`, and waits while
 *  `mustShow`; a chip `ask`s, and waits while another runs. Times are `performance.now()` ms. */
let flourishUntil = 0;
let flourishEnd: (() => void) | null = null;
export const flourish = {
	/** Takes the slot for `ms` now, ending whatever holds it. With `end`, a later `take` may end it in turn. */
	take(ms: number, end: (() => void) | null = null, now = performance.now()): void {
		const was = flourishEnd;
		flourishEnd = end;
		flourishUntil = now + ms;
		was?.();
	},
	/** A must-show flourish (a `take` with no `end`) holds the slot now. */
	mustShow(now = performance.now()): boolean {
		return now < flourishUntil && flourishEnd === null;
	},
	/** True, and the slot is the caller's for `ms`, if it is free; `end` is called if a `take` cuts it short. A holder
	 *  whose time is up but whose own timer hasn't fired yet is ended here, so two never show for one slot (#4288). */
	ask(ms: number, end: () => void, now = performance.now()): boolean {
		if (now < flourishUntil) return false;
		const was = flourishEnd;
		flourishUntil = now + ms;
		flourishEnd = end;
		was?.();
		return true;
	},
	/** The holder is done early. */
	release(end: () => void): void {
		if (flourishEnd !== end) return;
		flourishEnd = null;
		flourishUntil = 0;
	},
	/** How long until the slot is free, ms (0 now). */
	waitMs(now = performance.now()): number {
		return Math.max(0, flourishUntil - now);
	}
};
// The fixture build's handle, so a probe can take the slot mid-flight (#4318); a TV's own build has none.
declare const __ENCORE_TV_FIXTURES__: boolean | undefined;
if (typeof __ENCORE_TV_FIXTURES__ !== 'undefined' && __ENCORE_TV_FIXTURES__)
	(globalThis as { encFlourish?: typeof flourish }).encFlourish = flourish;

/** D-48 `dense-cheers`' second cheer slot (04 §12.1: "2 cheer slots"): the cheer lane's own, beside the screen's one
 *  flourish slot, so the fountain can fly two groups at once. Only the lane asks for it; no `take` ends it, and Get
 *  ready's brighten never waits for it (it takes the flourish slot, which is the lane's other one). */
let laneUntil = 0;
let laneEnd: (() => void) | null = null;
export const laneSlot = {
	ask(ms: number, end: () => void, now = performance.now()): boolean {
		if (now < laneUntil) return false;
		const was = laneEnd;
		laneUntil = now + ms;
		laneEnd = end;
		was?.();
		return true;
	},
	release(end: () => void): void {
		if (laneEnd !== end) return;
		laneEnd = null;
		laneUntil = 0;
	},
	waitMs(now = performance.now()): number {
		return Math.max(0, laneUntil - now);
	}
};

/** The registry, read directly by unit tests (TV-36, TVS-34a): callbacks and whether a frame is due. A page's checks
 *  read the count from `FRAME_USERS_MARK`. */
export function frameStats(): { users: number; scheduled: boolean } {
	return { users: subs.size, scheduled: pending !== null || sleep !== null };
}
