// C-02 Turns: the quiet-phone choices. Pure, so unit-tested.

/** C-02 §4: 2, 5 and 10 min; a room that already holds another value (today's 90) shows it as a fourth option until
 *  someone picks one of the three (G31 → D-43), so the pressed option is always the room's. */
export function graceOptions(current: number): number[] {
	const base = [2, 5, 10];
	return base.includes(current) ? base : [...base, current].sort((a, b) => a - b);
}
