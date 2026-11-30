/** A vertical swipe on ONE handle (#1475): the dock's grab handle opens the Queue sheet, the sheet's closes it. Only
 *  the handle listens, so a drag anywhere else on the dock or the page opens nothing (CLAIM 3). */

/** A swipe travels at least this far; anything shorter is a tap, which the handle's own click answers. */
export const SWIPE_PX = 32;

/** Which way a pointer that travelled `dy` px vertically and `dx` px across swiped, if it swiped at all. */
export function swipeDirection(dy: number, dx = 0): 'up' | 'down' | null {
	if (Math.abs(dy) < SWIPE_PX || Math.abs(dx) > Math.abs(dy)) return null;
	return dy < 0 ? 'up' : 'down';
}

/** `use:swipe={{ up, down }}`. A swipe swallows the click that follows it, so it acts once. */
export function swipe(node: HTMLElement, handlers: { up?: () => void; down?: () => void }) {
	let start: { x: number; y: number; id: number } | null = null;
	let swallow = false;
	const down = (e: PointerEvent) => {
		// A touch swipe fires no click after it, so the flag from the last one ends at the next press.
		swallow = false;
		start = { x: e.clientX, y: e.clientY, id: e.pointerId };
		node.setPointerCapture?.(e.pointerId);
	};
	const up = (e: PointerEvent) => {
		if (!start || e.pointerId !== start.id) return;
		const dir = swipeDirection(e.clientY - start.y, e.clientX - start.x);
		start = null;
		if (!dir) return;
		swallow = true;
		handlers[dir]?.();
	};
	const click = (e: MouseEvent) => {
		if (!swallow) return;
		swallow = false;
		e.stopImmediatePropagation();
		e.preventDefault();
	};
	node.addEventListener('pointerdown', down);
	node.addEventListener('pointerup', up);
	node.addEventListener('pointercancel', () => (start = null));
	node.addEventListener('click', click, true);
	return {
		update: (next: typeof handlers) => void (handlers = next),
		destroy: () => {
			node.removeEventListener('pointerdown', down);
			node.removeEventListener('pointerup', up);
			node.removeEventListener('click', click, true);
		}
	};
}
