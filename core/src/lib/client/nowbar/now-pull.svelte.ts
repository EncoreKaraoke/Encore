// G-18 §6 (C-SHT-05): the phone's one pull-up, shared by the Now bar's pill (its handle) and the drawer it reveals,
// which the layout mounts. The bar says where a release opens, as a tap of the pill would (#4962).
import { PullUp } from '$lib/components/enc/sheet/useSheetDrag.svelte';
import { SNAPS } from '$lib/client/drawer/snaps';

const none = (): void => {};
let opener: () => void = none;

/**
 * The pill's tap handler, so a pull opens the same place. The returned function takes it back, as the bar unmounts:
 * a handler left here holds the unmounted bar's layout, and its whole DOM, after the phone leaves it (#5290).
 */
export function onPullOpen(fn: () => void): () => void {
	opener = fn;
	return () => {
		if (opener === fn) opener = none;
	};
}

export const nowPull = new PullUp(
	() => SNAPS[0] * window.innerHeight,
	() => opener()
);
