// Layout state (01 §4.5): this page's size class and pointer, plus the session-only view state the shell sets.
import { MediaQuery } from 'svelte/reactivity';
import { COARSE_QUERY, TABLET_QUERY, WIDE_QUERY, pointerOf, sizeOf } from './layout-queries';

class Layout {
	#tablet = new MediaQuery(TABLET_QUERY, false);
	#wide = new MediaQuery(WIDE_QUERY, false);
	#coarse = new MediaQuery(COARSE_QUERY, true);

	size = $derived(sizeOf(this.#tablet.current, this.#wide.current));
	pointer = $derived(pointerOf(this.#coarse.current));
	keyboardUp = $state(false);
	panelOpen = $state(false);
	drawerAt = $state<'song' | 'line'>('song');
	lineView = $state<'everyone' | 'mine'>('everyone');
	/** The drawer's song card is compact (C-DRW-05), so it shows no offline note of its own; set by PartyNowCard. */
	cardCompact = $state(false);
	/** A screen's own `<title>` where one route shows several screens (/turn's On deck, R5-29); set by that page. */
	screenTitle = $state<string | null>(null);
}

export const layout = new Layout();
