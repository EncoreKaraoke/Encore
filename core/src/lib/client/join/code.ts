// C-CODE-01: what the room code boxes accept. 4 letters then 2 digits, upper case.
// Lower case passes too: the boxes upper-case what is typed, and input-otp tests each key against this.
export const CODE_PATTERN = '^[A-Za-z]{0,4}[0-9]{0,2}$';
export const CODE_LENGTH = 6;

/** A pasted `PINE 42`, `pine42` or `…/join/PINE42` becomes `PINE42`. */
export function normaliseCode(text: string): string {
	const tail = text.split(/\/join\//i).pop() ?? '';
	return tail
		.replace(/[^a-z0-9]/gi, '')
		.toUpperCase()
		.slice(0, CODE_LENGTH);
}
