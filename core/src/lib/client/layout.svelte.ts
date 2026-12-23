// Layout state (01 §4.5): this page's size class and pointer (the kit's viewport), plus the session-only view state
// the shell sets.
import { MediaQuery } from 'svelte/reactivity';
import { CANVAS_QUERY } from '$lib/components/enc/layout-queries';
import { viewport } from '$lib/components/enc/viewport.svelte';
import type { DrawerPart } from './drawer/snaps';

class Layout {
	#canvas = new MediaQuery(CANVAS_QUERY, false);
	get size() {
		return viewport.size;
	}
	get pointer() {
		return viewport.pointer;
	}
	/** ENC-NGW-001: the wide canvas, from `breakpoint.tablet` up (AT-W-35, NG-068: 600 px is the canvas); the phone
	 *  shell under it. The drawer is the side panel there, as it was at 64em and up. */
	get canvas() {
		return this.#canvas.current;
	}
	keyboardUp = $state(false);
	panelOpen = $state(false);
	drawerAt = $state<DrawerPart>('song');
	lineView = $state<'everyone' | 'mine'>('everyone');
}

export const layout = new Layout();
