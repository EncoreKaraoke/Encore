// Made on the first cap, not at load: building one loads ICU's break data, ~35 ms of a TV's boot at 6× CPU (#3922).
let graphemes: Intl.Segmenter | undefined;

/** A name as it is stored: control characters dropped, whitespace runs folded to one space, trimmed, NFC. */
export function foldText(raw: string): string {
	return (
		raw
			// eslint-disable-next-line no-control-regex -- stripping control characters is the point
			.replace(/[\u0000-\u001f\u007f]/g, '')
			.replace(/\s+/g, ' ')
			.trim()
			.normalize('NFC')
	);
}

/** The longest run of whole grapheme clusters from the start of `s` that fits in `max` UTF-16 units, so a cap
 *  never splits a surrogate pair, a ZWJ emoji or a flag. The unit budget also bounds one giant cluster. */
export function capText(s: string, max: number): string {
	if (s.length <= max) return s;
	let end = 0;
	graphemes ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
	for (const { segment } of graphemes.segment(s)) {
		if (end + segment.length > max) break;
		end += segment.length;
	}
	return s.slice(0, end);
}
