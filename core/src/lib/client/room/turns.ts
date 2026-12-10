// C-02 Turns: the segmented rows' choices. Pure, so unit-tested.

/** `base`, plus a value the room already holds outside it as one more option until someone picks one of `base`, so
 *  the pressed option is always the room's (G31 → D-43). */
const withCurrent = (base: number[], current: number) =>
	base.includes(current) ? base : [...base, current].sort((a, b) => a - b);

/** C-02 §4: 2, 5 and 10 min (today's 90 shows as a fourth). */
export const graceOptions = (current: number): number[] => withCurrent([2, 5, 10], current);
