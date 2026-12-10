// S-06 §6 (#4989, #5157): as a sheet closes, focus goes back to its opener; when closing took that away (a row's
// Remove), to the heading of the list it was in; when there never was one (a deep link, a sheet the room opened), to
// the page's heading. Never to the page's top.
import { focusPageHeading } from '$lib/client/shell/focus';

export interface Opener {
	el: HTMLElement | null;
	list: HTMLElement | null;
}

/** Noted as the sheet opens, before its own title takes focus. */
export function noteOpener(): Opener {
	const a = document.activeElement;
	const active = a instanceof HTMLElement && a !== document.body ? a : null;
	// A menu's item opened it (a row's ⋯): the menu goes as it closes, so its trigger is the opener.
	const menu = active?.closest<HTMLElement>('[role="menu"]');
	const trigger = menu?.id ? document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(menu.id)}"]`) : null;
	const el = trigger ?? active;
	return { el, list: el && headingOf(el) };
}

/** The nearest heading around the opener that goes with neither it nor its row: its list's, else its page's. */
function headingOf(el: HTMLElement): HTMLElement | null {
	const row = el.closest('li, [role="listitem"], [role="row"]') ?? el;
	for (let at = row.parentElement; at && at !== document.body; at = at.parentElement) {
		const h = [...at.querySelectorAll<HTMLElement>('h1, h2, h3, h4')].find((h) => !row.contains(h));
		if (h) return h;
	}
	return null;
}

/** As the sheet closes (its `onCloseAutoFocus`). True when focus is settled here, so the dialog's own return is
 *  stopped. `content` is the closing sheet. */
export function returnFocus({ el, list }: Opener, content: Element | null): boolean {
	// The page already put focus somewhere of its own (G-20 §6's next row): it stays there.
	const now = document.activeElement;
	if (!el?.isConnected && now && now !== document.body && !content?.contains(now)) return true;
	if (el?.isConnected) return (el.focus(), true);
	if (list?.isConnected) {
		if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
		list.focus();
		return true;
	}
	// No opener (a deep link, or a tap that focused nothing: WebKit, the drawer's pull-up): the page's heading without
	// scrolling, so the reader stays where they were (#5174 review).
	return focusPageHeading();
}
