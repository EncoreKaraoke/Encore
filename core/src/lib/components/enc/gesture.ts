// The one gesture classifier (02 C6 C-ROW-03, C9 C-SHT-04): a drag engages on an axis only once it is past a 10 px slop
// and twice as far along that axis as across it; before that it is nothing, and a scroll wins the gesture.

export const SLOP_PX = 10;
export const AXIS_RATIO = 2;

/** 'x' or 'y' once the drag has picked an axis, else null (still inside the slop, or too diagonal to tell). */
export function classifyDrag(dx: number, dy: number, slop = SLOP_PX, ratio = AXIS_RATIO): 'x' | 'y' | null {
	const ax = Math.abs(dx);
	const ay = Math.abs(dy);
	if (Math.max(ax, ay) <= slop) return null;
	if (ax > ratio * ay) return 'x';
	if (ay > ratio * ax) return 'y';
	return null;
}

/** C-ROW-03: the swipe Remove is 88 px wide; released past half of it the row stays open, past 60 % of the row it goes. */
export const REMOVE_PX = 88;
export const OPEN_PX = REMOVE_PX / 2;
export const REMOVE_RATIO = 0.6;

/** What a swipe left released `pulled` px (positive = left) on a row `width` px wide does. */
export function swipeRelease(pulled: number, width: number): 'remove' | 'open' | 'close' {
	if (width > 0 && pulled >= width * REMOVE_RATIO) return 'remove';
	if (pulled >= OPEN_PX) return 'open';
	return 'close';
}
