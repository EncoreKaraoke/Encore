// S-05 §3 placement by layout, as sonner's position and offsets.
// shortcut: the keyboard (visualViewport) placement is not here; it waits on a screen with a text field under the dock.

const EDGE = 'var(--enc-space-sm)';
/** The drawer covers 88 % of the screen (C-NOW): its toast sits just above that top edge. */
const OVER_DRAWER = 'calc(88dvh + var(--enc-space-xs))';
/** The room above it, down from `space.3xs` under the screen's top: a taller toast starts there and covers the drawer's
 *  top instead of going off screen (R2-26, the prototype's `align-content: safe end`; EncToast drops it). */
const ROOM_OVER_DRAWER = 'calc(12dvh - var(--enc-space-xs) - var(--enc-space-3xs))';
const OVER_DOCK = 'calc(var(--dock-h, 0px) + var(--enc-space-xs))';
/** The room above the dock, the same way: a two-line phase prompt is taller, and went off the top (#5381). */
const ROOM_OVER_DOCK =
	'calc(100dvh - var(--dock-h, 0px) - var(--enc-space-xs) - var(--enc-space-3xs) - env(safe-area-inset-top, 0px))';
/** The canvas's toast slot (wide.md §2 Toast): in from the centre column's left edge, at most 24rem wide. */
const CANVAS_EDGE = 'var(--enc-space-base)';
const CANVAS_TOAST_W = '24rem';
/** Over the band, and over its "Reconnecting…" line while that shows (`--conn-h`, shell.css). */
const OVER_BAND = 'calc(var(--dock-h, 0px) + var(--conn-h, 0px) + var(--enc-space-xs))';
/** Under a moment's top row (its `space.xs` padding, a 56 px row with Back and the title), so both stay clear (#2792).
 *  `--enc-toast-drop`: a moment whose one field sits right under that row (G-02) moves the toast below it (#5194). */
const UNDER_TOP_ROW =
	'calc(env(safe-area-inset-top, 0px) + var(--enc-space-xs) * 2 + var(--enc-size-action) + var(--enc-toast-drop, 0px))';

export interface ToasterPlace {
	position: 'bottom-center' | 'top-center' | 'bottom-left';
	offset: { top?: string; bottom?: string; left: string; right: string };
	/** Wide only: the toast's own width (sonner's unstyled toasts are as wide as their words otherwise). */
	width?: string;
	/** Drawer open on a phone or tablet: the height a toast fits in above the drawer. */
	room?: string;
}

/** `top`: a full-screen moment, under its top row so Start and I'm in stay clear below and Back above. `canvas`
 *  (ENC-NGW-002, AT-W-06, from 37.5em): one slot just above the band at the centre column's left edge, at most 24rem
 *  wide; the canvas has no drawer, and a sheet over it is centred, so neither moves it.
 *  `sheetOpen` (phone): a toast that shows while a bottom sheet is still up (G-32's Username changed, back on the
 *  password sheet) goes to the top too, so it never covers the sheet's footer button. */
export function toasterPlace(at: 'dock' | 'top', drawerOpen: boolean, canvas = false, sheetOpen = false): ToasterPlace {
	if (at === 'top' || (sheetOpen && !canvas))
		return { position: 'top-center', offset: { top: UNDER_TOP_ROW, left: EDGE, right: EDGE } };
	if (canvas)
		return {
			position: 'bottom-left',
			offset: { bottom: OVER_BAND, left: CANVAS_EDGE, right: EDGE },
			width: `min(100% - ${CANVAS_EDGE} * 2, ${CANVAS_TOAST_W})`
		};
	const offset = { bottom: drawerOpen ? OVER_DRAWER : OVER_DOCK, left: EDGE, right: EDGE };
	return { position: 'bottom-center', offset, room: drawerOpen ? ROOM_OVER_DRAWER : ROOM_OVER_DOCK };
}
