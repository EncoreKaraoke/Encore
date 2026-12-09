/** G-22 packed (DL-BLD-81): how many "Before you" rows to show, whole rows only. `bottoms` are the rows' bottom
 *  edges, `end` the lowest a row may reach with every row shown, `more` the height the "+{n} more" row takes when
 *  some are left out. No row is ever cut under the actions (#4427): when not one fits, only the more line shows. */
export function fitRows(bottoms: number[], end: number, more: number): number {
	if (!bottoms.length || bottoms.at(-1)! <= end) return bottoms.length;
	return bottoms.filter((b) => b <= end - more).length;
}
