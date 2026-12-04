// Where focus goes when the thing that had it goes away or the page changes (G-19 §6, S-01 §6): the page's heading,
// made focusable with tabindex=-1, never the page's top.

/** Focus the new screen's heading (its `h1`, else `h2`). False when the page has none. */
export function focusPageHeading(): boolean {
	const root = document.querySelector('[data-ui="enc"]');
	const heading = root?.querySelector<HTMLElement>('main h1, h1') ?? root?.querySelector<HTMLElement>('main h2, h2');
	if (!heading) return false;
	if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
	heading.focus({ preventScroll: true });
	return true;
}
