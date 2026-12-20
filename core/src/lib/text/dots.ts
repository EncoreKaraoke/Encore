// #3732: the "middle dot" separator, as characters and their split, with no words of its own. `$lib/copy/sep` writes
// the copy with it; `DotLine`, a shared part, splits a line by it, so it lives outside $lib/copy (#5852 layers).
// ASCII source (AR-37): the characters are built from their code points.

const DOT = String.fromCharCode(0xb7);
/** No-break space, dot, space. */
export const SEP = `${String.fromCharCode(0xa0)}${DOT} `;
/** Space, dot, space: how a catalogue writes the dot before `keepDots` turns it into SEP. */
export const SPACED = ` ${DOT} `;

/** The items of an "a · b · c" line, for `DotLine` (DL-BLD-78), which draws each dot itself. */
export const splitDots = (s: string): string[] =>
	s
		.split(SEP)
		.flatMap((p) => p.split(SPACED))
		.map((p) => p.trim())
		.filter(Boolean);
