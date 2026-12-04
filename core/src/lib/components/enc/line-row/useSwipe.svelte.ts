// C6 swipe left to Remove (C-ROW-03): touch only. The shared classifier decides swipe or scroll once per gesture; the
// row then follows the finger 1:1, and the release opens it at 88 px, removes it past 60 % of the row, or snaps back.
import { classifyDrag, REMOVE_PX, swipeRelease } from '../gesture';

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

	/** First open on a touch screen, your own row shows the gesture once: half open, then back. */
	peek = (): void => {
		this.pulled = REMOVE_PX / 2;
		setTimeout(() => (this.pulled = 0), 600);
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
