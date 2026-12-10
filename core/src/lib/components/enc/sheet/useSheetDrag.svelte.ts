// BottomSheet's gestures (02 C9 C-SHT-04/05, C1b C-DRW-02). The sheet follows a touch or pen 1:1; a mouse never
// drags it (Escape, × and the scrim close it there). One close rule everywhere: past half the (lowest) height, or a
// downward fling over 0.5 px/ms. A snapping sheet (the drawer: 50 % and 88 %) settles on the nearest snap, and a
// fling moves it one snap. The pull-up opens the drawer from the Now bar's pill.

import { classifyDrag } from '../gesture';

export const FLING_PX_PER_MS = 0.5;
/** Upward travel before a pull-up shows the drawer (C-SHT-05). */
export const PULL_START_PX = 6;
/** Share of the drawer's height that, once revealed, opens it on release (C-SHT-05). */
export const PULL_OPEN_SHARE = 0.45;

/** Close, or spring back, for a drag released `dy` px down at `velocity` px/ms, on a sheet `height` px tall. */
export function releaseCloses(dy: number, height: number, velocity: number): boolean {
	return dy > height / 2 || velocity > FLING_PX_PER_MS;
}

/** Where a snapping sheet goes when a drag is released: a snap index, or 'close'. `snaps` are screen fractions,
 *  lowest first; `dy` is px down (negative is up) from snap `index` on a `vh` px screen. */
export function settle(
	snaps: readonly number[],
	index: number,
	dy: number,
	vh: number,
	velocity: number
): number | 'close' {
	if (velocity > FLING_PX_PER_MS) return index === 0 ? 'close' : index - 1;
	if (velocity < -FLING_PX_PER_MS) return Math.min(index + 1, snaps.length - 1);
	const px = (i: number) => (snaps[i] ?? 0) * vh;
	const visible = px(index) - dy;
	if (visible < px(0) / 2) return 'close';
	let best = 0;
	for (let i = 1; i < snaps.length; i++) if (Math.abs(px(i) - visible) < Math.abs(px(best) - visible)) best = i;
	return best;
}

/** Whether a pull-up released with `revealed` px of a `height` px drawer showing, at `velocity` px/ms, opens it. */
export function pullOpens(revealed: number, height: number, velocity: number): boolean {
	return velocity < -FLING_PX_PER_MS || revealed > PULL_OPEN_SHARE * height;
}

/** Tracks one touch or pen pointer: its travel from the start and its last velocity, in px and px/ms. */
class Track {
	#id: number | null = null;
	#startY = 0;
	#lastY = 0;
	#lastT = 0;
	velocity = 0;
	/** Sideways travel from the start, for the shared classifier. */
	dx = 0;
	#startX = 0;

