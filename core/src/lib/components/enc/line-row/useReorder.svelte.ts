// C6 reorder (C-ROW-01, C-ROW-02): the grip's keyboard pick-up and its pointer drag. The keyboard part is a pure
// reducer, so its rules are unit-tested: Space picks up (arrows do nothing before), ↑/↓ move, Space or Enter drops,
// Escape puts it back, and each step is announced in the polite live region.
import { t } from '$lib/copy';

export interface Held {
	from: number;
	at: number;
}
export type ReorderOutcome =
	| { kind: 'none' }
	| { kind: 'pick'; held: Held; say: string }
	| { kind: 'move'; held: Held; say: string }
	| { kind: 'drop'; to: number; say: string }
	| { kind: 'cancel'; say: string }
	| { kind: 'hint'; say: string };

const sr = t.line.sr;

/** One key on the grip. `held` is the current pick-up (null = not picked up); places are 1-based in the copy. */
export function reorderKey(
	key: string,
	held: Held | null,
	index: number,
	count: number,
	title: string
): ReorderOutcome {
	if (!held) {
		if (key === ' ')
			return { kind: 'pick', held: { from: index, at: index }, say: sr.pickedUp(title, index + 1, count) };
		if (key === 'ArrowUp' || key === 'ArrowDown') return { kind: 'hint', say: sr.pressSpace(title) };
		return { kind: 'none' };
	}
	if (key === 'ArrowUp' || key === 'ArrowDown') {
		const at = Math.max(0, Math.min(count - 1, held.at + (key === 'ArrowUp' ? -1 : 1)));
		const edge = at === held.at ? (at === 0 ? sr.top : sr.bottom) : '';
		return { kind: 'move', held: { ...held, at }, say: sr.at(title, at + 1, count) + edge };
	}
	if (key === ' ' || key === 'Enter')
		return {
			kind: 'drop',
			to: held.at,
			say: held.at === held.from ? sr.droppedSame(title, held.at + 1) : sr.dropped(title, held.at + 1)
		};
	if (key === 'Escape') return { kind: 'cancel', say: sr.putBack(title, held.from + 1) };
	return { kind: 'none' };
}

/** Where a pointer drag released `dy` px from its start lands, on rows `rowHeight` px apart. */
export function dragTarget(index: number, count: number, dy: number, rowHeight: number): number {
	if (rowHeight <= 0) return index;
	return Math.max(0, Math.min(count - 1, index + Math.round(dy / rowHeight)));
}

/** The grip's state: keyboard pick-up and pointer drag share it, so the row draws one lifted look for both. */
export class Reorder {
	held = $state<Held | null>(null);
	/** Pointer drag: how far the row follows the finger, in px. */
	dy = $state(0);
	said = $state('');
	dragging = $state(false);
	#pointer: number | null = null;
	#startY = 0;
	readonly where: () => { index: number; count: number; title: string };
	readonly onmove: (to: number) => void;

	constructor(where: () => { index: number; count: number; title: string }, onmove: (to: number) => void) {
		this.where = where;
		this.onmove = onmove;
	}

	get lifted(): boolean {
		return this.held !== null || this.dragging;
	}

	key = (e: KeyboardEvent): void => {
		const { index, count, title } = this.where();
		const out = reorderKey(e.key, this.held, index, count, title);
		if (out.kind === 'none') return;
		e.preventDefault();
		this.said = out.say;
		if (out.kind === 'pick' || out.kind === 'move') this.held = out.held;
		else if (out.kind === 'drop') {
			this.held = null;
			if (out.to !== index) this.onmove(out.to);
		} else if (out.kind === 'cancel') this.held = null;
	};

	/** Blur drops it where it is (C-ROW-02). */
	blur = (): void => {
		const held = this.held;
		if (!held) return;
		const { index, title } = this.where();
		this.held = null;
		this.said = held.at === index ? t.line.sr.droppedSame(title, held.at + 1) : t.line.sr.dropped(title, held.at + 1);
		if (held.at !== index) this.onmove(held.at);
	};

	down = (e: PointerEvent): void => {
		if (this.#pointer !== null || e.button > 0) return;
		this.#pointer = e.pointerId;
		this.dragging = true;
		this.#startY = e.clientY;
		try {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		} catch {
			// A pointer the browser no longer tracks: the drag still runs on the grip's own events.
		}
	};

	move = (e: PointerEvent): void => {
		if (e.pointerId === this.#pointer) this.dy = e.clientY - this.#startY;
	};

	// shortcut: the dragged row follows the finger and the drop lands by row height; the others do not slide aside
	// until the list re-renders. Upgrade when TheLine (C1b) owns the list and can shift its rows live.
	up = (e: PointerEvent): void => {
		if (e.pointerId !== this.#pointer) return;
		const row = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-line-row]');
		const { index, count } = this.where();
		const to = dragTarget(index, count, this.dy, row?.getBoundingClientRect().height ?? 0);
		this.#pointer = null;
		this.dragging = false;
		this.dy = 0;
		if (to !== index) this.onmove(to);
	};
}
