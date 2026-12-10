// G-18 §6 (C-SHT-05): the phone's one pull-up, shared by the Now bar's pill (its handle) and the drawer it reveals,
// which the layout mounts. The bar says where a release opens, as a tap of the pill would (#4962).
import { PullUp } from '$lib/components/enc/sheet/useSheetDrag.svelte';
import { SNAPS } from '$lib/client/drawer/snaps';

let opener: () => void = () => {};

/** The pill's tap handler, so a pull opens the same place. */
export function onPullOpen(fn: () => void): void {
	opener = fn;
}

export const nowPull = new PullUp(
	() => SNAPS[0] * window.innerHeight,
	() => opener()
);
