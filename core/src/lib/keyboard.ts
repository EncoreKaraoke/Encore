/** The on-screen keyboard (#1475): a text field has focus AND `visualViewport` has shrunk. Neither alone: a focused
 *  field with a hardware keyboard leaves the dock alone, and so does a window made shorter by hand or a split screen. */

/** The viewport has lost at least this much of its tallest height at this width. A URL bar folding away is ~60 px. */
export const KEYBOARD_MIN_PX = 150;

/** Whether a keyboard is up, given the visible height now and the tallest seen at this width. */
export function keyboardUp(height: number, tallest: number): boolean {
	return tallest - height >= Math.max(KEYBOARD_MIN_PX, tallest * 0.2);
}

/** A field the on-screen keyboard opens for. */
export function typing(el: Element | null): boolean {
	if (!el) return false;
	if (el instanceof HTMLTextAreaElement || (el as HTMLElement).isContentEditable) return true;
	return (
		el instanceof HTMLInputElement && !/^(button|checkbox|radio|range|submit|reset|file|image|color)$/.test(el.type)
	);
}

/** Calls `onchange` with whether the keyboard is up, now and on every viewport resize or focus move. Returns the
 *  unsubscribe. A rotation is a new width, so the tallest height is measured again. */
export function watchKeyboard(onchange: (up: boolean) => void): () => void {
	const vv = window.visualViewport;
	if (!vv) return () => {};
	let width = vv.width;
	let tallest = vv.height;
	let up = false;
	const read = () => {
		if (Math.abs(vv.width - width) > 1) {
			width = vv.width;
			tallest = vv.height;
		}
		tallest = Math.max(tallest, vv.height);
		const now = typing(document.activeElement) && keyboardUp(vv.height, tallest);
		if (now !== up) onchange((up = now));
	};
	read();
	vv.addEventListener('resize', read);
	document.addEventListener('focusin', read);
	document.addEventListener('focusout', read);
	return () => {
		vv.removeEventListener('resize', read);
		document.removeEventListener('focusin', read);
		document.removeEventListener('focusout', read);
	};
}
