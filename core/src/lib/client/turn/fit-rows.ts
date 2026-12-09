/** G-22 packed (DL-BLD-81): how many "Before you" rows to show, whole rows only. `bottoms` are the rows' bottom
 *  edges, `end` the lowest a row may reach with every row shown, `more` the height the "+{n} more" row takes when
 *  some are left out. At least `floor` rows stay, so the list is never cut down to nothing. */
export function fitRows(bottoms: number[], end: number, more: number, floor: number): number {
	if (!bottoms.length || bottoms.at(-1)! <= end) return bottoms.length;
	const fits = bottoms.filter((b) => b <= end - more).length;
	return Math.min(bottoms.length, Math.max(fits, floor));
}
