/** A vertical swipe on ONE handle: the dock's card opens the Queue sheet (#1558), the sheet's grabber closes it.
 *  Only those listen, so a drag on the page opens nothing (CLAIM 3). */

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
		// No pointer capture (#1558): it would send a tap on the card's heart to the card. The release is read on the
		// window instead, so a mouse let go outside the handle still settles.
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
	const cancel = () => (start = null);
	node.addEventListener('pointerdown', down);
	window.addEventListener('pointerup', up);
	window.addEventListener('pointercancel', cancel);
	node.addEventListener('click', click, true);
	return {
		update: (next: typeof handlers) => void (handlers = next),
		destroy: () => {
			node.removeEventListener('pointerdown', down);
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', cancel);
			node.removeEventListener('click', click, true);
		}
	};
}
