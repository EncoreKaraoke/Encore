// Layout state (01 §4.5): this page's size class and pointer, plus the session-only view state the shell sets.
import { MediaQuery } from 'svelte/reactivity';
import { COARSE_QUERY, TABLET_QUERY, WIDE_QUERY, pointerOf, sizeOf } from './layout-queries';
import type { DrawerPart } from './drawer/snaps';

class Layout {
	#tablet = new MediaQuery(TABLET_QUERY, false);
	#wide = new MediaQuery(WIDE_QUERY, false);
	#coarse = new MediaQuery(COARSE_QUERY, true);

	size = $derived(sizeOf(this.#tablet.current, this.#wide.current));
	pointer = $derived(pointerOf(this.#coarse.current));
	keyboardUp = $state(false);
	panelOpen = $state(false);
	drawerAt = $state<DrawerPart>('song');
	lineView = $state<'everyone' | 'mine'>('everyone');
}

export const layout = new Layout();
