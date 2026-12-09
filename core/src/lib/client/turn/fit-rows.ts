/** G-22 packed (DL-BLD-81): how many "Before you" rows to show, whole rows only. `bottoms` are the rows' bottom
 *  edges, `end` the lowest a row may reach with every row shown, `more` the height the "+{n} more" row takes when
 *  some are left out. At least `floor` rows stay, so the list is never cut down to nothing (`rowFloor`). */
export function fitRows(bottoms: number[], end: number, more: number, floor: number): number {
	if (!bottoms.length || bottoms.at(-1)! <= end) return bottoms.length;
	const fits = bottoms.filter((b) => b <= end - more).length;
	return Math.min(bottoms.length, Math.max(fits, floor));
}

/** #4427: no row is ever cut under the actions. At 100 % two rows always stay; at 130 % only the rows that fit whole,
 *  so one when it fits and, when not one does, only the "+{n} more" line. */
export const rowFloor = (textSize: number): number => (textSize >= 130 ? 0 : 2);
