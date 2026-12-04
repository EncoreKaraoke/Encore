// Drag-to-close for BottomSheet (02 C9, C-SHT-04): the sheet follows a touch or pen 1:1, and on release closes past
// half its height or on a downward fling over 0.5 px/ms, else springs back. A mouse never drags it (Escape, × and
// the scrim close it there). shortcut: no 50 %/88 % snap or Now-bar pull-up (C-SHT-05) yet; C1b's drawer adds them.

export const FLING_PX_PER_MS = 0.5;

/** Close, or spring back, for a drag released `dy` px down at `velocity` px/ms, on a sheet `height` px tall. */
export function releaseCloses(dy: number, height: number, velocity: number): boolean {
	return dy > height / 2 || velocity > FLING_PX_PER_MS;
}

export class SheetDrag {
	/** How far down the sheet is pulled, in px; 0 at rest. */
	offset = $state(0);
	dragging = $state(false);
	#id: number | null = null;
	#startY = 0;
	#lastY = 0;
	#lastT = 0;
	#velocity = 0;
	#height = 0;
	readonly #onclose: () => void;

	constructor(onclose: () => void) {
		this.#onclose = onclose;
	}

	down = (e: PointerEvent): void => {
		if (e.pointerType === 'mouse' || this.#id !== null) return;
		const sheet = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-sheet]');
		this.#height = sheet?.getBoundingClientRect().height ?? 0;
		this.#id = e.pointerId;
		this.#startY = this.#lastY = e.clientY;
		this.#lastT = e.timeStamp;
		this.#velocity = 0;
		try {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		} catch {
			// A pointer the browser no longer tracks: the drag still runs on the grab's own events.
		}
	};

	move = (e: PointerEvent): void => {
		if (e.pointerId !== this.#id) return;
		const dt = e.timeStamp - this.#lastT;
		if (dt > 0) this.#velocity = (e.clientY - this.#lastY) / dt;
		this.#lastY = e.clientY;
		this.#lastT = e.timeStamp;
		this.offset = Math.max(0, e.clientY - this.#startY);
		this.dragging = this.offset > 0;
	};

	up = (e: PointerEvent): void => {
		if (e.pointerId !== this.#id) return;
		this.#id = null;
		const close = this.dragging && releaseCloses(this.offset, this.#height, this.#velocity);
		this.dragging = false;
		this.offset = 0;
		if (close) this.#onclose();
	};
}
