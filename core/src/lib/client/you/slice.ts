// ENC-NGYOU-001 Tonight (you.md §2, NG-048): the line from Now to your last song as blocks, one per song, split into
// rounds at the line's round markers. Stepped out, the whole line shows, your kept songs after it, outlined.

export interface Block {
	id: string;
	title: string;
	/** Yours: lit, labelled, and a door to Your song. */
	yours: boolean;
	/** Yours, out of the line: outlined, with no place. */
	held: boolean;
	/** The place in the line, from 1. */
	place: number | null;
	/** The label drops a line, clear of the one before it. */
	lo: boolean;
	/** No room for the label on either line. */
	bare: boolean;
	/** The label sits from the block's left edge (the slice's first blocks) or ends at its right (the last block). */
	start: boolean;
	end: boolean;
}

/** A block plus its gap at 390 px, until LineSlice has measured the real one (`blockPx`). */
export const BLOCK_PX = 26;
// shortcut: a character of the small type is estimated, not measured; measure the text if labels clash in real use.
const CHAR_PX = 7;
const ROUND_GAP_PX = 5;
const CLEAR_PX = 8;

export function sliceOf(
	line: readonly { id: string; mine: boolean; title: string }[],
	markers: ReadonlyMap<number, number>,
	out: readonly { id: string; title: string }[],
	blockPx = BLOCK_PX
): Block[][] {
	const last = line.findLastIndex((x) => x.mine);
	if (last < 0 && out.length === 0) return [];
	const upto = out.length ? line.length : last + 1;
	const block = (x: { id: string; title: string }, yours: boolean, held: boolean, place: number | null): Block => ({
		id: x.id,
		title: x.title,
		yours,
		held,
		place,
		lo: false,
		bare: false,
		start: false,
		end: false
	});
	const groups: Block[][] = [];
	line.slice(0, upto).forEach((x, i) => {
		if (i === 0 || markers.has(i)) groups.push([]);
		groups.at(-1)!.push(block(x, x.mine, false, i + 1));
	});
	if (out.length) groups.push(out.map((x) => block(x, true, true, null)));
	labelRows(groups, blockPx);
	return groups;
}

/** Each label centred under its block (from its left edge at the slice's start, to its right edge at the end), dropped
 *  a line when it would touch the last one on the top line. */
function labelRows(groups: Block[][], pitch: number): void {
	let x = 0;
	let topEnd = -Infinity;
	let loEnd = -Infinity;
	const all = groups.flat();
	groups.forEach((g, gi) => {
		if (gi > 0) x += ROUND_GAP_PX;
		for (const b of g) {
			const left = x;
			x += pitch;
			if (!b.yours) continue;
			const width = b.title.length * CHAR_PX;
			const centre = left + pitch / 2;
			b.end = b === all.at(-1);
			b.start = !b.end && centre < width / 2;
			const from = b.end ? x - width : b.start ? left : centre - width / 2;
			if (from >= topEnd + CLEAR_PX) topEnd = from + width;
			else if (from >= loEnd + CLEAR_PX) [b.lo, loEnd] = [true, from + width];
			// No room on either line: the block keeps its name for a screen reader, unlabelled.
			else b.bare = true;
		}
	});
}
