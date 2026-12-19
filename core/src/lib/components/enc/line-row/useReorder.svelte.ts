// C6 reorder (C-ROW-01, C-ROW-02): the grip's keyboard pick-up and its pointer drag. The keyboard part is a pure
// reducer, so its rules are unit-tested: Space or Enter picks up (G-20 §6, #4963; arrows do nothing before), ↑/↓ move, Space or Enter drops,
// Escape puts it back, and each step is announced in the polite live region.
import type { ReorderWords } from './words';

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

/** G-20 §8 (#5675): "Round k." after a step or a drop that leaves the row under a round marker. */
const inRound = (sr: ReorderWords, say: string, k: number | null | undefined) =>
	k ? `${say}${say.endsWith('.') ? ' ' : '. '}${sr.inRound(k)}` : say;

/** One key on the grip, said in `sr`. `held` is the current pick-up (null = not picked up); places are 1-based in the
 *  copy. `min` is the highest place it may go: one below an On deck row that keeps its place (proposal 14).
 *  `roundOf`, Everyone's, is the round marker a row moved to a place would sit under. */
export function reorderKey(
	sr: ReorderWords,
	key: string,
	held: Held | null,
	index: number,
	count: number,
	title: string,
	min = 0,
	roundOf?: (at: number) => number | null
): ReorderOutcome {
	if (!held) {
		if (key === ' ' || key === 'Enter')
			return { kind: 'pick', held: { from: index, at: index }, say: sr.pickedUp(title, index + 1, count) };
		if (key === 'ArrowUp' || key === 'ArrowDown') return { kind: 'hint', say: sr.pressSpace(title) };
		return { kind: 'none' };
	}
	if (key === 'ArrowUp' || key === 'ArrowDown') {
		const at = Math.max(min, Math.min(count - 1, held.at + (key === 'ArrowUp' ? -1 : 1)));
		const edge = at === held.at ? (key === 'ArrowDown' ? sr.bottom : min > 0 ? sr.held : sr.top) : '';
		return { kind: 'move', held: { ...held, at }, say: inRound(sr, sr.at(title, at + 1, count) + edge, roundOf?.(at)) };
	}
	if (key === ' ' || key === 'Enter')
		return {
			kind: 'drop',
			to: held.at,
			say:
				held.at === held.from
					? sr.droppedSame(title, held.at + 1)
					: inRound(sr, sr.dropped(title, held.at + 1), roundOf?.(held.at))
		};
	if (key === 'Escape') return { kind: 'cancel', say: sr.putBack(title, held.from + 1) };
	return { kind: 'none' };
}

/** The list as the drag found it: each row's midpoint in order, and the dragged row's place and edges, in px. `xs`,
 *  each row's horizontal centre, is there only when the list is a grid (rows side by side, as a wide crate). */
export interface RestRows {
	mids: number[];
	at: number;
	top: number;
	bottom: number;
	xs?: number[];
}

/** Where a pointer drag released `dy` (and `dx`) px from its start lands. A single column: one place for each row
 *  whose midpoint the dragged row's leading edge has crossed, so rows of any height (a wrapped title) count by where
 *  they really are. A grid: the place of the row whose centre is nearest the dragged row's. */
export function dragTarget(index: number, count: number, dy: number, rest: RestRows, min = 0, dx = 0): number {
	const { mids, at, top, bottom, xs } = rest;
	let by = 0;
	if (xs && mids.length) {
		const x = xs[at]! + dx;
		const y = mids[at]! + dy;
		const far = (j: number) => (xs[j]! - x) ** 2 + (mids[j]! - y) ** 2;
		let near = at;
		for (let j = 0; j < mids.length; j++) if (far(j) < far(near)) near = j;
		by = near - at;
	} else if (dy > 0) for (let j = at + 1; j < mids.length && mids[j]! < bottom + dy; j++) by++;
	else for (let j = at - 1; j >= 0 && mids[j]! > top + dy; j--) by--;
	return Math.max(min, Math.min(count - 1, index + by));
}

/** The rows of the list `row` is in (its nearest ancestor holding more than one), measured before it moves. */
function restRows(row: HTMLElement | null): RestRows {
	let list = row?.parentElement ?? null;
	while (list && list.querySelectorAll('[data-line-row]').length < 2) list = list.parentElement;
	const rows = list ? [...list.querySelectorAll<HTMLElement>('[data-line-row]')] : [];
	const boxes = rows.map((r) => r.getBoundingClientRect());
	const at = row ? rows.indexOf(row) : -1;
	const own = boxes[at];
	if (!own) return { mids: [], at: 0, top: 0, bottom: 0 };
	const mids = boxes.map((b) => b.top + b.height / 2);
	const grid = boxes.some((b) => Math.abs(b.left - own.left) > 1);
	const xs = grid ? boxes.map((b) => b.left + b.width / 2) : undefined;
	return { mids, at, top: own.top, bottom: own.bottom, xs };
}

