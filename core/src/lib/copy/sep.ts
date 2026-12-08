// #3732: the "middle dot" separator. A no-break space before the dot keeps it on the line of the item before it, and
// the line may only break after it, so a wrapped line never starts with a dot or leaves one on its own.
// ASCII source (AR-37): the characters are built from their code points.

const DOT = String.fromCharCode(0xb7);
/** No-break space, dot, space. */
export const SEP = `${String.fromCharCode(0xa0)}${DOT} `;
const SPACED = ` ${DOT} `;

/** Joins the parts that are there with SEP. */
export const dots = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(SEP);

const fix = (v: unknown): unknown => {
	if (typeof v === 'string') return v.replaceAll(SPACED, SEP);
	if (typeof v === 'function') return (...a: unknown[]) => fix((v as (...a: unknown[]) => unknown)(...a));
	if (Array.isArray(v)) return v.map(fix);
	if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x)]));
	return v;
};

/** A copy catalogue with every spaced dot in its strings, and in what its functions return, written with SEP. */
export const keepDots = <T extends object>(catalogue: T): T => fix(catalogue) as T;
