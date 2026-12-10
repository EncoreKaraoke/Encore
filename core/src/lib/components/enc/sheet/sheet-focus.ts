// S-06 §6 (#4989, #5157): as a sheet closes, focus goes back to its opener; when closing took that away (a row's
// Remove), to the heading of the list it was in; when there never was one (a deep link, a sheet the room opened), to
// the page's heading. Never to the page's top.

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
	const back = el?.isConnected ? el : list?.isConnected ? list : document.querySelector<HTMLElement>('main h1, h1');
	if (!back) return false;
	if (back !== el && !back.hasAttribute('tabindex')) back.setAttribute('tabindex', '-1');
	back.focus();
	return true;
}