	begin(e: PointerEvent): boolean {
		if (e.pointerType === 'mouse' || this.#id !== null) return false;
		this.#id = e.pointerId;
		this.#startX = e.clientX;
		this.dx = 0;
		this.#startY = this.#lastY = e.clientY;
		this.#lastT = e.timeStamp;
		this.velocity = 0;
		try {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		} catch {
			// A pointer the browser no longer tracks: the gesture still runs on the element's own events.
		}
		return true;
	}

	/** Travel down from the start (negative is up), or null when `e` is not the tracked pointer. */
	step(e: PointerEvent): number | null {
		if (e.pointerId !== this.#id) return null;
		const dt = e.timeStamp - this.#lastT;
		if (dt > 0) this.velocity = (e.clientY - this.#lastY) / dt;
		this.#lastY = e.clientY;
		this.#lastT = e.timeStamp;
		this.dx = e.clientX - this.#startX;
		return e.clientY - this.#startY;
	}

	end(e: PointerEvent): boolean {
		if (e.pointerId !== this.#id) return false;
		this.#id = null;
		// A finger that stopped before lifting is not flinging (#2308 review).
		if (isStale(this.#lastT, e.timeStamp)) this.velocity = 0;
		return true;
	}
}

/** Movement older than this at release no longer counts as the release's velocity. */
export const FLING_STALE_MS = 100;
export const isStale = (lastMoveT: number, releaseT: number): boolean => releaseT - lastMoveT > FLING_STALE_MS;

export interface Snapping {
	snaps: () => readonly number[];
	index: () => number;
	onsettle: (index: number) => void;
}

export class SheetDrag {
	/** How far down the sheet is pulled, in px; 0 at rest. Negative (up) only on a snapping sheet. */
	offset = $state(0);
	dragging = $state(false);
	#track = new Track();
	#height = 0;
	readonly #onclose: () => void;
	readonly #snapping: Snapping | undefined;

	constructor(onclose: () => void, snapping?: Snapping) {
		this.#onclose = onclose;
		this.#snapping = snapping;
	}

	down = (e: PointerEvent): void => {
		if (!this.#track.begin(e)) return;
		const sheet = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-sheet]');
		this.#height = sheet?.getBoundingClientRect().height ?? 0;
	};

	move = (e: PointerEvent): void => {
		const dy = this.#track.step(e);
		if (dy === null) return;
		// The shared classifier (C-ROW-03): a sideways slide is not a drag of the sheet.
		if (!this.dragging) {
			const axis = classifyDrag(this.#track.dx, dy);
			if (axis === 'x') void this.#track.end(e);
			if (axis !== 'y') return;
		}
		const s = this.#snapping?.snaps() ?? [];
		// Up only as far as the top snap; a sheet without snaps only moves down.
		const top = ((s[this.#snapping?.index() ?? 0] ?? 0) - (s.at(-1) ?? 0)) * window.innerHeight;
		this.offset = Math.max(top, dy);
		this.dragging = this.offset !== 0;
	};

	/** True for the click that follows a drag's release, so a grab button can ignore it. */
	consumeDrag(): boolean {
		const was = this.#dragged;
		this.#dragged = false;
		return was;
	}
	#dragged = false;

	up = (e: PointerEvent): void => {
		if (!this.#track.end(e)) return;
		const { dragging, offset } = this;
		const v = this.#track.velocity;
		this.dragging = false;
		this.offset = 0;
		this.#dragged = dragging;
		if (!dragging) return;
		const s = this.#snapping;
		const snaps = s?.snaps() ?? [];
		if (!s || !snaps.length) return void (releaseCloses(offset, this.#height, v) && this.#onclose());
		const to = settle(snaps, s.index(), offset, window.innerHeight, v);
		if (to === 'close') this.#onclose();
		else s.onsettle(to);
	};
}

/** The Now bar's pull-up (C-SHT-05): after 6 px up the drawer shows under the finger and follows it 1:1; on release
 *  it opens on an upward fling or once 45 % is revealed, else slides back. `height` is the drawer's opening height. */
export class PullUp {
	/** Px of the drawer showing while active. */
	revealed = $state(0);
	active = $state(false);
	/** True from a pull that opened the drawer until the next pull starts: the drawer is already in place. */
	committed = $state(false);
	#track = new Track();
	readonly #height: () => number;
	readonly #onopen: () => void;

	constructor(height: () => number, onopen: () => void) {
		this.#height = height;
		this.#onopen = onopen;
	}

	// A gesture that became a pull: the tap its pointerup turns into is not a tap.
	#pulled = false;

	down = (e: PointerEvent): void => {
		if (!this.#track.begin(e)) return;
		this.committed = false;
		this.#pulled = false;
	};

	move = (e: PointerEvent): void => {
		const dy = this.#track.step(e);
		if (dy === null) return;
		const up = -dy - PULL_START_PX;
		if (!this.active && up <= 0) return;
		this.active = true;
		this.#pulled = true;
		this.revealed = Math.min(this.#height(), Math.max(0, up));
	};

	up = (e: PointerEvent): void => {
		if (!this.#track.end(e) || !this.active) return;
		const opens = pullOpens(this.revealed, this.#height(), this.#track.velocity);
		this.committed = opens;
		this.active = false;
		this.revealed = 0;
		if (opens) this.#onopen();
	};

	/** For the handle's click, in the capture phase: after a pull, the click it ends in opens nothing more. */
	click = (e: MouseEvent): void => {
		if (!this.#pulled) return;
		this.#pulled = false;
		e.stopPropagation();
		e.preventDefault();
	};
}
