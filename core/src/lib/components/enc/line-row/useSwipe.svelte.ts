// C6 swipe left to Remove (C-ROW-03): touch only. The shared classifier decides swipe or scroll once per gesture; the
// row then follows the finger 1:1, and the release opens it at 88 px, removes it past 60 % of the row, or snaps back.
import { classifyDrag, REMOVE_PX, swipeRelease } from '../gesture';

/** G-20 §5, §9: the peek's reach, its hold, and the slide out it waits for (the row's `ui` transition). */
const PEEK_PX = 44;
const PEEK_HOLD_MS = 520;
const PEEK_MOVE_MS = 320;

export class Swipe {
	/** How far left the row is pulled, in px; 0 at rest, REMOVE_PX when it stays open. */
	pulled = $state(0);
	swiping = $state(false);
	#id: number | null = null;
	#axis: 'x' | 'y' | null = null;
	#startX = 0;
	#startY = 0;
	#base = 0;
	readonly #onremove: () => void;

	constructor(onremove: () => void) {
		this.#onremove = onremove;
	}

	get open(): boolean {
		return !this.swiping && this.pulled === REMOVE_PX;
	}

	close = (): void => {
		this.pulled = 0;
	};

	/** G-20 R3-09: the first-open peek shows the gesture once: 44 px open, held 520 ms (each move the row's own `ui`
	 *  transition), then back. Skipped while a swipe is under way, and it never closes a row the finger has moved. */
	peek = (): void => {
		if (this.swiping || this.pulled) return;
		this.pulled = PEEK_PX;
		setTimeout(() => {
			if (!this.swiping && this.pulled === PEEK_PX) this.pulled = 0;
		}, PEEK_MOVE_MS + PEEK_HOLD_MS);
	};

	down = (e: PointerEvent): void => {
		if (e.pointerType !== 'touch' || this.#id !== null) return;
		this.#id = e.pointerId;
		this.#axis = null;
		this.#startX = e.clientX;
		this.#startY = e.clientY;
		this.#base = this.pulled;
	};

	move = (e: PointerEvent): void => {
		if (e.pointerId !== this.#id) return;
		const dx = e.clientX - this.#startX;
		if (this.#axis === null) {
			this.#axis = classifyDrag(dx, e.clientY - this.#startY);
			if (this.#axis === 'y') this.#id = null;
			if (this.#axis !== 'x') return;
			this.swiping = true;
		}
		this.pulled = Math.max(0, this.#base - dx);
	};

	up = (e: PointerEvent): void => {
		if (e.pointerId !== this.#id) return;
		this.#id = null;
		if (!this.swiping) return;
		this.swiping = false;
		const row = e.currentTarget as HTMLElement;
		const out = swipeRelease(this.pulled, row.getBoundingClientRect().width);
		if (out === 'remove') {
			navigator.vibrate?.(10);
			this.pulled = 0;
			this.#onremove();
		} else this.pulled = out === 'open' ? REMOVE_PX : 0;
	};
}
