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

/** A browse screen's first filter chip (All): where Show all leaves focus, as its card goes (G-07 §6, #4999). */
export const firstChip = (): HTMLElement | null =>
	document.querySelector<HTMLElement>('[data-region="browse-filters"] [data-slot="toggle-group-item"]');

const ROW_CONTROL = 'button:not([disabled]), a[href]';

/** Focus the last row's first control, else the heading: a failed next page's Try again keeps the reader's place, where
 *  the new rows join. */
export function focusLastRow(list: HTMLElement | null | undefined): void {
	const control = list?.lastElementChild?.querySelector<HTMLElement>(ROW_CONTROL);
	if (control) control.focus();
	else focusPageHeading();
}

/** For a list (`use:keepRowFocus` on its `ul`): a row that leaves while it holds focus (a live filter dropping it, G-07
 *  §7) hands focus to the next row's first control, else the one before, else the heading (#4999). */
export function keepRowFocus(list: HTMLElement): { destroy: () => void } {
	let holding: Element | null = null;
	const onIn = (e: FocusEvent) => (holding = (e.target as Element).closest('li'));
	// Focus moving on lets go; a row's removal gives no `relatedTarget`, so the row keeps its hold.
	const onOut = (e: FocusEvent) => {
		if (e.relatedTarget instanceof Node && !list.contains(e.relatedTarget)) holding = null;
	};
	const watch = new MutationObserver((records) => {
		const row = holding;
		if (!row || row.isConnected) return;
		holding = null;
		const at = records.find((r) => [...r.removedNodes].includes(row));
		const lost = !document.activeElement || document.activeElement === document.body;
		if (!at || !lost) return;
		// Past the framework's comment anchors, and any row that left with it.
		const rowFrom = (n: Node | null, step: (n: Node) => Node | null): HTMLElement | null => {
			while (n && !(n instanceof HTMLElement && n.isConnected)) n = step(n);
			return n;
		};
		const near = rowFrom(at.nextSibling, (n) => n.nextSibling) ?? rowFrom(at.previousSibling, (n) => n.previousSibling);
		const control = near?.querySelector<HTMLElement>(ROW_CONTROL);
		if (control) control.focus();
		else focusPageHeading();
	});
	list.addEventListener('focusin', onIn);
	list.addEventListener('focusout', onOut);
	watch.observe(list, { childList: true });
	return {
		destroy() {
			watch.disconnect();
			list.removeEventListener('focusin', onIn);
			list.removeEventListener('focusout', onOut);
			// The last row left, and the list with it (the empty card takes its place): the heading, once it's gone.
			if (holding)
				queueMicrotask(() => {
					if (!document.activeElement || document.activeElement === document.body) focusPageHeading();
				});
		}
	};
}

/** For `afterNavigate`: on arrival from another of the app's pages, focus the heading, as the tabs do (#4238). True
 *  then; false on a first load or a same-page URL change, which keep focus where it is. */
export function focusOnArrival(nav: AfterNavigate): boolean {
	if (nav.type === 'enter' || !nav.from || nav.from.url.pathname === nav.to?.url.pathname) return false;
	focusPageHeading();
	return true;
}
