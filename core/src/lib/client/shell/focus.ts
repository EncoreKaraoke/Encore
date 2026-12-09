// Where focus goes when the thing that had it goes away or the page changes (G-19 §6, S-01 §6): the page's heading,
// made focusable with tabindex=-1, never the page's top.
import type { AfterNavigate } from '@sveltejs/kit';

/** Focus the new screen's heading (its `h1`, else `h2`). False when the page has none. */
export function focusPageHeading(): boolean {
	const root = document.body;
	const heading = root.querySelector<HTMLElement>('main h1, h1') ?? root.querySelector<HTMLElement>('main h2, h2');
	if (!heading) return false;
	if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
	heading.focus({ preventScroll: true });
	return true;
}

/** For `afterNavigate`: on arrival from another of the app's pages, focus the heading, as the tabs do (#4238). True
 *  then; false on a first load or a same-page URL change, which keep focus where it is. */
export function focusOnArrival(nav: AfterNavigate): boolean {
	if (nav.type === 'enter' || !nav.from || nav.from.url.pathname === nav.to?.url.pathname) return false;
	focusPageHeading();
	return true;
}
