// #3732: the "middle dot" separator, as characters rather than words, so a shared part (DotLine) can split a line
// without reading copy (#5852). A no-break space before the dot keeps it on the line of the item before it, and the
// line may only break after it, so a wrapped line never starts with a dot. `$lib/copy/sep` builds on these.
// ASCII source (AR-37): the characters are built from their code points.

const DOT = String.fromCharCode(0xb7);
/** No-break space, dot, space. */
export const SEP = `${String.fromCharCode(0xa0)}${DOT} `;
/** A dot with a plain space each side, as a catalogue may write it. */
export const SPACED = ` ${DOT} `;

/** The items of an "a · b · c" line, for `DotLine` (DL-BLD-78), which draws each dot itself. */
export const splitDots = (s: string): string[] =>
	s
		.split(SEP)
		.flatMap((p) => p.split(SPACED))
		.map((p) => p.trim())
		.filter(Boolean);
