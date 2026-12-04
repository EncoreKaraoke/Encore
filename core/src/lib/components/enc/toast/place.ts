// S-05 §3 placement by layout, as sonner's position and offsets.
// shortcut: the keyboard (visualViewport) placement is not here; it waits on a screen with a text field under the dock.

const EDGE = 'var(--enc-space-sm)';
/** The drawer covers 88 % of the screen (C-NOW): its toast sits just above that top edge. */
const OVER_DRAWER = 'calc(88dvh + var(--enc-space-xs))';
const OVER_DOCK = 'calc(var(--dock-h, 0px) + var(--enc-space-xs))';
/** Wide: the page column starts at the rail's edge (`--enc-rail-w`, ENC-WIDE-001); 0 with no rail. */
const PAST_RAIL = `calc(var(--enc-rail-w, 0px) + ${EDGE})`;

export interface ToasterPlace {
	position: 'bottom-center' | 'top-center' | 'bottom-left';
	offset: { top?: string; bottom?: string; left: string; right: string };
}

/** `top`: a full-screen moment, under the top edge so Start and I'm in stay clear (`size.tap`). `wide` (≥ 64em,
 *  C-TST-01): bottom-left of the page column, above the strip; the drawer is a side panel there, so it moves nothing. */
export function toasterPlace(at: 'dock' | 'top', drawerOpen: boolean, wide = false): ToasterPlace {
	if (at === 'top') return { position: 'top-center', offset: { top: 'var(--enc-size-tap)', left: EDGE, right: EDGE } };
	if (wide) return { position: 'bottom-left', offset: { bottom: OVER_DOCK, left: PAST_RAIL, right: EDGE } };
	return {
		position: 'bottom-center',
		offset: { bottom: drawerOpen ? OVER_DRAWER : OVER_DOCK, left: EDGE, right: EDGE }
	};
}
