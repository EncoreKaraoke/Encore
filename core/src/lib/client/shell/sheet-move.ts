// #5495: the Singing sheet goes back down into the Now bar. Over a (client) page it is an overlay that falls as it
// leaves (#5515, SingingOverlay); on `/turn` it is a page of its own, so closing it to home is a view transition over
// the navigation: the page it goes to is already there as it falls (the CSS is Singing's). No API, or reduced
// motion: a cut.
import { onNavigate } from '$app/navigation';
import { motion } from '$lib/design/motion';
import { focusPageHeading } from '$lib/components/enc/page-heading';

let next = false;

/** S-06 §6: closed, focus goes back to its opener, the mini-bar's handle, or the page's heading where there is no
 *  handle (wide's strip has none). Never the top. */
export function focusOpener(): void {
	const handle = document.querySelector<HTMLElement>('[data-region="nowbar"] .handle');
	if (handle) handle.focus({ preventScroll: true });
	else focusPageHeading();
}

/** The next navigation is `/turn`'s Singing sheet closing. */
export const markSheetMove = (): void => void (next = true);

/** Called by Singing, which is mounted for the move. */
export function useSheetMove(): void {
	onNavigate((nav) => {
		const move = next;
		next = false;
		if (!move) return;
		void nav.complete.then(focusOpener, () => {});
		if (motion.reduced || !document.startViewTransition) return;
		const root = document.documentElement;
		return new Promise<void>((ready) => {
			root.dataset.sheetMove = 'fall';
			const vt = document.startViewTransition(async () => {
				ready();
				await nav.complete;
			});
			void vt.finished.finally(() => delete root.dataset.sheetMove);
		});
	});
}
