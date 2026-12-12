// #5495: the Singing sheet rises over the tabs from the Now bar and goes back down into it. It is `/turn`, a page of
// its own, so the move is a view transition over the navigation: the page under it is the real one, still on screen
// while the sheet rises and already there as it falls (the CSS is Singing's). No API, or reduced motion: a cut.
import { onNavigate } from '$app/navigation';
import { motion } from '$lib/design/motion';
import { focusPageHeading } from '$lib/client/shell/focus';

type Move = 'rise' | 'fall';
let next: Move | null = null;

/** The bar's handle, or the page's heading where there is no handle (wide's strip has none). */
function focusOpener(): void {
	const handle = document.querySelector<HTMLElement>('[data-region="nowbar"] .handle');
	if (handle) handle.focus({ preventScroll: true });
	else focusPageHeading();
}

/** The next navigation is the sheet's own open or close. */
export const markSheetMove = (move: Move): void => void (next = move);

/** Called by the components on either side (the Now bar's and Singing), so one of them is mounted for each move. */
export function useSheetMove(): void {
	onNavigate((nav) => {
		const move = next;
		next = null;
		// S-06 §6: closed, focus goes back to its opener, the mini-bar's handle (on the page now under it), never the top.
		if (move === 'fall') void nav.complete.then(focusOpener, () => {});
		if (!move || motion.reduced || !document.startViewTransition) return;
		const root = document.documentElement;
		return new Promise<void>((ready) => {
			root.dataset.sheetMove = move;
			const vt = document.startViewTransition(async () => {
				ready();
				await nav.complete;
			});
			void vt.finished.finally(() => delete root.dataset.sheetMove);
		});
	});
}
