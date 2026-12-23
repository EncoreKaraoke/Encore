// NG-059 swipe right to Add (rules.md § Swipe to add): any pointer, primary button. The shared classifier decides swipe
// or scroll once per gesture; the row then follows the finger 1:1, rightwards only, and the release adds past 40 % of
// the row or snaps back. The click a drag ends with is swallowed, so a drag never opens the song.
import { addRelease, ADD_PEEK_PX, classifyDrag } from '../gesture';

/** How long the peek stays out before it slides back (each move is the row's own `ui` transition). */
const PEEK_HOLD_MS = 700;

export class SwipeAdd {
	/** How far right the row is pulled, in px; 0 at rest. */
	pulled = $state(0);
	swiping = $state(false);
	#id: number | null = null;
	#axis: 'x' | 'y' | null = null;
	#startX = 0;
	#startY = 0;
	#dragged = false;
	readonly #onadd: () => void;

	constructor(onadd: () => void) {
		this.#onadd = onadd;
	}

	/** The first row's one peek: out 56 px, then back. Never over a row the finger has moved. */
	peek = (): void => {
		if (this.swiping || this.pulled) return;
		this.pulled = ADD_PEEK_PX;
		setTimeout(() => {
			if (!this.swiping && this.pulled === ADD_PEEK_PX) this.pulled = 0;
		}, PEEK_HOLD_MS);
	};

	down = (e: PointerEvent): void => {
		if (e.button !== 0 || this.#id !== null) return;
		this.#id = e.pointerId;
		this.#axis = null;
		this.#startX = e.clientX;
		this.#startY = e.clientY;
	};

	move = (e: PointerEvent): void => {
		if (e.pointerId !== this.#id) return;
		const dx = e.clientX - this.#startX;
		const row = e.currentTarget as HTMLElement;
		if (this.#axis === null) {
			this.#axis = classifyDrag(dx, e.clientY - this.#startY);
			if (this.#axis === 'y' || (this.#axis === 'x' && dx < 0)) this.#id = null;
			if (this.#id === null || this.#axis !== 'x') return;
			this.swiping = true;
			// Keeps the move and the release on the row when the finger leaves it; a pointer the browser has lost
			// already can't be captured, and the row still follows what reaches it.
			try {
				row.setPointerCapture(e.pointerId);
			} catch {
				/* not capturable */
			}
		}
		this.pulled = Math.max(0, Math.min(dx, row.clientWidth));
	};

	up = (e: PointerEvent): void => {
		if (e.pointerId !== this.#id) return;
		this.#id = null;
		if (!this.swiping) return;
		this.swiping = false;
		// The click (if any) follows this pointerup in the same task; a touch that ends off the row has none to wait for.
		this.#dragged = true;
		setTimeout(() => (this.#dragged = false), 0);
		const add = addRelease(this.pulled, (e.currentTarget as HTMLElement).clientWidth);
		this.pulled = 0;
		if (add) {
			navigator.vibrate?.(10);
			this.#onadd();
		}
	};

	/** A press the browser took over (a system gesture, a scroll): it snaps back and adds nothing, however far it got. */
	cancel = (e: PointerEvent): void => {
		if (e.pointerId !== this.#id) return;
		this.#id = null;
		this.swiping = false;
		this.pulled = 0;
	};

	/** On the row, in the capture phase: the click that ends a drag opens nothing. */
	click = (e: MouseEvent): void => {
		if (!this.#dragged) return;
		this.#dragged = false;
		e.preventDefault();
		e.stopPropagation();
	};
}
