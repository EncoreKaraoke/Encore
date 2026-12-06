// Putting focus back on a moved row's grip, whose element no longer exists after the move (LineRow). The old Queue
// tab's drag wiring that lived here went with `/queue`.

/**
 * Puts focus back on the grip of entry `entryId`, RE-FOUND BY ATTRIBUTE. A move recreates the row's DOM at its new
 * position, so the element the gesture began on is detached and focusing the captured reference puts focus nowhere
 * (`activeElement` was `<body>` after an Escape). `fallback` covers a row that has left the queue entirely.
 *
 * Call it after the DOM has been patched — `tick()` on the caller's side — or it searches the pre-move list.
 */
export function focusGrip(entryId: string | null, fallback?: HTMLElement | null): void {
	const moved = entryId ? (document.querySelector(`[data-grip="${CSS.escape(entryId)}"]`) as HTMLElement | null) : null;
	(moved ?? fallback)?.focus?.();
}
