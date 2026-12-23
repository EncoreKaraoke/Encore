// Layout state (01 §4.5): this page's size class and pointer (the kit's viewport), plus the session-only view state
// the shell sets.
import { viewport } from '$lib/components/enc/viewport.svelte';
import type { DrawerPart } from './drawer/snaps';

class Layout {
	get size() {
		return viewport.size;
	}
	get pointer() {
		return viewport.pointer;
	}
	/** ENC-NGW-001: the wide canvas, wider than `breakpoint.tablet` (NG-068); the phone shell at and under it. The
	 *  drawer is the side panel there, as it was at 64em and up. */
	get canvas() {
		return viewport.size !== 'phone';
	}
	keyboardUp = $state(false);
	panelOpen = $state(false);
	drawerAt = $state<DrawerPart>('song');
	lineView = $state<'everyone' | 'mine'>('everyone');
}

export const layout = new Layout();
