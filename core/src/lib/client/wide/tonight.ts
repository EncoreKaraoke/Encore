// ENC-NGW-001 (wide.md §4 Panes): the Tonight bar while the Line is folded. One segment per turn in the line, split
// into rounds where the line's round markers fall, your own labelled by their place (1 is next up).
export interface TonightSeg {
	place: number;
	mine: boolean;
}

/** `markers`: the index a round starts at → its number, as `roundMarkersOf` counts them. */
export function tonightOf(mine: readonly boolean[], markers: ReadonlyMap<number, number>): TonightSeg[][] {
	const rounds: TonightSeg[][] = [];
	mine.forEach((m, i) => {
		if (!rounds.length || (i > 0 && markers.has(i))) rounds.push([]);
		rounds[rounds.length - 1]!.push({ place: i + 1, mine: m });
	});
	return rounds;
}
