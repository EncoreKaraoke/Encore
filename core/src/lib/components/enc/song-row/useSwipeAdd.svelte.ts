// ENC-NGF-005 swipe right to add (rules.md § Swipe to add, NG-059): touch only, leading edge only. The shared
// classifier decides swipe or scroll once per gesture, as LineRow's swipe left does; the row then follows the finger
// 1:1, and released past gesture.swipe.commit of its width it adds, else it snaps back. A gesture that moved the row is
// never a tap, so it never opens the song.
import { classifyDrag } from '../gesture';

/** The peek's hold and the slide out it waits for (the row's `ui` transition), as LineRow's (G-20 §9). */
const PEEK_HOLD_MS = 520;
const PEEK_MOVE_MS = 320;

/** gesture.swipe.* off the row: the CSS holds them, so tokens.json stays their one source. */
const token = (el: Element, name: string): number => parseFloat(getComputedStyle(el).getPropertyValue(name)) || 0;

/** The lists that have peeked in this visit, by page: a list's first row peeks once per page. */
const peeked: Record<string, true> = {};

/** Whether `page`'s list may peek now; true once, then false. */
export function peekOnce(page: string): boolean {
	if (peeked[page]) return false;
	peeked[page] = true;
	return true;
}

export class SwipeAdd {
	/** How far right the row is pulled, in px; 0 at rest. */
	dx = $state(0);
	swiping = $state(false);
	#moved = false;
	#id: number | null = null;
	#axis: 'x' | 'y' | null = null;
	#startX = 0;
	#startY = 0;
	readonly #onadd: () => void;

	constructor(onadd: () => void) {
		this.#onadd = onadd;
	}

	/** Rule 7: gesture.swipe.peek right, showing Add, held, then back. Never over a swipe under way. */
	peek = (row: HTMLElement): void => {
		if (this.swiping || this.dx) return;
		const reach = token(row, '--enc-gesture-swipe-peek');
		this.dx = reach;
		setTimeout(() => {
			if (!this.swiping && this.dx === reach) this.dx = 0;
		}, PEEK_MOVE_MS + PEEK_HOLD_MS);
	};

	down = (e: PointerEvent): void => {
		if (e.pointerType !== 'touch' || this.#id !== null) return;
		this.#id = e.pointerId;
		this.#axis = null;
		this.#moved = false;
		this.#startX = e.clientX;
		this.#startY = e.clientY;
	};

	move = (e: PointerEvent): void => {
		if (e.pointerId !== this.#id) return;
		const dx = e.clientX - this.#startX;
		if (this.#axis === null) {
			this.#axis = classifyDrag(dx, e.clientY - this.#startY);
			if (this.#axis === 'y') this.#id = null;
			if (this.#axis !== 'x') return;
			this.swiping = true;
			this.#moved = true;
		}
		this.dx = Math.max(0, dx);
	};

	up = (e: PointerEvent): void => {
		if (e.pointerId !== this.#id) return;
		this.#id = null;
		if (!this.swiping) return;
		this.swiping = false;
		const row = e.currentTarget as HTMLElement;
		const add = this.dx >= row.getBoundingClientRect().width * token(row, '--enc-gesture-swipe-commit');
		this.dx = 0;
		if (!add) return;
		navigator.vibrate?.(10);
		this.#onadd();
	};

	/** Rule 4, in the capture phase: the click that ends a swipe is no tap. */
	click = (e: MouseEvent): void => {
		if (!this.#moved) return;
		this.#moved = false;
		e.preventDefault();
		e.stopPropagation();
	};
}
