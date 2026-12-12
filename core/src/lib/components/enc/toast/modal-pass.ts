// S-05 §5 (#5503): an open modal's focus trap (bits-ui) pulls focus outside it back in, so the toaster, outside every
// modal, joins the end of the top one's Tab loop and takes focus from Tab or Alt+T; Tab out of it goes back in.

const TABBABLE =
	'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** The modal whose trap is live: bits-ui portals each open one to the end of <body>, so the last is on top. */
function topModal(): HTMLElement | null {
	const open = document.querySelectorAll<HTMLElement>('[aria-modal="true"][data-state="open"]');
	return open[open.length - 1] ?? null;
}

function stops(root: HTMLElement): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter(
		(el) => el.getClientRects().length > 0 && !el.closest('[inert]')
	);
}

/** Where a Tab goes when it crosses between the top modal and the toaster, or null when it stays where it is. */
function tabTarget(modal: HTMLElement, toaster: HTMLElement, at: Element | null, back: boolean): HTMLElement | null {
	const toast = stops(toaster);
	if (!toast.length) return null;
	const own = stops(modal);
	if (at && toaster.contains(at)) {
		// Out of the toast's last stop (or before its first, from the list sonner's Alt+T focuses) into the modal.
		const i = toast.indexOf(at as HTMLElement);
		const leaves = back ? i <= 0 : i === toast.length - 1;
		return leaves ? ((back ? own.at(-1) : own[0]) ?? modal) : null;
	}
	if (!own.length || at !== (back ? own[0] : own.at(-1))) return null;
	return (back ? toast.at(-1) : toast[0]) ?? null;
}

export function passModalFocus(toaster: HTMLElement): { destroy: () => void } {
	// Focus landing in the toaster stops at the window, before the modal's trap hears it. The toast's own focus hold
	// listens to `focus`, which this leaves alone.
	const focusin = (e: FocusEvent) => {
		if (e.target instanceof Node && toaster.contains(e.target) && topModal()) e.stopImmediatePropagation();
	};
	// Ahead of the modal's own Tab wrap, which would skip the toast.
	const keydown = (e: KeyboardEvent) => {
		if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return;
		const modal = topModal();
		const to = modal && tabTarget(modal, toaster, document.activeElement, e.shiftKey);
		if (!to) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		to.focus();
	};
	window.addEventListener('focusin', focusin, true);
	window.addEventListener('keydown', keydown, true);
	return {
		destroy: () => {
			window.removeEventListener('focusin', focusin, true);
			window.removeEventListener('keydown', keydown, true);
		}
	};
}
