// S-05 §3 placement by layout, as sonner's position and offsets.
// shortcut: the keyboard (visualViewport) and wide (≥ 64em, beside the rail) placements are not here; the wide one is
// phase 5's (ENC-WIDE), the keyboard one waits on a screen with a text field under the dock.

const EDGE = 'var(--enc-space-sm)';
/** The drawer covers 88 % of the screen (C-NOW): its toast sits just above that top edge. */
const OVER_DRAWER = 'calc(88dvh + var(--enc-space-xs))';
const OVER_DOCK = 'calc(var(--dock-h, 0px) + var(--enc-space-xs))';

export interface ToasterPlace {
	position: 'bottom-center' | 'top-center';
	offset: { top?: string; bottom?: string; left: string; right: string };
}

/** `top`: a full-screen moment, under the top edge so Start and I'm in stay clear (`size.tap`). */
export function toasterPlace(at: 'dock' | 'top', drawerOpen: boolean): ToasterPlace {
	if (at === 'top') return { position: 'top-center', offset: { top: 'var(--enc-size-tap)', left: EDGE, right: EDGE } };
	return {
		position: 'bottom-center',
		offset: { bottom: drawerOpen ? OVER_DRAWER : OVER_DOCK, left: EDGE, right: EDGE }
	};
}
