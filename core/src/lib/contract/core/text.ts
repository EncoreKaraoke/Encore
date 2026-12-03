const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The longest run of whole grapheme clusters from the start of `s` that fits in `max` UTF-16 units, so a cap
 *  never splits a surrogate pair, a ZWJ emoji or a flag. The unit budget also bounds one giant cluster. */
export function capText(s: string, max: number): string {
	if (s.length <= max) return s;
	let end = 0;
	for (const { segment } of graphemes.segment(s)) {
		if (end + segment.length > max) break;
		end += segment.length;
	}
	return s.slice(0, end);
}