/** The row's place, the list's length, its title, the highest place it may go (`reorderKey`'s `min`) and its words. */
type Where = {
	index: number;
	count: number;
	title: string;
	min?: number;
	roundOf?: (at: number) => number | null;
	sr: ReorderWords;
};

/** The grip's state: keyboard pick-up and pointer drag share it, so the row draws one lifted look for both. */
export class Reorder {
	held = $state<Held | null>(null);
	/** Pointer drag: how far the row follows the finger, in px; sideways only in a grid. */
	dy = $state(0);
	dx = $state(0);
	said = $state('');
	dragging = $state(false);
	#pointer: number | null = null;
	#startY = 0;
	#startX = 0;
	#rest: RestRows = { mids: [], at: 0, top: 0, bottom: 0 };
	readonly where: () => Where;
	readonly onmove: (to: number) => void;
	/** The list's one live region (G-20 §6), when it has one; else the row's own reads `said`. */
	readonly onsay: (() => ((s: string) => void) | undefined) | undefined;

	constructor(where: () => Where, onmove: (to: number) => void, onsay?: () => ((s: string) => void) | undefined) {
		this.where = where;
		this.onmove = onmove;
		this.onsay = onsay;
	}

	#say(s: string): void {
		this.said = s;
		this.onsay?.()?.(s);
	}

	get lifted(): boolean {
		return this.held !== null || this.dragging;
	}

	key = (e: KeyboardEvent): void => {
		const { index, count, title, min, roundOf, sr } = this.where();
		const out = reorderKey(sr, e.key, this.held, index, count, title, min, roundOf);
		if (out.kind === 'none') return;
		e.preventDefault();
		this.#say(out.say);
		if (out.kind === 'pick' || out.kind === 'move') this.held = out.held;
		else if (out.kind === 'drop') {
			this.held = null;
			if (out.to !== index) this.onmove(out.to);
		} else if (out.kind === 'cancel') {
			// G-20-AT-07: this Escape puts the row back; the sheet or panel around the line must not also shut on it.
			e.stopPropagation();
			this.held = null;
		}
	};

	/** The gesture is taken away (H-06 §7, #5310): the row goes back where it was, and nothing is sent. */
	cancel = (): void => {
		if (!this.lifted) return;
		const { held } = this;
		this.#pointer = null;
		this.held = null;
		this.dragging = false;
		this.dy = 0;
		this.dx = 0;
		const { title, index, sr } = this.where();
		this.#say(sr.putBack(title, (held?.from ?? index) + 1));
	};

	/** Blur drops it where it is (C-ROW-02). */
	blur = (): void => {
		const held = this.held;
		if (!held) return;
		const { index, title, sr } = this.where();
		this.held = null;
		this.#say(held.at === index ? sr.droppedSame(title, held.at + 1) : sr.dropped(title, held.at + 1));
		if (held.at !== index) this.onmove(held.at);
	};

	down = (e: PointerEvent): void => {
		if (this.#pointer !== null || e.button > 0) return;
		this.#pointer = e.pointerId;
		this.dragging = true;
		this.#startY = e.clientY;
		this.#startX = e.clientX;
		this.#rest = restRows((e.currentTarget as HTMLElement).closest<HTMLElement>('[data-line-row]'));
		try {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		} catch {
			// A pointer the browser no longer tracks: the drag still runs on the grip's own events.
		}
	};

	move = (e: PointerEvent): void => {
		if (e.pointerId !== this.#pointer) return;
		this.dy = e.clientY - this.#startY;
		if (this.#rest.xs) this.dx = e.clientX - this.#startX;
	};

	// shortcut: the dragged row follows the finger and the drop lands by the rows' measured places; the others do not
	// slide aside until the list re-renders. Upgrade when TheLine (C1b) owns the list and can shift its rows live.
	up = (e: PointerEvent): void => {
		if (e.pointerId !== this.#pointer) return;
		const { index, count, min } = this.where();
		const to = dragTarget(index, count, this.dy, this.#rest, min, this.dx);
		this.#pointer = null;
		this.dragging = false;
		this.dy = 0;
		this.dx = 0;
		if (to !== index) this.onmove(to);
	};
}
