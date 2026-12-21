// The page's size class and pointer (01 §4.5), for the kit's parts and the screens' layout store alike (#5852: a part
// never reads a screen module).
import { MediaQuery } from 'svelte/reactivity';
import { COARSE_QUERY, TABLET_QUERY, WIDE_QUERY, pointerOf, sizeOf } from './layout-queries';

class Viewport {
	#tablet = new MediaQuery(TABLET_QUERY, false);
	#wide = new MediaQuery(WIDE_QUERY, false);
	#coarse = new MediaQuery(COARSE_QUERY, true);

	size = $derived(sizeOf(this.#tablet.current, this.#wide.current));
	pointer = $derived(pointerOf(this.#coarse.current));
}

export const viewport = new Viewport();
