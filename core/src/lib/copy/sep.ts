// #3732: the "middle dot" separator. A no-break space before the dot keeps it on the line of the item before it, and
// the line may only break after it, so a wrapped line never starts with a dot. On the phone's own lines, `DotLine`
// draws the dots instead (DL-BLD-78), so none is left at a line's end either.
// The characters themselves live in `$lib/text/dots`, so a shared part can split a line without reading copy (#5852).
// Relative, since server.ts loads this file at runtime, where no `$lib` alias resolves.
import { SEP, SPACED, splitDots } from '../text/dots';

export { SEP, splitDots };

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
