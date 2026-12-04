// G-14 (D-08): a playlist's name, checked as the server checks it. Pure, so it is unit-tested apart from the sheet.

/** 24 UTF-16 code units: the count the input's `maxlength` applies and the server repeats (D-08). */
export const NAME_MAX = 24;

/** The name to send, trimmed; null when nothing is left or it is too long. */
export function nameOf(raw: string): string | null {
	const name = raw.trim();
	return name && name.length <= NAME_MAX ? name : null;
}
